/*
 * Web1 V4 stage: the WebGL scene (Three.js r183).
 *
 * - The rack is three instanced draws that share one instance matrix buffer:
 *   case bodies, prints (one cover atlas) and badges. Dividers are a fourth.
 * - The selected case, and any case still rising or sinking, is a real mesh
 *   with transmissive glass ("actor"); its rack instance is hidden meanwhile.
 * - Frames are drawn on demand. The loop only writes matrices and uniforms.
 * - Geometry, camera and motion numbers come from stage-motion.js, which the
 *   DOM layer uses too, so both always agree about where a case is.
 *
 * Acceptance record: docs/2026-11-26-web1-v4-rebuild.md.
 */
import * as THREE from '../vendor/three-r183/three.module.min.js';

const M = window.Web1V4Motion;
const C = M.CASE, R = M.RACK, POSE = M.POSE;
const RAD = Math.PI / 180;
const LANES = R.laneMax - R.laneMin + 1, ROWS = R.rowMax - R.rowMin + 1, CELLS = LANES * ROWS;
const NIGHT = { bg: '#07111f', floor: '#050b15', key: '#e5f0ff', side: '#dcebff', sky: '#e2eeff', ground: '#56708c' };
const LIGHT = { hemi: 0.5, key: 2.3, side: 2.6, env: 0.6, exposure: 1.08 };
const KEY_DIR = new THREE.Vector3(-0.42, 0.82, 0.39).normalize();
const SIDE_DIR = new THREE.Vector3(-0.92, 0.3, 0.25).normalize();
const GAIN = { far: 0.45, near: 0.95, hero: 1.25 };
const INK = { local: '#d9f45b', network: '#f3b35a', ink: '#11140e' };
const TILE = { cols: 12, rows: 17, w: 168, h: 232, pad: 4 };
const ATLAS_W = TILE.cols * TILE.w, ATLAS_H = TILE.rows * TILE.h;
const BADGE = { cols: 8, rows: 18, w: 128, h: 56, size: 1024 };
const LABEL = { cols: 4, rows: 8, w: 256, h: 128, size: 1024 };
const DIVIDER = { w: 1.2, h: 0.6, rise: 0.34, duck: 0.27, max: 96 };
const RATE = { row: 12, lane: 10, lift: 18, turn: 17, turnBack: 22, sway: 6, fan: 6.5, fanSlide: 9 };
/*
 * Recent updates, form A: one bundle per day, covers side by side, laid out along a line that
 * recedes from the lens, then turned like the selected case on any other shelf. The selected
 * work always stands in the pickup position, so opening its dossier is the same move as anywhere.
 */
const FAN = { max: 24, radius: 26, rest: 1.35, focus: 2.5, groupMax: 13, gap: 2.6, tier: 5, tierBack: 1.9, tierRise: 2.45, part: 1.25, out: 1.5, raise: 0.45, yaw: -38, cos: Math.cos(-38 * RAD), sin: Math.sin(-38 * RAD), ox: M.VIEWS.fan.ax, oz: M.VIEWS.fan.az };
const MAX_PIXELS = 3.7e6;
const ACTORS = 6;
const LAMP = new THREE.Vector3(-C.w / 2 + 0.2, C.h - 0.24, 0);
const f = (n) => { const s = String(+n.toFixed(5)); return s.indexOf('.') === -1 ? s + '.0' : s; };
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/* ------------------------------------------------------------------ shaders */
const GLSL_COMMON = `
#define PI_INV 0.3183098861
uniform vec3 uKeyDir; uniform vec3 uKeyCol; uniform vec3 uSideDir; uniform vec3 uSideCol;
uniform vec3 uSky; uniform vec3 uGround; uniform vec3 uFogCol; uniform float uFogNear; uniform float uFogFar; uniform float uRackGain;
vec3 irradiance(vec3 n, float occl) {
  return mix(uGround, uSky, 0.5 + 0.5 * n.y) + uKeyCol * max(dot(n, uKeyDir), 0.0) * occl + uSideCol * max(dot(n, uSideDir), 0.0);
}
/* The row in front shades everything but the top strip and the spine edge (key light, no shadow map). */
float neighbourShade(vec3 p) {
  return 1.0 - 0.82 * smoothstep(${f(-C.w / 2 + 0.5)}, ${f(-C.w / 2 + 0.9)}, p.x) * (1.0 - smoothstep(${f(C.h - 1.55)}, ${f(C.h - 1.1)}, p.y));
}
/* Cells recycle at the ends of the rack; they dissolve into the fog before they do. */
float rackFade(vec2 cell) {
  return (1.0 - smoothstep(${f(-R.rowMin - 3.5)}, ${f(-R.rowMin - 1)}, abs(cell.y)))
    * smoothstep(${f(R.laneMin)}, ${f(R.laneMin + 0.8)}, cell.x) * (1.0 - smoothstep(${f(R.laneMax - 0.8)}, ${f(R.laneMax)}, cell.x));
}
float nearness(vec2 cell) { return exp(-0.5 * (cell.x * cell.x / 0.64 + cell.y * cell.y / 81.0)); }
vec3 foggy(vec3 col, float depth, float fade) { return mix(uFogCol, col, (1.0 - smoothstep(uFogNear, uFogFar, depth)) * fade); }
`;
const CELL_OF_INSTANCE = `vec2(instanceMatrix[3].x / ${f(R.col)}, instanceMatrix[3].z / ${f(R.row)})`;

const SHELL_VERT = `
attribute float aPart; attribute float aFade;
varying vec3 vN; varying vec3 vLocal; varying float vDepth; varying vec2 vCell; varying float vPart; varying float vFade;
void main() {
  vLocal = position; vPart = aPart; vFade = aFade;
  vN = mat3(instanceMatrix) * normal;
  vCell = ${CELL_OF_INSTANCE};
  vec4 mv = viewMatrix * (instanceMatrix * vec4(position, 1.0));
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
/* Opaque stand-in for frosted glass: bright frame and edges, a dimmer face that takes some of the dark behind it. */
const SHELL_FRAG = `
${GLSL_COMMON}
uniform vec3 uShell; uniform vec3 uBehind; uniform vec3 uHover;
varying vec3 vN; varying vec3 vLocal; varying float vDepth; varying vec2 vCell; varying float vPart; varying float vFade;
void main() {
  vec3 n = normalize(vN);
  float face = step(0.5, abs(n.z));
  float metal = step(1.5, vPart);
  float edge = min(min(vLocal.x + ${f(C.w / 2)}, ${f(C.w / 2)} - vLocal.x), min(vLocal.y, ${f(C.h)} - vLocal.y));
  float rim = mix(1.0, 1.0 - smoothstep(${f(C.rim - 0.02)}, ${f(C.rim + 0.02)}, edge), face);
  float seam = (1.0 - smoothstep(0.004, 0.02, abs(vLocal.x - ${f(C.coverX - C.coverW / 2 - 0.1)}))) * face;
  float lit = max(max(rim, seam * 0.8), metal);
  float occl = mix(1.0, neighbourShade(vLocal), step(0.5, n.z));
  vec3 albedo = mix(uShell, vec3(0.6, 0.66, 0.75), metal);
  vec3 col = albedo * irradiance(n, occl) * PI_INV * mix(0.62, 1.0, lit);
  col = mix(col, uBehind, face * (1.0 - lit) * 0.26);
  col *= mix(0.38, 1.0, nearness(vCell));
  col += uHover.z * step(distance(vCell, uHover.xy), 0.3) * mix(0.05, 0.6, lit) * vec3(1.0, 0.82, 0.5);
  gl_FragColor = vec4(foggy(col * uRackGain, vDepth, rackFade(vCell) * vFade), 1.0);
}`;

const PRINT_VERT = `
#ifdef RACK
attribute vec4 aUv; attribute float aFade;
varying vec4 vRect;
#endif
varying vec2 vUv; varying vec3 vN; varying vec3 vLocal; varying float vDepth; varying vec2 vCell; varying float vFade;
void main() {
  vUv = uv; vLocal = position; vFade = 1.0;
#ifdef RACK
  vRect = aUv; vFade = aFade;
  mat4 world = instanceMatrix;
  vCell = ${CELL_OF_INSTANCE};
#else
  mat4 world = modelMatrix;
  vCell = vec2(0.0);
#endif
  vN = mat3(world) * vec3(0.0, 0.0, 1.0);
  vec4 mv = viewMatrix * (world * vec4(position, 1.0));
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
/* Matte ink in front of the glass: lit by the scene, never brighter than 1.6x its own colour. */
const PRINT_FRAG = `
${GLSL_COMMON}
uniform sampler2D tA;
#ifdef RACK
varying vec4 vRect;
#else
uniform sampler2D tB; uniform vec4 uRectA; uniform vec4 uRectB; uniform float uMix; uniform float uGain; uniform float uSeat;
#endif
varying vec2 vUv; varying vec3 vN; varying vec3 vLocal; varying float vDepth; varying vec2 vCell; varying float vFade;
vec3 ink(sampler2D map, vec4 r) {
  vec2 p = vec2(r.x + vUv.x * r.z, r.y + (1.0 - vUv.y) * r.w);
  vec2 inside = step(vec2(0.0), p) * step(p, vec2(1.0));
  return mix(vec3(0.012, 0.02, 0.036), texture2D(map, p).rgb, inside.x * inside.y);
}
void main() {
#ifdef RACK
  vec3 albedo = ink(tA, vRect);
  float gain = mix(${f(GAIN.far)}, ${f(GAIN.near)}, nearness(vCell)) * uRackGain;
  float occl = neighbourShade(vLocal);
  float fade = rackFade(vCell) * vFade;
#else
  vec3 albedo = mix(ink(tA, uRectA), ink(tB, uRectB), uMix);
  float gain = uGain;
  float occl = mix(1.0, neighbourShade(vLocal), uSeat);
  float fade = 1.0;
#endif
  vec3 col = min(albedo * irradiance(normalize(vN), occl) * PI_INV, albedo * 1.6) * gain;
  gl_FragColor = vec4(foggy(col, vDepth, fade), 1.0);
}`;

const PLATE_VERT = `
#ifdef RACK
attribute vec4 aUv; attribute float aFade;
#else
uniform vec4 uRect; uniform float uGain;
#endif
varying vec2 vUv; varying float vDepth; varying float vGain; varying float vFade;
void main() {
#ifdef RACK
  vec4 r = aUv;
  mat4 world = instanceMatrix;
  vec2 cell = ${CELL_OF_INSTANCE};
  vGain = mix(0.35, 0.95, nearness(cell)) * uRackGain; vFade = rackFade(cell) * aFade;
#else
  vec4 r = uRect;
  mat4 world = modelMatrix;
  vGain = uGain; vFade = 1.0;
#endif
  vUv = vec2(r.x + uv.x * r.z, r.y + (1.0 - uv.y) * r.w);
  vec4 mv = viewMatrix * (world * vec4(position, 1.0));
  vDepth = -mv.z;
  gl_Position = r.z > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
}`;
/* Badges and divider labels: small opaque plates cut out by alpha, so depth of field treats them as part of the case. */
const PLATE_FRAG = `
${GLSL_COMMON}
uniform sampler2D tMap;
varying vec2 vUv; varying float vDepth; varying float vGain; varying float vFade;
void main() {
  vec4 c = texture2D(tMap, vUv);
  if (c.a < 0.5) discard;
  gl_FragColor = vec4(foggy(c.rgb * vGain, vDepth, vFade), 1.0);
}`;

const POST_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const COC = `
uniform sampler2D tDepth; uniform float uNear; uniform float uFar; uniform float uFocus; uniform float uAperture; uniform float uMaxBlur;
varying vec2 vUv;
float coc(vec2 uv) {
  float z = texture2D(tDepth, uv).x * 2.0 - 1.0;
  float viewZ = 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear));
  return clamp(abs(viewZ - uFocus) * uAperture, 0.0, uMaxBlur);
}`;
/*
 * Depth of field as a weighted pyramid. Pixels within about two pixels of focus (the whole selected
 * case, turned or not) carry no weight at all, so the case never glows into the blur around it.
 */
const PREFILTER_FRAG = `
${COC}
uniform sampler2D tColor; uniform vec2 uTexel;
/* An antialiased silhouette pixel mixes the sharp case into a background depth: it counts as in focus too. */
float cocNear(vec2 uv) {
  float c = min(coc(uv), min(coc(uv + vec2(uTexel.x, 0.0)), coc(uv - vec2(uTexel.x, 0.0))));
  return min(c, min(coc(uv + vec2(0.0, uTexel.y)), coc(uv - vec2(0.0, uTexel.y))));
}
void main() {
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 uv = vUv + vec2(i == 0 || i == 2 ? -0.5 : 0.5, i < 2 ? -0.5 : 0.5) * uTexel;
    float w = smoothstep(2.0, 4.0, cocNear(uv));
    acc += vec4(min(texture2D(tColor, uv).rgb, vec3(6.0)) * w, w);
  }
  gl_FragColor = acc * 0.25;
}`;
const DOWN_FRAG = `
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main() {
  vec2 h = uTexel;
  gl_FragColor = (texture2D(tSrc, vUv) * 4.0 + texture2D(tSrc, vUv - h) + texture2D(tSrc, vUv + h)
    + texture2D(tSrc, vUv + vec2(h.x, -h.y)) + texture2D(tSrc, vUv + vec2(-h.x, h.y))) / 8.0;
}`;
const UP_FRAG = `
${COC}
uniform sampler2D tCoarse; uniform sampler2D tLevel; uniform vec2 uTexel; uniform vec2 uRange;
void main() {
  vec2 h = uTexel * 0.5;
  vec4 up = (texture2D(tCoarse, vUv + vec2(-h.x * 2.0, 0.0)) + texture2D(tCoarse, vUv + vec2(0.0, h.y * 2.0))
    + texture2D(tCoarse, vUv + vec2(h.x * 2.0, 0.0)) + texture2D(tCoarse, vUv + vec2(0.0, -h.y * 2.0))
    + (texture2D(tCoarse, vUv + vec2(-h.x, h.y)) + texture2D(tCoarse, vUv + h)
    + texture2D(tCoarse, vUv + vec2(h.x, -h.y)) + texture2D(tCoarse, vUv - h)) * 2.0) / 12.0;
  gl_FragColor = mix(texture2D(tLevel, vUv), up, smoothstep(uRange.x, uRange.y, coc(vUv)));
}`;
const FINAL_FRAG = `
${COC}
uniform sampler2D tColor; uniform sampler2D tBlur; uniform vec2 uRes; uniform vec3 uInk;
uniform vec3 uRight; uniform vec3 uTop; uniform vec3 uBottom; uniform vec4 uSpotA; uniform vec4 uSpotB; uniform float uSpots;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec4 b = texture2D(tBlur, vUv);
  vec3 sharp = texture2D(tColor, vUv).rgb;
  vec3 col = mix(sharp, b.a > 0.0001 ? b.rgb / b.a : sharp, smoothstep(2.5, 5.0, coc(vUv)));
  vec2 s = vec2(vUv.x, 1.0 - vUv.y);
  float m = smoothstep(uRight.x, uRight.y, s.x) * uRight.z;
  m = max(m, (1.0 - smoothstep(uTop.x, uTop.y, s.y)) * uTop.z);
  m = max(m, (1.0 - smoothstep(uBottom.x, uBottom.y, 1.0 - s.y)) * uBottom.z);
  m = max(m, (1.0 - smoothstep(0.35, 1.0, length((s - uSpotA.xy) / uSpotA.zw))) * uSpots);
  m = max(m, (1.0 - smoothstep(0.35, 1.0, length((s - uSpotB.xy) / uSpotB.zw))) * uSpots);
  col = mix(col, uInk, m);
  vec2 q = vUv - 0.5;
  col *= 1.0 - 0.3 * dot(q, q) * 1.6;
  col += (hash(floor(vUv * uRes)) - 0.5) * 0.008;
  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/* ------------------------------------------------------------------ geometry */
function roundedRect(w, h, r, x0 = -w / 2, y0 = 0) {
    const s = new THREE.Shape();
    s.moveTo(x0 + r, y0);
    s.lineTo(x0 + w - r, y0); s.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
    s.lineTo(x0 + w, y0 + h - r); s.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r, y0 + h);
    s.lineTo(x0 + r, y0 + h); s.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r);
    s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
    return s;
}
function extrude(shape, depth, bevel, curveSegments) {
    const inner = depth - 2 * bevel;
    const g = new THREE.ExtrudeGeometry(shape, { depth: inner, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments });
    g.translate(0, 0, -inner / 2);
    return g;
}
function merge(parts) {
    const list = parts.map(([geometry, part]) => [geometry.index ? geometry.toNonIndexed() : geometry, part]);
    const count = list.reduce((n, [g]) => n + g.attributes.position.count, 0);
    const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), part = new Float32Array(count);
    let at = 0;
    for (const [g, id] of list) {
        position.set(g.attributes.position.array, at * 3);
        normal.set(g.attributes.normal.array, at * 3);
        part.fill(id, at, at + g.attributes.position.count);
        at += g.attributes.position.count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(position, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    out.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
    return out;
}
function buildGeometry() {
    const hingeX = -C.w / 2 + 0.2;
    const hinge = (segments) => [
        [new THREE.CylinderGeometry(0.035, 0.035, C.h - 0.9, segments).translate(hingeX, C.h / 2, C.d / 2 - 0.01), 2],
        [new THREE.CylinderGeometry(0.06, 0.06, 0.36, segments + 2).translate(hingeX, 0.5, C.d / 2 - 0.01), 2],
        [new THREE.CylinderGeometry(0.06, 0.06, 0.36, segments + 2).translate(hingeX, C.h - 0.5, C.d / 2 - 0.01), 2],
    ];
    const ring = roundedRect(C.w, C.h, C.radius);
    ring.holes.push(roundedRect(C.w - 2 * C.rim, C.h - 2 * C.rim, C.radius * 0.6, -(C.w - 2 * C.rim) / 2, C.rim));
    const bw = 0.56, bh = 0.245;
    return {
        rackBody: merge([[extrude(roundedRect(C.w, C.h, C.radius), C.d, 0, 3), 0]].concat(hinge(6))),
        shell: extrude(roundedRect(C.w, C.h, C.radius), C.d, 0.012, 6),
        rim: extrude(ring, C.d + 0.012, 0.008, 6),
        seam: new THREE.BoxGeometry(0.022, C.h - 0.36, C.d + 0.008).translate(C.coverX - C.coverW / 2 - 0.1, C.h / 2, 0),
        rail: merge(hinge(12)),
        print: new THREE.PlaneGeometry(C.coverW, C.coverH).translate(C.coverX, C.h / 2, C.d / 2 + 0.012),
        badge: new THREE.PlaneGeometry(bw, bh).translate(C.coverX + C.coverW / 2 - bw / 2 - 0.07, C.h / 2 + C.coverH / 2 - bh / 2 - 0.07, C.d / 2 + 0.02),
        divider: new THREE.PlaneGeometry(DIVIDER.w, DIVIDER.h),
        lamp: new THREE.CylinderGeometry(0.1, 0.1, C.d + 0.03, 24).rotateX(Math.PI / 2),
        lampRing: new THREE.TorusGeometry(0.135, 0.016, 10, 32),
        quad: new THREE.PlaneGeometry(2, 2),
    };
}

function canvasOf(w, h, readback) {
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    return { canvas, g: canvas.getContext('2d', readback ? { willReadFrequently: true } : undefined) };
}

/* ------------------------------------------------------------------ stage */
export async function createStage(options) {
    const canvas = options.canvas;
    const laps = [];
    const lap = (name) => laps.push([name, Math.round(performance.now())]);
    lap('start');
    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reducedQuery.matches;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance' });
    if (!renderer.capabilities.isWebGL2 && renderer.capabilities.isWebGL2 !== undefined) throw new Error('webgl2 required');
    renderer.setPixelRatio(1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = LIGHT.exposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.transmissionResolutionScale = 0.5;
    renderer.info.autoReset = false;
    lap('renderer');
    await nextFrame();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(NIGHT.bg);
    scene.fog = new THREE.Fog(NIGHT.bg, 100, 200);
    const camera = new THREE.PerspectiveCamera(4, 16 / 9, 5, 400);
    const G = buildGeometry();

    const lighting = {
        uKeyDir: { value: KEY_DIR }, uKeyCol: { value: new THREE.Color(NIGHT.key).multiplyScalar(LIGHT.key) },
        uSideDir: { value: SIDE_DIR }, uSideCol: { value: new THREE.Color(NIGHT.side).multiplyScalar(LIGHT.side) },
        uSky: { value: new THREE.Color(NIGHT.sky).multiplyScalar(LIGHT.hemi) }, uGround: { value: new THREE.Color(NIGHT.ground).multiplyScalar(LIGHT.hemi) },
        uFogCol: { value: new THREE.Color(NIGHT.bg) }, uFogNear: { value: 100 }, uFogFar: { value: 200 }, uRackGain: { value: 1 },
    };
    scene.add(new THREE.HemisphereLight(NIGHT.sky, NIGHT.ground, LIGHT.hemi));
    const key = new THREE.DirectionalLight(NIGHT.key, LIGHT.key);
    key.position.copy(KEY_DIR).multiplyScalar(70);
    const side = new THREE.DirectionalLight(NIGHT.side, LIGHT.side);
    side.position.copy(SIDE_DIR).multiplyScalar(70);
    scene.add(key, side);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshBasicMaterial({ color: NIGHT.floor }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = R.floorY;
    scene.add(floor);

    /* A dark room with one large cool softbox and a thin strip: it only feeds reflections on the glass. */
    {
        const room = new THREE.Scene();
        room.background = new THREE.Color('#0a1424');
        const panel = (w, h, color, intensity, x, y, z) => {
            const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
            mesh.position.set(x, y, z); mesh.lookAt(0, 0, 0); room.add(mesh);
        };
        panel(16, 9, '#dfe9ff', 3.2, -9, 9, 5);
        panel(2, 12, '#cfe0ff', 1.8, 11, 3, -2);
        panel(22, 3, '#6f86a8', 0.7, 0, 2, -12);
        const pmrem = new THREE.PMREMGenerator(renderer);
        try {
            /*
             * The generator's two filter programs are by far the slowest to build on a cold start.
             * Building them here, through compileAsync, keeps that off the main thread. This reaches
             * into the generator's internals; if they ever change, the environment is still produced
             * below, only with one longer pause on the very first visit.
             */
            pmrem._setSize(256);
            const target = pmrem._allocateTargets();
            const filters = new THREE.Scene();
            for (const material of [pmrem._blurMaterial, pmrem._ggxMaterial]) if (material && pmrem._lodMeshes && pmrem._lodMeshes[0]) filters.add(new THREE.Mesh(pmrem._lodMeshes[0].geometry, material));
            if (filters.children.length) {
                renderer.setRenderTarget(target);
                await renderer.compileAsync(filters, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
                renderer.setRenderTarget(null);
            }
            target.dispose();
        } catch (error) { renderer.setRenderTarget(null); }
        lap('environment-programs');
        await nextFrame();
        scene.environment = pmrem.fromScene(room, 0.03).texture;
        scene.environmentIntensity = LIGHT.env;
        pmrem.dispose();
    }
    lap('environment');
    await nextFrame();

    /* ---------------------------------------------------------------- textures */
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const atlasData = new Uint8Array(ATLAS_W * ATLAS_H * 4);
    new Uint32Array(atlasData.buffer).fill(0xff34241a);
    const atlasTex = new THREE.DataTexture(atlasData, ATLAS_W, ATLAS_H, THREE.RGBAFormat, THREE.UnsignedByteType);
    atlasTex.colorSpace = THREE.SRGBColorSpace;
    atlasTex.generateMipmaps = true;
    atlasTex.minFilter = THREE.LinearMipmapLinearFilter;
    atlasTex.magFilter = THREE.LinearFilter;
    atlasTex.anisotropy = maxAniso;
    atlasTex.needsUpdate = true;
    const tileCanvas = canvasOf(TILE.w, TILE.h, true);
    const tileSource = new THREE.Texture(tileCanvas.canvas);
    const tileAt = new THREE.Vector2();
    const slotRects = [];
    for (let slot = 0; slot < TILE.cols * TILE.rows; slot++) slotRects.push([((slot % TILE.cols) * TILE.w + TILE.pad) / ATLAS_W, (Math.floor(slot / TILE.cols) * TILE.h + TILE.pad) / ATLAS_H, (TILE.w - 2 * TILE.pad) / ATLAS_W, (TILE.h - 2 * TILE.pad) / ATLAS_H]);
    const slotRect = (slot) => slotRects[slot];
    const BLANK = slotRect(0);
    const tiles = new Map();          /* AnimeId -> { slot, state, stamp, url, bitmap } */
    const freeSlots = [];
    for (let slot = TILE.cols * TILE.rows - 1; slot >= 1; slot--) freeSlots.push(slot);
    const loadQueue = [], uploadQueue = [];
    let loading = 0, stamp = 0, wanted = new Set();

    function plateTexture(size) {
        const sheet = canvasOf(size, size, true);
        const texture = new THREE.CanvasTexture(sheet.canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.flipY = false;
        texture.anisotropy = maxAniso;
        return { g: sheet.g, texture, keys: new Map(), order: [], rects: [] };
    }
    function plateSlot(sheet, layout, key, draw) {
        let slot = sheet.keys.get(key);
        if (slot !== undefined) return sheet.rects[slot];
        {
            const capacity = layout.cols * layout.rows;
            slot = sheet.keys.size < capacity ? sheet.keys.size : sheet.keys.get(sheet.order.shift());
            if (sheet.keys.size >= capacity) sheet.keys.forEach((value, old) => { if (value === slot) sheet.keys.delete(old); });
            sheet.keys.set(key, slot);
            sheet.order.push(key);
            const x = (slot % layout.cols) * layout.w, y = Math.floor(slot / layout.cols) * layout.h;
            sheet.g.save();
            sheet.g.translate(x, y);
            sheet.g.clearRect(0, 0, layout.w, layout.h);
            draw(sheet.g, layout.w, layout.h);
            sheet.g.restore();
            sheet.texture.needsUpdate = true;
        }
        const x = (slot % layout.cols) * layout.w, y = Math.floor(slot / layout.cols) * layout.h;
        sheet.rects[slot] = [(x + 1) / layout.size, (y + 1) / layout.size, (layout.w - 2) / layout.size, (layout.h - 2) / layout.size];
        return sheet.rects[slot];
    }
    const badgeSheet = plateTexture(BADGE.size);
    const labelSheet = plateTexture(LABEL.size);
    const badgeRects = new Map();     /* AnimeId -> rect */
    function badgeRect(badge) {
        return plateSlot(badgeSheet, BADGE, badge.ep + (badge.local ? 'y' : 'n'), (g, w, h) => {
            const color = badge.local ? INK.local : INK.network;
            g.fillStyle = INK.ink;
            g.beginPath(); g.roundRect(3, 3, w - 6, h - 6, 11); g.fill();
            g.strokeStyle = color; g.lineWidth = 3; g.stroke();
            g.fillStyle = color;
            g.font = '600 35px Bahnschrift, "Segoe UI", sans-serif';
            g.textAlign = 'center'; g.textBaseline = 'middle';
            g.fillText(badge.ep + (badge.local ? '✓' : '↓'), w / 2, h / 2 + 2);
        });
    }
    function labelRect(group) {
        return plateSlot(labelSheet, LABEL, group.big + '|' + group.small, (g, w, h) => {
            /* A pale index tab with dark ink, like a record-shop divider. */
            g.fillStyle = '#c3d0e2';
            g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, 14); g.fill();
            g.strokeStyle = '#f4f8fd'; g.lineWidth = 4; g.stroke();
            g.textBaseline = 'middle'; g.textAlign = 'left';
            g.fillStyle = '#0d1a2e';
            g.font = '700 58px "Noto Sans SC", "Microsoft YaHei UI", sans-serif';
            g.fillText(group.big, 18, 44);
            const used = g.measureText(group.big).width;
            g.fillStyle = '#42536c';
            g.font = '500 30px Bahnschrift, "Segoe UI", sans-serif';
            g.fillText(group.small, 30 + used, 48);
        });
    }
    const glowTex = (() => {
        const sheet = canvasOf(128, 128);
        const grad = sheet.g.createRadialGradient(64, 64, 0, 64, 64, 64);
        grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.22, 'rgba(255,255,255,0.5)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
        sheet.g.fillStyle = grad; sheet.g.fillRect(0, 0, 128, 128);
        const texture = new THREE.CanvasTexture(sheet.canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
    })();

    function fetchBitmap(url, maxHeight) {
        return fetch(url, { credentials: /^https?:/i.test(url) ? 'omit' : 'same-origin' }).then((response) => {
            if (!response.ok) throw new Error('image ' + response.status);
            return response.blob();
        }).then((blob) => createImageBitmap(blob)).then((bitmap) => {
            if (!maxHeight || bitmap.height <= maxHeight) return bitmap;
            const width = Math.round(bitmap.width * maxHeight / bitmap.height);
            return createImageBitmap(bitmap, { resizeWidth: width, resizeHeight: maxHeight, resizeQuality: 'high' }).then((small) => { bitmap.close(); return small; });
        });
    }
    function pumpLoads() {
        while (loading < 6 && loadQueue.length) {
            const id = loadQueue.shift();
            const tile = tiles.get(id);
            if (!tile || tile.state !== 'queued') continue;
            tile.state = 'loading';
            loading += 1;
            fetchBitmap(tile.url).then((bitmap) => {
                if (tiles.get(id) !== tile) { bitmap.close(); return; }
                tile.bitmap = bitmap;
                uploadQueue.push(id);
                invalidate();
            }).catch(() => { if (tiles.get(id) === tile) tile.state = 'failed'; }).then(() => { loading -= 1; pumpLoads(); });
        }
    }
    function requestTile(item) {
        let tile = tiles.get(item.id);
        if (tile) { tile.stamp = stamp; return; }
        if (!item.cover) return;
        let slot = freeSlots.pop();
        if (slot === undefined) {
            let oldest = null, oldestId = null;
            tiles.forEach((candidate, id) => {
                if (wanted.has(id) || candidate.state === 'loading') return;
                if (!oldest || candidate.stamp < oldest.stamp) { oldest = candidate; oldestId = id; }
            });
            if (!oldest) return;
            tiles.delete(oldestId);
            slot = oldest.slot;
        }
        tile = { slot, state: 'queued', stamp, url: item.cover, bitmap: null };
        tiles.set(item.id, tile);
    }
    /* A few tiles a frame; one mip chain rebuild for the whole batch. */
    function uploadTiles(limit) {
        let done = 0;
        while (done < limit && uploadQueue.length) {
            const id = uploadQueue.shift();
            const tile = tiles.get(id);
            if (!tile || !tile.bitmap) continue;
            const bitmap = tile.bitmap, g = tileCanvas.g;
            const ar = bitmap.width / bitmap.height, target = TILE.w / TILE.h;
            g.fillStyle = '#0b1320';
            g.fillRect(0, 0, TILE.w, TILE.h);
            if (ar > 1.2) {
                const h = TILE.w / ar;
                g.drawImage(bitmap, 0, (TILE.h - h) / 2, TILE.w, h);
            } else if (ar > target) {
                const sw = bitmap.height * target;
                g.drawImage(bitmap, (bitmap.width - sw) / 2, 0, sw, bitmap.height, 0, 0, TILE.w, TILE.h);
            } else {
                const sh = bitmap.width / target;
                g.drawImage(bitmap, 0, (bitmap.height - sh) / 2, bitmap.width, sh, 0, 0, TILE.w, TILE.h);
            }
            bitmap.close();
            tile.bitmap = null;
            tile.state = 'ready';
            done += 1;
            atlasTex.generateMipmaps = done === limit || !uploadQueue.length;
            tileAt.set((tile.slot % TILE.cols) * TILE.w, Math.floor(tile.slot / TILE.cols) * TILE.h);
            renderer.copyTextureToTexture(tileSource, atlasTex, null, tileAt);
        }
        atlasTex.generateMipmaps = true;
        if (done) assignDirty = true;
        return done;
    }
    const tileRect = (id) => { const tile = tiles.get(id); return tile && tile.state === 'ready' ? slotRect(tile.slot) : BLANK; };

    lap('textures');
    await nextFrame();

    /* ---------------------------------------------------------------- materials */
    const shader = (vertexShader, fragmentShader, uniforms, defines) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: Object.assign({}, lighting, uniforms), defines: defines || {} });
    const hover = new THREE.Vector3(0, 0, 0);
    const rackShellMat = shader(SHELL_VERT, SHELL_FRAG, { uShell: { value: new THREE.Color(0.76, 0.82, 0.92) }, uBehind: { value: new THREE.Color(NIGHT.bg).multiplyScalar(2.2) }, uHover: { value: hover } });
    const rackPrintMat = shader(PRINT_VERT, PRINT_FRAG, { tA: { value: atlasTex } }, { RACK: 1 });
    const rackBadgeMat = shader(`${GLSL_COMMON}\n${PLATE_VERT}`, PLATE_FRAG, { tMap: { value: badgeSheet.texture } }, { RACK: 1 });
    const dividerMat = shader(`${GLSL_COMMON}\n${PLATE_VERT}`, PLATE_FRAG, { tMap: { value: labelSheet.texture } }, { RACK: 1 });
    const glass = (transmission, roughness, thickness, color) => new THREE.MeshPhysicalMaterial({
        color, metalness: 0, ior: 1.46, transmission, roughness, thickness,
        attenuationColor: '#dbe6f5', attenuationDistance: 4.5, clearcoat: 0.16, clearcoatRoughness: 0.2, envMapIntensity: 1,
    });
    const MAT = {
        shell: glass(0.7, 0.4, 0.05, '#f3f7fd'), rim: glass(0.3, 0.25, 0.06, '#ffffff'),
        metal: new THREE.MeshStandardMaterial({ color: '#cdd9ea', roughness: 0.32, metalness: 0.35 }),
        lamp: new THREE.MeshStandardMaterial({ color: '#26303d', roughness: 0.25, metalness: 0.7, emissive: '#8fa6c4', emissiveIntensity: 0.35 }),
    };

    /* ---------------------------------------------------------------- rack */
    const matrices = new THREE.InstancedBufferAttribute(new Float32Array(CELLS * 16), 16);
    matrices.setUsage(THREE.DynamicDrawUsage);
    const printUv = new THREE.InstancedBufferAttribute(new Float32Array(CELLS * 4), 4);
    const badgeUv = new THREE.InstancedBufferAttribute(new Float32Array(CELLS * 4), 4);
    printUv.setUsage(THREE.DynamicDrawUsage); badgeUv.setUsage(THREE.DynamicDrawUsage);
    const cellFade = new THREE.InstancedBufferAttribute(new Float32Array(CELLS), 1);
    const dividerFade = new THREE.InstancedBufferAttribute(new Float32Array(DIVIDER.max), 1);
    cellFade.setUsage(THREE.DynamicDrawUsage); dividerFade.setUsage(THREE.DynamicDrawUsage);
    function instanced(geometry, material, attribute, count, own) {
        const mesh = new THREE.InstancedMesh(geometry, material, count);
        if (!own) mesh.instanceMatrix = matrices;
        else mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('aFade', own ? dividerFade : cellFade);
        if (attribute) geometry.setAttribute('aUv', attribute);
        mesh.frustumCulled = false;
        scene.add(mesh);
        return mesh;
    }
    const rackMeshes = [instanced(G.rackBody, rackShellMat, null, CELLS), instanced(G.print.clone(), rackPrintMat, printUv, CELLS), instanced(G.badge.clone(), rackBadgeMat, badgeUv, CELLS)];
    const dividerUv = new THREE.InstancedBufferAttribute(new Float32Array(DIVIDER.max * 4), 4);
    dividerUv.setUsage(THREE.DynamicDrawUsage);
    const dividers = instanced(G.divider, dividerMat, dividerUv, DIVIDER.max, true);
    dividers.count = 0;

    /* Cell bookkeeping written by layout(), read by picking. */
    const cellX = new Float32Array(CELLS), cellY = new Float32Array(CELLS), cellZ = new Float32Array(CELLS);
    const cellLane = new Int16Array(CELLS), cellItem = new Int32Array(CELLS), cellShown = new Uint8Array(CELLS);

    /* ---------------------------------------------------------------- actors */
    const actors = [];
    function buildActor() {
        const group = new THREE.Group();
        group.rotation.order = 'YXZ';
        const add = (geometry, material) => { const mesh = new THREE.Mesh(geometry, material); group.add(mesh); return mesh; };
        add(G.shell, MAT.shell); add(G.rim, MAT.rim); add(G.seam, MAT.rim); add(G.rail, MAT.metal);
        const print = shader(PRINT_VERT, PRINT_FRAG, {
            tA: { value: atlasTex }, tB: { value: atlasTex }, uRectA: { value: new THREE.Vector4(...BLANK) }, uRectB: { value: new THREE.Vector4(...BLANK) },
            uMix: { value: 0 }, uGain: { value: 1 }, uSeat: { value: 0 },
        });
        add(G.print, print);
        const badge = shader(`${GLSL_COMMON}\n${PLATE_VERT}`, PLATE_FRAG, { tMap: { value: badgeSheet.texture }, uRect: { value: new THREE.Vector4(0, 0, 0, 0) }, uGain: { value: 1 } });
        add(G.badge, badge);
        const lampMat = MAT.lamp.clone();
        const lamp = add(G.lamp, lampMat);
        lamp.position.copy(LAMP);
        const ring = add(G.lampRing, MAT.metal);
        ring.position.copy(LAMP); ring.position.z += C.d / 2 + 0.006;
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffcf7a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
        glow.scale.set(1.5, 1.5, 1);
        glow.position.copy(LAMP); glow.position.z += 0.12;
        group.add(glow);
        group.visible = false;
        scene.add(group);
        return {
            group, print, badge, lampMat, lamp, ring, glow, lift: M.spring(0), turn: M.spring(0), glowAmount: M.spring(0),
            lane: -1, row: -1, item: null, active: false, selected: false, relLane: 0, relRow: 0,
            art: 0, artToken: 0, artTex: null, nextTex: null, fade: 0, heldFor: 0,
        };
    }
    for (let i = 0; i < ACTORS; i++) actors.push(buildActor());

    /* Form A of recent updates: the same glass cases, one per work of the last seven days, built when first needed. */
    const fanCases = [];
    let fanLane = -1, fanDays = [], fanCount = 0, fanMoving = false;
    const fanP = M.spring(0), fanAnchorX = M.spring(0), fanAnchorZ = M.spring(0);
    function buildFanCase() {
        const fc = buildActor();
        fc.active = true;
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9 * 80 / 254), shader(`${GLSL_COMMON}\n${PLATE_VERT}`, PLATE_FRAG, { tMap: { value: labelSheet.texture }, uRect: { value: new THREE.Vector4(0, 0, 0, 0) }, uGain: { value: 1 } }));
        plate.position.set(-C.w / 2 + 0.95, C.h + 0.42, 0.03);
        const stem = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.44, 0.04), MAT.metal);
        stem.position.set(-C.w / 2 + 0.36, C.h + 0.2, 0);
        fc.group.add(plate, stem);
        fc.plate = plate; fc.stem = stem; fc.day = 0; fc.first = false;
        return fc;
    }
    /*
     * Where each day stands along the turntable's rim, for the current openness of every day. A crowded
     * day stands in tiers of at most five; the day in front opens its fan, the others stay closed.
     */
    let fanTotal = 1;
    function fanCursors() {
        let cursor = 0;
        for (const day of fanDays) {
            const per = Math.ceil(day.count / Math.ceil(day.count / FAN.tier));
            day.per = per;
            day.step = M.lerp(Math.min(FAN.rest, (7.5 - C.w) / Math.max(1, per - 1)), Math.min(FAN.focus, (FAN.groupMax - C.w) / Math.max(1, per - 1)), day.open.value);
            const width = C.w + (per - 1) * day.step + (day.count > 1 ? 2 * FAN.part * day.open.value : 0);
            day.centre = cursor + width / 2;
            cursor += width + FAN.gap;
        }
        fanTotal = Math.max(cursor, 1);
    }
    /* Rim position of one work; also notes its tier and column. */
    function fanArc(k) {
        const fc = fanCases[k], day = fanDays[fc.day], j = k - day.start;
        fc.tier = Math.floor(j / day.per); fc.col = j % day.per;
        return day.centre + (fc.col - (Math.min(day.per, day.count - fc.tier * day.per) - 1) / 2) * day.step;
    }
    /* The turntable's grooves: thin rings of light on the floor, shown only while the week is out. */
    const tableLines = [];
    for (const [dr, opacity] of [[0.5, 0.55], [2.7, 0.2], [3.9, 0.14], [5.7, 0.1], [8.5, 0.07], [-2.1, 0.16], [-3.9, 0.1], [-6.7, 0.06]]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(FAN.radius + dr, 0.014, 6, 200), new THREE.MeshBasicMaterial({ color: '#9fc0ee', transparent: true, opacity: 0, depthWrite: false }));
        ring.rotation.x = Math.PI / 2;
        ring.position.set(FAN.ox - FAN.radius * FAN.sin, R.floorY + 0.03, FAN.oz - FAN.radius * FAN.cos);
        ring.userData.opacity = opacity;
        ring.visible = false;
        scene.add(ring);
        tableLines.push(ring);
    }

    /* ---------------------------------------------------------------- post */
    const postScene = new THREE.Scene();
    const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const postMesh = new THREE.Mesh(G.quad, null);
    postMesh.frustumCulled = false;
    postScene.add(postMesh);
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4) });
    const levelTarget = () => new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const down = [0, 1, 2, 3, 4].map(levelTarget), up = [0, 1, 2, 3].map(levelTarget);
    const focus = { tDepth: { value: rt.depthTexture }, uNear: { value: 5 }, uFar: { value: 400 }, uFocus: { value: 140 }, uAperture: { value: 2 }, uMaxBlur: { value: 30 } };
    const post = (fragmentShader, uniforms, toneMapped) => new THREE.ShaderMaterial({ vertexShader: POST_VERT, fragmentShader, uniforms: Object.assign({}, focus, uniforms), depthTest: false, depthWrite: false, toneMapped: Boolean(toneMapped) });
    const prefilterMat = post(PREFILTER_FRAG, { tColor: { value: rt.texture }, uTexel: { value: new THREE.Vector2() } });
    const downMat = post(DOWN_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    const upMat = post(UP_FRAG, { tCoarse: { value: null }, tLevel: { value: null }, uTexel: { value: new THREE.Vector2() }, uRange: { value: new THREE.Vector2() } });
    const finalMat = post(FINAL_FRAG, {
        tColor: { value: rt.texture }, tBlur: { value: up[0].texture }, uRes: { value: new THREE.Vector2(4, 4) }, uInk: { value: new THREE.Color(NIGHT.bg) },
        uRight: { value: new THREE.Vector3() }, uTop: { value: new THREE.Vector3() }, uBottom: { value: new THREE.Vector3() },
        uSpotA: { value: new THREE.Vector4(0.09, 0.1, 0.3, 0.26) }, uSpotB: { value: new THREE.Vector4(0.07, 0.9, 0.2, 0.22) }, uSpots: { value: 0 },
    }, true);
    /* Blur radius (px) at which each pyramid level takes over from the finer one. */
    const UP_RANGE = [[3, 7], [7, 15], [15, 30], [30, 60]];
    function pass(material, target) {
        postMesh.material = material;
        renderer.setRenderTarget(target);
        renderer.render(postScene, postCam);
    }

    lap('scene');
    await nextFrame();

    /* ---------------------------------------------------------------- state */
    let lanes = [];
    let selLane = 0, selRow = 0;
    const lane = M.spring(0);
    let laneTarget = 0;
    let rows = [], rowTargets = [];
    const open = new M.Quintic(1.38);
    let openTarget = 0;
    const swayYaw = M.spring(0), swayEl = M.spring(0);
    let assignDirty = true, lastLaneBase = NaN, lastRowBases = [];
    let width = 0, height = 0, aspect = 16 / 9, scale = 1, governor = 1;
    let raf = 0, lastTime = 0, wasActive = false, disposed = false, lampHover = false, lampShown = null;
    const view = {}, frame = {}, baseView = {}, shownLanes = [];
    const stats = { frames: new Float32Array(4096), count: 0, slow: 0, rendered: 0, calls: 0, triangles: 0, scale: 1 };
    const debug = { manual: false };

    const laneCount = () => lanes.length;
    const centerLane = () => M.wrap(Math.round(lane.value), laneCount());
    const centerRow = (index) => M.wrap(Math.round(rows[index].value), lanes[index].items.length);

    function actorFor(laneIndex, rowIndex) {
        for (const actor of actors) if (actor.active && actor.lane === laneIndex && actor.row === rowIndex) return actor;
        return null;
    }
    function setArt(actor, texture, rect, immediate) {
        if (immediate || !actor.artTex && !texture) {
            if (actor.artTex && actor.artTex !== texture) actor.artTex.dispose();
            actor.artTex = texture;
            actor.print.uniforms.tA.value = texture || atlasTex;
            actor.print.uniforms.uRectA.value.set(...rect);
            actor.print.uniforms.uMix.value = 0;
            actor.fade = 0;
            return;
        }
        actor.nextTex = texture;
        actor.print.uniforms.tB.value = texture || atlasTex;
        actor.print.uniforms.uRectB.value.set(...rect);
        actor.fade = 0.0001;
    }
    function releaseActor(actor) {
        actor.active = false; actor.selected = false; actor.group.visible = false; actor.artToken += 1; actor.art = 0;
        if (actor.artTex) { actor.artTex.dispose(); actor.artTex = null; }
        if (actor.nextTex) { actor.nextTex.dispose(); actor.nextTex = null; }
        actor.print.uniforms.tA.value = atlasTex; actor.print.uniforms.tB.value = atlasTex;
        actor.item = null;
    }
    function acquireActor(laneIndex, rowIndex, lifted) {
        let actor = actors.find((candidate) => !candidate.active);
        if (!actor) {
            actor = actors.filter((candidate) => !candidate.selected).sort((a, b) => a.lift.value - b.lift.value)[0];
            if (!actor) return null;
            releaseActor(actor);
        }
        actor.active = true; actor.lane = laneIndex; actor.row = rowIndex; actor.item = lanes[laneIndex].items[rowIndex];
        actor.lift.value = lifted ? 1 : 0; actor.lift.velocity = 0;
        actor.turn.value = lifted ? POSE.turn : 0; actor.turn.velocity = 0;
        actor.glowAmount.value = 0; actor.glowAmount.velocity = 0; actor.heldFor = 0; actor.art = 0; actor.artToken += 1;
        setArt(actor, null, tileRect(actor.item.id), true);
        actor.group.visible = true;
        assignDirty = true;
        return actor;
    }
    function fitRect(bitmap) {
        const ar = bitmap.width / bitmap.height, target = C.coverW / C.coverH;
        if (ar > 1.2 || ar <= target) { const h = ar / target; return [0, (1 - h) / 2, 1, h]; }
        const w = target / ar;
        return [(1 - w) / 2, 0, w, 1];
    }
    /*
     * Selected and at rest: swap the atlas tile for the full list cover. `options.poster(item)` may then
     * supply a same-origin URL of the same artwork at a higher resolution; the page does not provide one yet.
     */
    function upgradeArt(actor) {
        const token = actor.artToken, item = actor.item;
        const apply = (bitmap, level) => {
            if (actor.artToken !== token || !actor.active) { bitmap.close(); return; }
            const texture = new THREE.Texture(bitmap);
            texture.colorSpace = THREE.SRGBColorSpace; texture.flipY = false; texture.generateMipmaps = true;
            texture.minFilter = THREE.LinearMipmapLinearFilter; texture.anisotropy = maxAniso; texture.needsUpdate = true;
            if (actor.nextTex) { actor.nextTex.dispose(); actor.nextTex = null; }
            setArt(actor, texture, fitRect(bitmap), false);
            actor.art = level;
            invalidate();
        };
        actor.art = 1;
        if (!item.cover) return;
        fetchBitmap(item.cover).then((bitmap) => apply(bitmap, 2)).catch(() => {}).then(() => {
            if (actor.artToken !== token || !options.poster) return null;
            return options.poster(item);
        }).then((url) => {
            if (!url || actor.artToken !== token) return null;
            return fetchBitmap(url, 1500).then((bitmap) => apply(bitmap, 3));
        }).catch(() => {});
    }

    function writeAssignments() {
        const n = laneCount();
        const laneBase = Math.round(lane.value);
        wanted = new Set();
        stamp += 1;
        const order = [];
        for (let li = R.laneMin; li <= R.laneMax; li++) {
            const index = M.wrap(laneBase + li, n), shelf = lanes[index], count = shelf.items.length;
            const base = Math.round(rows[index].value);
            for (let ri = R.rowMin; ri <= R.rowMax; ri++) {
                const cell = (li - R.laneMin) * ROWS + (ri - R.rowMin);
                const itemIndex = M.wrap(base + ri, count), item = shelf.items[itemIndex];
                cellLane[cell] = index; cellItem[cell] = itemIndex;
                printUv.array.set(tileRect(item.id), cell * 4);
                const rect = badgeRects.get(item.id);
                if (rect) badgeUv.array.set(rect, cell * 4); else badgeUv.array.fill(0, cell * 4, cell * 4 + 4);
                if (!wanted.has(item.id)) { wanted.add(item.id); order.push([Math.abs(li) * 30 + Math.abs(ri), item]); }
            }
        }
        printUv.needsUpdate = true; badgeUv.needsUpdate = true;
        order.sort((a, b) => a[0] - b[0]);
        loadQueue.length = 0;
        tiles.forEach((tile, id) => { if (tile.state === 'queued') { if (wanted.has(id)) return; tiles.delete(id); freeSlots.push(tile.slot); } });
        for (const [, item] of order) {
            requestTile(item);
            const tile = tiles.get(item.id);
            if (tile && tile.state === 'queued') loadQueue.push(item.id);
        }
        pumpLoads();
        assignDirty = false;
    }

    /* Rack, actor and fan transforms for the current spring values. */
    function layout(e) {
        const n = laneCount();
        const laneBase = Math.round(lane.value), laneFrac = lane.value - laneBase;
        let changed = laneBase !== lastLaneBase;
        for (let i = 0; i < n; i++) { const base = Math.round(rows[i].value); if (base !== lastRowBases[i]) { lastRowBases[i] = base; changed = true; } }
        lastLaneBase = laneBase;
        if (changed || assignDirty) writeAssignments();
        const fanOut = fanLane >= 0 && fanP.value > 0;

        /* Actors first: their cells are left empty in the rack. */
        for (const actor of actors) {
            if (!actor.active) continue;
            const rowValue = rows[actor.lane].value;
            actor.relLane = M.laneRel(actor.lane, lane.value, n);
            actor.relRow = M.rowRel(actor.row, rowValue, lanes[actor.lane].items.length);
            actor.cellLane = Math.round(actor.relLane + laneFrac);
            actor.cellRow = Math.round(actor.relRow + rowValue - Math.round(rowValue));
            if (actor.cellRow < R.rowMin || actor.cellRow > R.rowMax || actor.cellLane < R.laneMin || actor.cellLane > R.laneMax) { releaseActor(actor); assignDirty = true; }
        }

        const m = matrices.array, dm = dividers.instanceMatrix.array, fades = cellFade.array;
        let dividerCount = 0;
        shownLanes.length = 0;
        for (let li = R.laneMin; li <= R.laneMax; li++) {
            const index = M.wrap(laneBase + li, n), shelf = lanes[index], count = shelf.items.length;
            const base = Math.round(rows[index].value), rowFrac = rows[index].value - base;
            const relLane = li - laneFrac, x = relLane * R.col, strength = M.laneStrength(relLane) * R.hill;
            /* A shelf owns one slot; every other slot that would repeat it stays empty. */
            const laneFade = M.laneFade(relLane, n);
            const lifted = fanOut && index === fanLane;
            if (laneFade > 0) shownLanes.push(index);
            for (let ri = R.rowMin; ri <= R.rowMax; ri++) {
                const cell = (li - R.laneMin) * ROWS + (ri - R.rowMin), o = cell * 16;
                const relRow = ri - rowFrac, y = R.baseY + M.settle(relRow) * strength, z = relRow * R.row;
                cellX[cell] = x; cellY[cell] = y; cellZ[cell] = z;
                const fade = laneFade > 0 ? laneFade * M.rowFade(relRow, count) : 0;
                fades[cell] = fade;
                let shown = fade > 0 && !lifted ? 1 : 0;
                if (shown) for (const actor of actors) if (actor.active && actor.lane === index && actor.cellLane === li && actor.cellRow === ri) shown = 0;
                cellShown[cell] = shown;
                if (!shown) { m.fill(0, o, o + 15); m[o + 15] = 1; }
                else {
                    const a = (M.settle(relRow + 0.5) - M.settle(relRow - 0.5)) * strength * 0.024, c = Math.cos(a), s = Math.sin(a);
                    m[o] = 1; m[o + 1] = 0; m[o + 2] = 0; m[o + 3] = 0;
                    m[o + 4] = 0; m[o + 5] = c; m[o + 6] = s; m[o + 7] = 0;
                    m[o + 8] = 0; m[o + 9] = -s; m[o + 10] = c; m[o + 11] = 0;
                    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
                }
                const group = shelf.groupOf[cellItem[cell]];
                if (fade > 0 && !lifted && group >= 0 && shelf.groups[group].start === cellItem[cell] && dividerCount < DIVIDER.max && count > 1) {
                    const d = dividerCount * 16;
                    dm.fill(0, d, d + 16);
                    dm[d] = 1; dm[d + 5] = 1; dm[d + 10] = 1; dm[d + 15] = 1;
                    /* Tabs next to the pickup slot duck below the lifted case. */
                    dm[d + 12] = x - C.w / 2 + 0.1 + DIVIDER.w / 2;
                    dm[d + 13] = R.baseY + M.settle(relRow - 0.5) * strength + C.h + DIVIDER.rise - DIVIDER.duck * M.bell(relRow - 0.5, 1.4) * M.bell(relLane, 0.5) - DIVIDER.h / 2;
                    dm[d + 14] = z - R.row / 2;
                    dividerUv.array.set(labelRect(shelf.groups[group]), dividerCount * 4);
                    dividerFade.array[dividerCount] = fade;
                    dividerCount += 1;
                }
            }
        }
        matrices.needsUpdate = true; cellFade.needsUpdate = true;
        dividers.count = dividerCount;
        dividers.instanceMatrix.needsUpdate = true;
        dividerUv.needsUpdate = true; dividerFade.needsUpdate = true;

        for (const actor of actors) {
            if (!actor.active) continue;
            const lift = actor.lift.value, group = actor.group;
            const eased = M.smooth(lift);
            group.position.set(actor.relLane * R.col, R.baseY + M.field(actor.relRow, actor.relLane) + lift * POSE.lift, actor.relRow * R.row);
            group.rotation.set(M.tilt(actor.relRow, actor.relLane) * (1 - eased), actor.turn.value * (1 - e) * RAD, 0);
            const rackGain = M.lerp(GAIN.far, GAIN.near, M.bell(actor.relLane, 0.8) * M.bell(actor.relRow, 9));
            actor.print.uniforms.uSeat.value = 1 - M.smooth(lift * 2.5);
            dress(actor, M.lerp(rackGain, GAIN.hero, eased), M.lerp(0.5, 1.25, eased), actor.selected ? M.smooth((lift - 0.8) / 0.2) * (1 - e) : 0, actor.selected);
        }
        if (fanLane >= 0) layoutFan(e, n);
    }
    /* Print, badge and lamp of one glass case. */
    function dress(actor, printGain, badgeGain, lit, lamp) {
        actor.print.uniforms.uGain.value = printGain;
        actor.badge.uniforms.uGain.value = badgeGain;
        const rect = badgeRects.get(actor.item.id);
        if (rect) actor.badge.uniforms.uRect.value.set(...rect); else actor.badge.uniforms.uRect.value.set(0, 0, 0, 0);
        if (!actor.artTex && !actor.nextTex) actor.print.uniforms.uRectA.value.set(...tileRect(actor.item.id));
        actor.lamp.visible = actor.ring.visible = lit > 0.01 || lamp;
        actor.lampMat.emissive.set(actor.glowAmount.value > 0.02 ? '#ffd88a' : '#8fa6c4');
        actor.lampMat.emissiveIntensity = 0.35 * lit + 2.8 * actor.glowAmount.value;
        actor.glow.material.opacity = 0.9 * actor.glowAmount.value;
        actor.glow.visible = actor.glowAmount.value > 0.01;
    }
    /* Form A: every work of the week leaves its shelf slot and joins its day's bundle. */
    function layoutFan(e, n) {
        const shelf = lanes[fanLane], total = shelf.items.length;
        const s = M.smooth(fanP.value), out = fanP.value > 0;
        const relLane = M.laneRel(fanLane, lane.value, n), rowValue = rows[fanLane].value;
        const selected = selLane === fanLane ? selRow : -1;
        const spread = 1 + 2.5 * e;
        for (let k = 0; k < fanCases.length; k++) {
            const fc = fanCases[k], group = fc.group;
            group.visible = out && k < fanCount;
            if (!group.visible) continue;
            const day = fanDays[fc.day], mine = k === selected;
            /* Along the rim relative to the selected work; the ring closes on itself. */
            let arc = fanArc(k) - fanAnchorX.value;
            arc -= Math.round(arc / fanTotal) * fanTotal;
            /* The selected work steps out and rises; the others in its row make room. */
            if (!mine && selected >= 0 && fanCases[selected].day === fc.day && fanCases[selected].tier === fc.tier) arc += Math.sign(k - selected) * FAN.part * day.open.value;
            const a = arc / FAN.radius * (mine ? 1 : spread);
            const depth = FAN.radius - fc.tier * FAN.tierBack - fc.col * 0.2 + fc.lift.value * FAN.out;
            const lx = Math.sin(a) * depth, lz = Math.cos(a) * depth - FAN.radius;
            const fx = FAN.ox + lx * FAN.cos + lz * FAN.sin, fz = FAN.oz - lx * FAN.sin + lz * FAN.cos;
            const fy = R.baseY + fc.tier * FAN.tierRise + fc.lift.value * FAN.raise - (mine ? 0 : 7 * e * e)
                + Math.sin(Math.PI * s) * (2.2 + 0.1 * k);
            const relRow = M.rowRel(k, rowValue, total);
            group.position.set(M.lerp(relLane * R.col, fx, s), M.lerp(R.baseY + M.field(relRow, relLane), fy, s), M.lerp(relRow * R.row, fz, s));
            group.rotation.set(M.tilt(relRow, relLane) * (1 - s), s * (FAN.yaw * RAD + a * (1 - e)), 0);
            const rackGain = M.lerp(GAIN.far, GAIN.near, M.bell(relLane, 0.8) * M.bell(relRow, 9));
            const focus = selected >= 0 && fanCases[selected].day === fc.day;
            dress(fc, M.lerp(rackGain, mine ? GAIN.hero : focus ? 1.08 : 0.86, s), M.lerp(0.5, mine ? 1.25 : 1, s), mine ? s * (1 - e) : 0, mine && s > 0.5);
            fc.plate.visible = fc.first && s > 0.6; fc.stem.visible = false;
            fc.plate.material.uniforms.uGain.value = M.smooth((s - 0.6) / 0.4) * (1 - e) * (focus ? 1 : 0.8);
        }
        for (const ring of tableLines) { ring.visible = s > 0.01; ring.material.opacity = ring.userData.opacity * s * (1 - 0.6 * e); }
    }

    function applyCamera(e) {
        const fanned = fanLane >= 0 ? M.smooth(fanP.value) : 0;
        M.mixView(M.viewFor('browse', aspect), M.viewFor('fan', aspect), fanned, baseView);
        M.mixView(baseView, M.viewFor('detail', aspect), e, view);
        /* A dossier opened on the turntable is read where the case stands, facing the way the table faces. */
        view.ax = baseView.ax; view.az = baseView.az; view.dy = baseView.dy; view.yaw -= FAN.yaw * fanned * e;
        view.yaw += swayYaw.value; view.el += swayEl.value;
        /* The shelves stay under the fan as its setting, a little dimmer. */
        lighting.uRackGain.value = 1 - 0.15 * fanned;
        M.cameraFrame(view, aspect, frame);
        camera.position.set(frame.px, frame.py, frame.pz);
        camera.fov = frame.fov; camera.aspect = aspect;
        camera.near = Math.max(4, view.dist - 70); camera.far = view.dist + 140;
        camera.up.set(0, 1, 0);
        camera.lookAt(frame.ax, frame.ay, frame.az);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        scene.fog.near = lighting.uFogNear.value = view.dist + view.fogNear;
        scene.fog.far = lighting.uFogFar.value = view.dist + view.fogFar;
        const px = (canvas.height || 1) / 1152;
        focus.uNear.value = camera.near; focus.uFar.value = camera.far; focus.uFocus.value = view.dist;
        focus.uAperture.value = view.aperture * px; focus.uMaxBlur.value = view.maxBlur * px;
        const u = finalMat.uniforms;
        u.uRight.value.set(view.right0, view.right1, view.rightS);
        u.uTop.value.set(0, view.top1, view.topS);
        u.uBottom.value.set(view.bottom0, view.bottom1, view.bottomS);
        u.uSpots.value = view.spots;
    }

    /* Advance every spring by dt. Returns true while anything is still moving. */
    function update(dt) {
        const n = laneCount();
        if (!n) return false;
        let moving = false;
        const snap = reduced;
        const step = (s, target, rate, eps, veps) => {
            if (snap) { s.value = target; s.velocity = 0; return; }
            if (s.value === target && s.velocity === 0) return;
            M.damp(s, target, rate, dt);
            if (M.settled(s, target, eps, veps)) { s.value = target; s.velocity = 0; } else moving = true;
        };
        step(lane, laneTarget, RATE.lane, 0.0006, 0.004);
        for (let i = 0; i < n; i++) step(rows[i], rowTargets[i], RATE.row, 0.0006, 0.004);
        if (snap) open.snap(openTarget); else { open.update(openTarget, dt); if (!open.isSettled()) moving = true; }
        const e = open.value;
        step(swayYaw, M.clamp(lane.velocity / 2.5, -1, 1) * 1.03 * (1 - e), RATE.sway, 0.002, 0.01);
        step(swayEl, M.clamp(rows[selLane].velocity / 3, -1, 1) * 0.34 * (1 - e), RATE.sway, 0.002, 0.01);

        const nearLane = Math.abs(lane.value - laneTarget) < 0.6, nearRow = Math.abs(rows[selLane].value - rowTargets[selLane]) < 0.75;
        const arriving = nearLane && nearRow;
        const fanned = fanLane >= 0 && selLane === fanLane;
        if (fanLane >= 0) {
            const before = moving;
            moving = false;
            const selected = fanned ? Math.min(selRow, fanCount - 1) : -1;
            for (let d = 0; d < fanDays.length; d++) step(fanDays[d].open, selected >= 0 && fanCases[selected].day === d ? 1 : 0, RATE.fanSlide, 0.002, 0.01);
            fanCursors();
            if (selected >= 0) {
                /* The table turns so that the selected work stands at the front, the short way round. */
                let tx = fanArc(selected);
                while (tx - fanAnchorX.value > fanTotal / 2) tx -= fanTotal;
                while (tx - fanAnchorX.value < -fanTotal / 2) tx += fanTotal;
                if (fanP.value === 0) { fanAnchorX.value = tx; fanAnchorX.velocity = 0; }
                step(fanAnchorX, tx, RATE.fanSlide, 0.002, 0.01);
            }
            step(fanP, fanned && nearLane ? 1 : 0, RATE.fan, 0.001, 0.005);
            let upgrades = 0;
            for (let k = 0; k < fanCount; k++) {
                const fc = fanCases[k];
                step(fc.lift, k === selected ? 1 : 0, 14, 0.002, 0.01);
                step(fc.glowAmount, k === selected && lampHover && e < 0.05 ? 1 : 0, 18, 0.01, 0.05);
                if (fanP.value > 0.3 && fc.art === 0 && upgrades < 2) { upgradeArt(fc); upgrades += 1; }
                if (advanceArt(fc, dt, snap)) moving = true;
            }
            fanMoving = moving;
            moving = moving || before;
        }
        if (arriving && !fanned && !actorFor(selLane, selRow)) { const actor = acquireActor(selLane, selRow, snap); if (actor) actor.selected = true; }
        for (const actor of actors) {
            if (!actor.active) continue;
            actor.selected = actor.lane === selLane && actor.row === selRow;
            const liftGoal = M.liftTarget(actor.selected, arriving || openTarget === 1, actor.turn.value);
            step(actor.lift, liftGoal, RATE.lift, 0.0008, 0.006);
            const turnGoal = M.turnTarget(actor.selected, actor.lift.value * POSE.lift);
            step(actor.turn, turnGoal, turnGoal === 0 ? RATE.turnBack : RATE.turn, 0.02, 0.1);
            step(actor.glowAmount, actor.selected && lampHover && e < 0.05 ? 1 : 0, 18, 0.01, 0.05);
            if (!actor.selected && actor.lift.value === 0 && actor.turn.value === 0) { releaseActor(actor); assignDirty = true; continue; }
            if (actor.selected && actor.lift.value === 1 && !moving) {
                actor.heldFor += dt;
                if (actor.art === 0 && actor.heldFor > 0.18) upgradeArt(actor);
                if (actor.art === 0) moving = true;
            } else actor.heldFor = 0;
            if (advanceArt(actor, dt, snap)) moving = true;
        }
        return moving;
    }
    /* Cross-fade of a case's print to its next texture. Returns true while it is still fading. */
    function advanceArt(actor, dt, snap) {
        if (!(actor.fade > 0)) return false;
        actor.fade = Math.min(1, actor.fade + dt / (snap ? 0.001 : 0.26));
        actor.print.uniforms.uMix.value = M.smooth(actor.fade);
        if (actor.fade < 1) return true;
        if (actor.artTex) actor.artTex.dispose();
        actor.artTex = actor.nextTex; actor.nextTex = null;
        actor.print.uniforms.tA.value = actor.print.uniforms.tB.value;
        actor.print.uniforms.uRectA.value.copy(actor.print.uniforms.uRectB.value);
        actor.print.uniforms.uMix.value = 0;
        actor.fade = 0;
        return false;
    }

    function draw() {
        if (!laneCount() || !width) return;
        const e = open.value;
        layout(e);
        applyCamera(e);
        renderer.info.reset();
        renderer.setRenderTarget(rt);
        renderer.render(scene, camera);
        prefilterMat.uniforms.uTexel.value.set(1 / rt.width, 1 / rt.height);
        pass(prefilterMat, down[0]);
        for (let i = 1; i < down.length; i++) {
            downMat.uniforms.tSrc.value = down[i - 1].texture;
            downMat.uniforms.uTexel.value.set(1 / down[i - 1].width, 1 / down[i - 1].height);
            pass(downMat, down[i]);
        }
        let coarse = down[down.length - 1];
        for (let i = up.length - 1; i >= 0; i--) {
            upMat.uniforms.tCoarse.value = coarse.texture;
            upMat.uniforms.tLevel.value = down[i].texture;
            upMat.uniforms.uTexel.value.set(1 / coarse.width, 1 / coarse.height);
            upMat.uniforms.uRange.value.set(UP_RANGE[i][0], UP_RANGE[i][1]);
            pass(upMat, up[i]);
            coarse = up[i];
        }
        pass(finalMat, null);
        stats.rendered += 1; stats.calls = renderer.info.render.calls; stats.triangles = renderer.info.render.triangles;
        reportLamp(e);
    }

    /* The lamp is a DOM button over the lens: tell the page where it is once the case is at rest. */
    const lampWorld = new THREE.Vector3();
    function reportLamp(e) {
        if (!options.onLamp) return;
        let holder = null;
        if (fanLane >= 0 && selLane === fanLane) {
            if (fanP.value === 1 && !fanMoving && selRow < fanCount) holder = fanCases[selRow].group;
        } else {
            const actor = actorFor(selLane, selRow);
            if (actor && actor.selected && actor.lift.value === 1 && actor.turn.value === POSE.turn) holder = actor.group;
        }
        let next = null;
        if (holder && e === 0 && openTarget === 0) {
            holder.updateMatrixWorld(true);
            lampWorld.copy(LAMP).applyMatrix4(holder.matrixWorld).project(camera);
            const x = (lampWorld.x + 1) / 2 * width, y = (1 - lampWorld.y) / 2 * height;
            next = { x: Math.round(x * 2) / 2, y: Math.round(y * 2) / 2, r: Math.max(14, 0.3 * height / view.span) };
        }
        if ((next === null) !== (lampShown === null) || (next && (next.x !== lampShown.x || next.y !== lampShown.y))) {
            lampShown = next;
            options.onLamp(next);
        }
    }

    function tick(now) {
        raf = 0;
        if (disposed || debug.manual) return;
        const elapsed = now - lastTime;
        const dt = Math.min(0.05, Math.max(0.001, elapsed / 1000));
        lastTime = now;
        if (wasActive) {
            stats.frames[stats.count % stats.frames.length] = elapsed;
            stats.count += 1;
            if (elapsed > 34) stats.slow += 1;
            governorSample(elapsed);
        }
        const uploaded = uploadTiles(wasActive ? 2 : 6);
        const moving = update(wasActive ? dt : 1 / 60);
        draw();
        wasActive = moving;
        if (moving || uploadQueue.length || uploaded || assignDirty) invalidate();
    }
    function invalidate() {
        if (!raf && !disposed && !debug.manual) { if (!wasActive) lastTime = performance.now(); raf = requestAnimationFrame(tick); }
    }
    /* Sustained slow frames lower the render resolution; a single hitch does not. */
    let slowRun = 0, sampleCount = 0, sampleSum = 0;
    function governorSample(elapsed) {
        sampleSum += elapsed; sampleCount += 1;
        if (sampleCount < 40) return;
        const average = sampleSum / sampleCount;
        sampleSum = 0; sampleCount = 0;
        slowRun = average > 24 ? slowRun + 1 : 0;
        if (slowRun >= 2 && governor > 0.55) { governor = Math.max(0.5, governor * 0.8); slowRun = 0; resize(); }
    }

    function resize() {
        const rect = canvas.getBoundingClientRect();
        width = Math.max(1, rect.width); height = Math.max(1, rect.height);
        aspect = width / height;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        scale = Math.min(dpr, Math.sqrt(MAX_PIXELS / (width * height))) * governor;
        stats.scale = +scale.toFixed(3);
        const w = Math.max(2, Math.round(width * scale)), h = Math.max(2, Math.round(height * scale));
        renderer.setSize(w, h, false);
        rt.setSize(w, h);
        for (let i = 0; i < down.length; i++) down[i].setSize(Math.max(1, Math.round(w / (2 << i))), Math.max(1, Math.round(h / (2 << i))));
        for (let i = 0; i < up.length; i++) up[i].setSize(down[i].width, down[i].height);
        finalMat.uniforms.uRes.value.set(w, h);
        lampShown = null;
        invalidate();
    }

    /* ---------------------------------------------------------------- picking */
    const ray = new THREE.Vector3(), origin = new THREE.Vector3(), local = new THREE.Vector3(), localDir = new THREE.Vector3(), inverse = new THREE.Matrix4();
    function slab(ox, oy, oz, dx, dy, dz, x0, x1, y0, y1, z0, z1) {
        let t0 = -Infinity, t1 = Infinity, a, b;
        if (Math.abs(dx) < 1e-9) { if (ox < x0 || ox > x1) return -1; } else { a = (x0 - ox) / dx; b = (x1 - ox) / dx; if (a > b) { const t = a; a = b; b = t; } if (a > t0) t0 = a; if (b < t1) t1 = b; }
        if (Math.abs(dy) < 1e-9) { if (oy < y0 || oy > y1) return -1; } else { a = (y0 - oy) / dy; b = (y1 - oy) / dy; if (a > b) { const t = a; a = b; b = t; } if (a > t0) t0 = a; if (b < t1) t1 = b; }
        if (Math.abs(dz) < 1e-9) { if (oz < z0 || oz > z1) return -1; } else { a = (z0 - oz) / dz; b = (z1 - oz) / dz; if (a > b) { const t = a; a = b; b = t; } if (a > t0) t0 = a; if (b < t1) t1 = b; }
        return t1 >= t0 && t1 > 0 ? Math.max(t0, 0) : -1;
    }
    function maskAt(x, y) {
        const u = finalMat.uniforms, s = THREE.MathUtils.smoothstep;
        let m = s(x, u.uRight.value.x, u.uRight.value.y) * u.uRight.value.z;
        m = Math.max(m, (1 - s(y, u.uTop.value.x, u.uTop.value.y)) * u.uTop.value.z);
        m = Math.max(m, (1 - s(1 - y, u.uBottom.value.x, u.uBottom.value.y)) * u.uBottom.value.z);
        return m;
    }
    /* What a click at this client position hits. Same boxes the rack is drawn from. */
    function pick(clientX, clientY) {
        if (!laneCount() || open.value > 0.02) return null;
        const rect = canvas.getBoundingClientRect();
        const sx = (clientX - rect.left) / rect.width, sy = (clientY - rect.top) / rect.height;
        /* Anything still faintly visible through a reading mask stays selectable. */
        if (sx < 0 || sx > 1 || sy < 0 || sy > 1 || maskAt(sx, sy) > 0.9) return null;
        origin.copy(camera.position);
        ray.set(sx * 2 - 1, 1 - sy * 2, 0.5).unproject(camera).sub(origin).normalize();
        let best = Infinity, hit = null;
        for (const actor of actors) {
            if (!actor.active) continue;
            inverse.copy(actor.group.matrixWorld).invert();
            local.copy(origin).applyMatrix4(inverse);
            localDir.copy(ray).transformDirection(inverse);
            const t = slab(local.x, local.y, local.z, localDir.x, localDir.y, localDir.z, -C.w / 2, C.w / 2, 0, C.h, -C.d / 2, C.d / 2);
            if (t >= 0 && t < best) { best = t; hit = { lane: actor.lane, row: actor.row, actor: true, selected: actor.selected, x: 0, z: 0 }; }
        }
        if (fanLane >= 0 && fanP.value > 0.5) {
            for (let k = 0; k < fanCount; k++) {
                inverse.copy(fanCases[k].group.matrixWorld).invert();
                local.copy(origin).applyMatrix4(inverse);
                localDir.copy(ray).transformDirection(inverse);
                const t = slab(local.x, local.y, local.z, localDir.x, localDir.y, localDir.z, -C.w / 2, C.w / 2, 0, C.h, -C.d / 2, C.d / 2);
                if (t >= 0 && t < best) { best = t; hit = { lane: fanLane, row: k, actor: true, selected: selLane === fanLane && k === selRow, x: 0, z: 0 }; }
            }
        }
        const laneFrac = lane.value - Math.round(lane.value);
        for (let cell = 0; cell < CELLS; cell++) {
            if (!cellShown[cell] || cellFade.array[cell] < 0.3) continue;
            const relLane = Math.floor(cell / ROWS) + R.laneMin - laneFrac;
            if (Math.abs(cellZ[cell] / R.row) > -R.rowMin - 2.2 || relLane < R.laneMin + 0.4 || relLane > R.laneMax - 0.4) continue;
            const t = slab(origin.x, origin.y, origin.z, ray.x, ray.y, ray.z, cellX[cell] - C.w / 2, cellX[cell] + C.w / 2, cellY[cell], cellY[cell] + C.h, cellZ[cell] - C.d / 2, cellZ[cell] + C.d / 2);
            if (t >= 0 && t < best) { best = t; hit = { lane: cellLane[cell], row: cellItem[cell], actor: false, selected: false, x: cellX[cell] / R.col, z: cellZ[cell] / R.row }; }
        }
        return hit;
    }
    function hoverAt(clientX, clientY) {
        const hit = clientX == null ? null : pick(clientX, clientY);
        const on = hit && !hit.actor ? 1 : 0;
        if (on !== hover.z || (on && (hover.x !== hit.x || hover.y !== hit.z))) {
            hover.set(on ? hit.x : 0, on ? hit.z : 0, on);
            invalidate();
        }
        return Boolean(hit && !hit.selected);
    }

    /* ---------------------------------------------------------------- public */
    function setLanes(next, laneIndex, rowIndices) {
        for (const actor of actors) if (actor.active) releaseActor(actor);
        lanes = next;
        selLane = laneIndex; selRow = rowIndices[laneIndex];
        lane.value = laneTarget = laneIndex; lane.velocity = 0;
        rows = rowIndices.map((index) => M.spring(index));
        rowTargets = rowIndices.slice();
        lastLaneBase = NaN; lastRowBases = [];
        badgeRects.clear();
        assignDirty = true;
        fanLane = lanes.findIndex((shelf) => shelf.fan);
        fanDays = []; fanCount = 0;
        for (const fc of fanCases) fc.group.visible = false;
        if (fanLane >= 0) {
            const shelf = lanes[fanLane];
            fanCount = Math.min(shelf.items.length, FAN.max);
            while (fanCases.length < fanCount) fanCases.push(buildFanCase());
            shelf.groups.forEach((group, d) => {
                const end = Math.min(d + 1 < shelf.groups.length ? shelf.groups[d + 1].start : shelf.items.length, fanCount);
                if (group.start < fanCount) fanDays.push({ start: group.start, count: end - group.start, open: M.spring(selLane === fanLane && shelf.groupOf[selRow] === d ? 1 : 0), cursor: 0, step: FAN.rest });
            });
            for (let k = 0; k < fanCount; k++) {
                const fc = fanCases[k];
                fc.item = shelf.items[k]; fc.day = shelf.groupOf[k]; fc.first = fanDays[fc.day].start === k;
                fc.lift.value = selLane === fanLane && k === selRow ? 1 : 0; fc.lift.velocity = 0;
                fc.glowAmount.value = 0; fc.glowAmount.velocity = 0; fc.art = 0; fc.artToken += 1;
                if (fc.nextTex) { fc.nextTex.dispose(); fc.nextTex = null; }
                setArt(fc, null, tileRect(fc.item.id), true);
                if (fc.first) {
                    const r = labelRect(shelf.groups[fc.day]);
                    fc.plate.material.uniforms.uRect.value.set(r[0], r[1], r[2], r[3] * 80 / 126);
                }
            }
            fanP.value = selLane === fanLane ? 1 : 0; fanP.velocity = 0;
            fanCursors();
            if (selLane === fanLane && selRow < fanCount) {
                fanAnchorX.value = fanArc(selRow);
            }
            fanAnchorX.velocity = fanAnchorZ.velocity = 0;
        }
        if (selLane !== fanLane) { const actor = acquireActor(selLane, selRow, true); if (actor) actor.selected = true; }
        invalidate();
    }
    function select(laneIndex, rowIndex) {
        const n = laneCount();
        if (!n) return;
        /* The rail travels by what is on stage: a shelf two slots ahead comes two slots nearer. */
        laneTarget += Math.round(M.laneRel(laneIndex, laneTarget, n));
        rowTargets[laneIndex] += Math.round(M.rowRel(rowIndex, rowTargets[laneIndex], lanes[laneIndex].items.length));
        selLane = laneIndex; selRow = rowIndex;
        invalidate();
    }
    function setView(isOpen) { openTarget = isOpen ? 1 : 0; invalidate(); }
    function setBadge(id, badge) {
        if (badge) badgeRects.set(id, badgeRect(badge)); else badgeRects.delete(id);
        assignDirty = true;
        invalidate();
    }
    function setLamp(on) { lampHover = Boolean(on); invalidate(); }
    function describe() {
        const actor = lanes.length ? actorFor(selLane, selRow) : null;
        const quad = M.heroQuad(frame, actor ? actor.turn.value * (1 - open.value) : 0, width, height);
        return {
            lane: lane.value, laneTarget, row: lanes.length ? rows[selLane].value : 0, rowTarget: lanes.length ? rowTargets[selLane] : 0,
            open: open.value, lift: actor ? actor.lift.value : 0, turn: actor ? actor.turn.value * (1 - open.value) : 0,
            fan: fanLane >= 0 ? fanP.value : 0, fanSettled: fanLane >= 0 && selLane === fanLane && fanP.value === 1 && !fanMoving, fanCases: fanCount,
            shelves: shownLanes.slice(), shelfCount: lanes.length,
            hero: actor ? [actor.group.position.x, actor.group.position.y, actor.group.position.z] : null,
            quad: actor ? quad : null, actors: actors.filter((a) => a.active).length, art: actor ? actor.art : 0,
            tiles: { ready: [...tiles.values()].filter((t) => t.state === 'ready').length, pending: loadQueue.length + loading + uploadQueue.length },
            yaw: view.yaw, el: view.el, dist: view.dist, span: view.span, scale: stats.scale, calls: stats.calls, triangles: stats.triangles, rendered: stats.rendered,
        };
    }
    /* Fixed-step driving for filmstrips and continuity checks. */
    debug.freeze = (on) => { debug.manual = Boolean(on); if (!on) { wasActive = false; invalidate(); } };
    debug.advance = (dt) => { uploadTiles(6); const moving = update(dt); draw(); return moving; };
    debug.describe = describe;
    debug.frames = () => ({ intervals: Array.from(stats.frames.subarray(0, Math.min(stats.count, stats.frames.length))), slow: stats.slow, rendered: stats.rendered });
    debug.resetFrames = () => { stats.count = 0; stats.slow = 0; };
    debug.renderer = () => { const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown'; };

    const onMotion = () => { reduced = reducedQuery.matches; invalidate(); };
    reducedQuery.addEventListener('change', onMotion);
    const onLost = (event) => { event.preventDefault(); disposed = true; if (options.onLost) options.onLost(); };
    canvas.addEventListener('webglcontextlost', onLost);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    /* First frame: programs compiled off the main thread where the driver allows, the nearest covers already in the atlas. */
    setLanes(options.lanes, options.lane, options.rows);
    resize();
    layout(0);
    applyCamera(0);
    lap('layout');
    /* One program at a time, with a frame in between whenever building one took noticeable time. */
    renderer.setRenderTarget(rt);
    for (const object of actors[0].group.children.concat(rackMeshes, [dividers, floor])) {
        const began = performance.now();
        const ready = renderer.compileAsync(object, camera, scene);
        const spent = performance.now() - began;
        await ready;
        if (spent > 6) await nextFrame();
    }
    lap('compile-scene');
    /* The post programs too: intermediate passes against a float target, the last one against the screen. */
    const warm = new THREE.Scene();
    for (const material of [prefilterMat, downMat, upMat]) warm.add(new THREE.Mesh(G.quad, material));
    renderer.setRenderTarget(down[0]);
    await renderer.compileAsync(warm, postCam);
    warm.clear();
    warm.add(new THREE.Mesh(G.quad, finalMat));
    renderer.setRenderTarget(null);
    await renderer.compileAsync(warm, postCam);
    lap('compile-post');
    await nextFrame();
    const deadline = performance.now() + 700;
    const first = lanes[selLane].items[selRow];
    while (performance.now() < deadline) {
        uploadTiles(8);
        const tile = tiles.get(first.id);
        if (!first.cover || (tile && (tile.state === 'ready' || tile.state === 'failed')) && uploadQueue.length === 0 && [...tiles.values()].filter((t) => t.state === 'ready').length >= Math.min(24, wanted.size)) break;
        await nextFrame();
    }
    lap('tiles');
    draw();
    lap('first-frame');
    debug.init = () => laps.map((entry, i) => [entry[0], i ? entry[1] - laps[i - 1][1] : entry[1]]);

    return {
        setLanes, select, setView, setBadge, setLamp, pick, hover: hoverAt, resize, invalidate, debug,
        dispose() {
            disposed = true;
            if (raf) cancelAnimationFrame(raf);
            observer.disconnect();
            reducedQuery.removeEventListener('change', onMotion);
            canvas.removeEventListener('webglcontextlost', onLost);
            renderer.dispose();
        },
    };
}
