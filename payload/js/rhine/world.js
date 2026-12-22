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

import { createTransport } from './transport.js?ui=46f02aa0d63869';
const M = window.RhineOptics;
const C = M.CASE, R = M.RACK, POSE = M.POSE;
const RAD = Math.PI / 180;
const LANES = R.laneMax - R.laneMin + 1, ROWS = R.rowMax - R.rowMin + 1, CELLS = LANES * ROWS;
const NIGHT = { bg: '#07111f', floor: '#050b15', key: '#e8f1ff', side: '#d4edff', sky: '#eff7ff', ground: '#56708c' };
const LIGHT = { hemi: 0.51, key: 2.45, side: 2.72, env: 0.76, exposure: 1.09 };
const KEY_DIR = new THREE.Vector3(-0.42, 0.82, 0.39).normalize();
const SIDE_DIR = new THREE.Vector3(-0.92, 0.3, 0.25).normalize();
const GAIN = { far: 0.45, near: 0.95, hero: 1.25 };
const INK = { local: '#baf2ca', network: '#f3b35a', ink: '#11140e' };
const TILE = { cols: 22, rows: 18, w: 152, h: 220, pad: 4 };
const ATLAS_W = TILE.cols * TILE.w, ATLAS_H = TILE.rows * TILE.h;
const BADGE = { cols: 16, rows: 36, w: 128, h: 56, size: 2048 };
const LABEL = { cols: 8, rows: 16, w: 256, h: 128, size: 2048 };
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
uniform vec4 uBlocker;
uniform vec3 uNormal;
/* Analytic soft shadow of the lifted sleeve. Trace the bevel's ray to the key,
   resolve against the moving, rotated object, penumbra from source separation. */
float liftedShade(vec3 point){
    float d=dot(uNormal,uKeyDir);
    if(uBlocker.w<.01 || abs(d)<.035)return 1.;
    float flight=dot(uNormal,uBlocker.xyz-point)/d;
    if(flight<=0.)return 1.;
    vec3 t=point+flight*uKeyDir-uBlocker.xyz;
    vec2 q=abs(vec2(dot(t,vec3(uNormal.z,0.,-uNormal.x)),t.y))-vec2(1.95,2.225);
    float gap=.06+flight*.23;
    return 1.-uBlocker.w*.49*(1.-smoothstep(-gap,gap,max(q.x,q.y)));
}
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
attribute float aPart; attribute float aFade; attribute vec4 aUv; varying vec4 vSheet;
varying vec3 vAt; varying vec3 vN; varying vec3 vLocal; varying float vDepth; varying vec2 vCell; varying float vPart; varying float vFade;
void main() {
  vSheet = aUv; vLocal = position; vPart = aPart; vFade = aFade; vAt=(instanceMatrix*vec4(position,1.0)).xyz;
  vN = mat3(instanceMatrix) * normal;
  vCell = ${CELL_OF_INSTANCE};
  vec4 mv = viewMatrix * (instanceMatrix * vec4(position, 1.0));
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
/* Single depth-writing pass for the many overlapping acrylic spines. */
const SHELL_FRAG = `
${GLSL_COMMON}
uniform sampler2D tInlay; varying vec4 vSheet; uniform vec3 uShell; uniform vec3 uBehind; uniform vec3 uHover;
varying vec3 vAt; varying vec3 vN; varying vec3 vLocal; varying float vDepth; varying vec2 vCell; varying float vPart; varying float vFade;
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
  float zoneLight=nearness(vCell);
    vec3 eye=normalize(cameraPosition-vAt);
    float fresnel=pow(clamp(1.-abs(dot(eye,n)),0.,1.),3.);
    vec3 ref=reflect(-eye,n);
    float strip=1.-smoothstep(.01,.065,abs(ref.z+.59*ref.x-.018));
    float band=1.-smoothstep(.005,.045,abs(ref.y-ref.z*.45-.17));
    float catchLight=(.10+strip*.74+band*.32)*(.25+fresnel)*lit;
    // Diffuse return from the artwork behind a milky edge, in sleeve coordinates.
    // Ice blue at a reflecting interface. At shallow incidence the ink shows through.
    vec2 st=clamp(vec2((vLocal.x+1.11)/2.86,1.-(vLocal.y-.205)/4.04),.095,.905);
    vec3 dye=textureLod(tInlay,vSheet.xy+st*vSheet.zw,3.45).rgb;
    vec3 back=textureLod(tInlay,vSheet.xy+vec2(.69,st.y)*vSheet.zw,3.55).rgb;
    float side=1.-smoothstep(-1.84,-1.29,vLocal.x);
    float top=smoothstep(3.9,4.38,vLocal.y);
    vec3 light=mix(dye,back,.34*side);
    float luma=dot(light,vec3(.22,.7,.08));
    vec3 tint=max(vec3(.045),light*1.28-.28*luma);
    float bounce=(.45+.13*side+.08*top)*(1.-.79*metal)*(.98-.5*fresnel);
    col *= mix(vec3(1.),.22+1.54*sqrt(tint),bounce);
    col += vec3(.61,.8,1.)*catchLight;
    // Two narrow tooling lines and a reflected ribbon travel with the bevel.
    float wall=1.-face;
    float groove=1.-smoothstep(.001,.009,abs(abs(vLocal.z)-.046));
    float facet=smoothstep(.043,.07,abs(vLocal.z));
    float ribbon=1.-smoothstep(.03,.37,abs(ref.y-ref.z*.45-.18+vAt.z*.026));
    col+=wall*(1.-metal)*(vec3(.39,.65,.98)*(.08*facet+.15*ribbon)-vec3(.12*groove));
    col+=vec3(.046,.081,.143)*smoothstep(1.9,4.42,vLocal.y)*(1.-metal);
    /* A bank of bounced light under the pickup slot, tethered to the shelf. */
    float pool=exp(-.5*dot(vCell*vec2(.88,.094),vCell*vec2(.88,.094)));
    float shoulder=exp(-.5*dot(vCell*vec2(.58,.081),vCell*vec2(.58,.081)));
    col*=mix(.46,.77,zoneLight)+shoulder*mix(.09,.32,smoothstep(1.35,4.35,vLocal.y));
    col+=vec3(.18,.23,.36)*shoulder*top*.28;
    col+=pool*tint*.17*(1.-metal);
    col*=liftedShade(vAt);
  col += uHover.z * step(distance(vCell, uHover.xy), 0.3) * mix(0.05, 0.6, lit) * vec3(1.0, 0.82, 0.5);
  gl_FragColor = vec4(foggy(col * uRackGain, vDepth, rackFade(vCell) * vFade), 1.0);
}`;

const PRINT_VERT = `
varying float vProgress;
#ifdef RACK
attribute float aProgress;
attribute vec4 aUv; attribute float aFade;
varying vec4 vRect;
#else
uniform float uProgress;
#endif
varying vec2 vUv; varying vec3 vAt; varying vec3 vN; varying vec3 vLocal; varying float vDepth; varying vec2 vCell; varying float vFade;
void main() {
  vUv = uv; vLocal = position; vFade = 1.0;
#ifdef RACK
  vRect = aUv; vFade = aFade; vProgress = aProgress;
  mat4 world = instanceMatrix;
  vCell = ${CELL_OF_INSTANCE};
#else
  mat4 world = modelMatrix;
  vProgress = uProgress;
  vCell = vec2(0.0);
#endif
  vAt=(world*vec4(position,1.0)).xyz; vN = mat3(world) * vec3(0.0, 0.0, 1.0);
  vec4 mv = viewMatrix * (world * vec4(position, 1.0));
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
/* Matte ink in front of the glass: lit by the scene, never brighter than 1.6x its own colour. */
const PRINT_FRAG = `
${GLSL_COMMON}
uniform sampler2D tA;
varying float vProgress;
#ifdef RACK
varying vec4 vRect;
#else
uniform sampler2D tB; uniform vec4 uRectA; uniform vec4 uRectB; uniform float uMix; uniform float uGain; uniform float uSeat;
#endif
varying vec2 vUv; varying vec3 vAt; varying vec3 vN; varying vec3 vLocal; varying float vDepth; varying vec2 vCell; varying float vFade;
vec3 ink(sampler2D map, vec4 r) {
  vec2 p = vec2(r.x + vUv.x * r.z, r.y + (1.0 - vUv.y) * r.w);
  vec2 inside = step(vec2(0.0), p) * step(p, vec2(1.0));
  return mix(vec3(0.012, 0.02, 0.036), texture2D(map, p).rgb, inside.x * inside.y);
}
void main() {
#ifdef RACK
  vec3 albedo = ink(tA, vRect);
  float gain = mix(${f(GAIN.far)}, ${f(GAIN.near)}, nearness(vCell)) * uRackGain;
    float occl = neighbourShade(vLocal)*liftedShade(vAt);
    gain*=1.+.21*nearness(vCell);
  float fade = rackFade(vCell) * vFade;
#else
  vec3 albedo = mix(ink(tA, uRectA), ink(tB, uRectB), uMix);
  float gain = uGain;
  float occl = mix(1.0, neighbourShade(vLocal), uSeat);
  float fade = 1.0;
#endif
  vec3 col = min(albedo * irradiance(normalize(vN), occl) * PI_INV, albedo * 1.6) * gain;
#ifndef RACK
  float litInk=clamp(dot(irradiance(normalize(vN),occl)*PI_INV,vec3(.21,.72,.07)),.28,1.16);
  // Match the printed tones after the final filmic pass. Preserve the
  // separation of pale inks and keep dark details above the black point.
  vec3 inkLight=pow(albedo,vec3(.94))*(.24+.28*litInk)*min(gain,1.0);
  col=mix(col,inkLight,1.-uSeat);
#endif
  #ifndef RACK
    /* One glossy protective film over the matte ink. Its reflection moves with
       the view vector and the real hinge, never relative to the page layout. */
    vec3 eye=normalize(cameraPosition-vAt),n=normalize(vN),r=reflect(-eye,n);
    vec2 extent=min(vUv,1.-vUv);
    float seam=1.-smoothstep(.0,.005,min(extent.x,extent.y));
    float line=r.x-r.y*.61;
    float glint=1.-smoothstep(.002,.025,abs(line+.413));
    float soft=1.-smoothstep(.02,.125,abs(line+.463));
    col+=vec3(.75,.89,1.)*(.011*seam+.013*glint+.003*soft)*(1.-uSeat);
#endif
    if (vProgress > 0. && vUv.y < .047) {
        float x=(vUv.x-.035)/.93;
        float track=1.-smoothstep(.006,.010,abs(vUv.y-.023));
        vec3 ink=mix(vec3(.12,.17,.20),vec3(.19,.87,.58),step(x,vProgress));
        col=mix(col,vec3(.005,.012,.018),.82*(1.-smoothstep(.037,.047,vUv.y)));
        col=mix(col,ink,track*step(0.,x)*step(x,1.));
    }
    gl_FragColor = vec4(foggy(col, vDepth, fade), 1.0);
}`;

const PLATE_VERT = `
#ifdef MOUNT
attribute float aPart; varying float vPart; varying vec3 vNormal; varying vec3 vSeat;
#endif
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
    #ifdef MOUNT
    vPart=aPart; vNormal=mat3(instanceMatrix)*normal; vSeat=position;
    #endif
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
#ifdef MOUNT
varying float vPart; varying vec3 vNormal; varying vec3 vSeat;
#endif
varying vec2 vUv; varying float vDepth; varying float vGain; varying float vFade;
void main() {
    #ifdef MOUNT
    if(vPart>.5){
        vec3 metal=(vPart>2.5?vec3(.68,.85,.95):vPart>1.5?vec3(.19,.24,.32):vec3(.48,.58,.66));
        vec3 h=normalize(uKeyDir+normalize(cameraPosition));
        vec3 n=normalize(vNormal);
        float lobe=pow(max(dot(h,n),0.),18.);
        vec3 frame=(metal*irradiance(n,.85)*PI_INV + vec3(lobe*.29))*mix(.18,.91,smoothstep(-4.4,-.29,vSeat.y));
        gl_FragColor=vec4(foggy(frame*vGain,vDepth,vFade),1.);
        return;
    }
    #endif
    vec4 c = texture2D(tMap, vUv);
  float feather=max(fwidth(c.a),0.17);
  float coverage=smoothstep(.5-feather*.5,.5+feather*.5,c.a);
  if(coverage<.01)discard;
  gl_FragColor = vec4(foggy(c.rgb * vGain, vDepth, vFade),coverage);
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
uniform float uDistance;
uniform sampler2D tColor; uniform sampler2D tBlur; uniform sampler2D tHalo; uniform vec2 uRes; uniform vec3 uInk;
uniform vec3 uRight; uniform vec3 uTop; uniform vec3 uBottom; uniform vec4 uSpotA; uniform vec4 uSpotB; uniform float uSpots;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec4 b = texture2D(tBlur, vUv);
  vec3 sharp = texture2D(tColor, vUv).rgb;
  vec3 col = mix(sharp, b.a > 0.0001 ? b.rgb / b.a : sharp, smoothstep(2.5, 5.0, coc(vUv)));
  // Reflect only defocused light. Zero contribution on the work, badge and active disc.
  vec4 halo=texture2D(tHalo,vUv);
  vec3 radiance=halo.rgb/max(.22,halo.a);
  float scattered=smoothstep(3.0,14.,coc(vUv))*smoothstep(.05,.65,halo.a);
  float hot=dot(radiance,vec3(.2126,.7152,.0722));
  col+=scattered*(.025+.065*smoothstep(.07,.55,hot))*radiance*vec3(1.08,1.01,1.12);
  vec2 s = vec2(vUv.x, 1.0 - vUv.y);
  float m = smoothstep(uRight.x, uRight.y, s.x) * uRight.z;
  m = max(m, (1.0 - smoothstep(uTop.x, uTop.y, s.y)) * uTop.z);
  m = max(m, (1.0 - smoothstep(uBottom.x, uBottom.y, 1.0 - s.y)) * uBottom.z);
  m = max(m, (1.0 - smoothstep(0.35, 1.0, length((s - uSpotA.xy) / uSpotA.zw))) * uSpots);
  m = max(m, (1.0 - smoothstep(0.35, 1.0, length((s - uSpotB.xy) / uSpotB.zw))) * uSpots);
  float level=dot(col,vec3(.22,.70,.08));
  float flag=(1.-smoothstep(.08,.32,length((s-vec2(.917,.126))*vec2(.86,1.25))));
  m=max(m,flag*uSpots);
  col/=1.+2.8*level*pow(clamp(m,0.,1.),1.6);
  col=mix(col,uInk,m);
  vec2 q = vUv - 0.5;
  col *= 1.0 - 0.3 * dot(q, q) * 1.6;
  col += (hash(floor(vUv * uRes)) - 0.5) * 0.004;
  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  if(uDistance>0.) {
     float z=texture2D(tDepth,vUv).x*2.-1.;
     float depth=2.*uNear*uFar/(uFar+uNear-z*(uFar-uNear));
     float distant=smoothstep(3.,9.,depth-uFocus);
     gl_FragColor*=1.-uDistance*distant;
  }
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
function labelStand() {
    const face=new THREE.PlaneGeometry(DIVIDER.w,DIVIDER.h).toNonIndexed();
    const seat=extrude(roundedRect(DIVIDER.w,DIVIDER.h,.071,-DIVIDER.w/2,-DIVIDER.h/2),.053,.006,3);
    const stem=R.hill*2.15+C.h+DIVIDER.rise+.1;
    const metal=merge([
        [face,0],[seat.translate(0,0,-.034),1],
        [new THREE.BoxGeometry(.134,stem,.069).translate(-.32,-stem/2,-.094),2],
        [new THREE.BoxGeometry(.027,stem,.007).translate(-.35,-stem/2,-.057),3],
        [new THREE.BoxGeometry(.24,.072,.103).translate(-.32,-.335,-.06),1],
    ]);
    const uv=new Float32Array(metal.attributes.position.count*2);
    uv.set(face.attributes.uv.array);
    metal.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    return metal;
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
        divider: labelStand(),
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
    let presented=false,firstHolder=null,lastMoving=false,restSent=false;

    // Static PMREM of the same six lights. Start I/O while the GL context initializes.
    const roomData=options.roomData||Promise.resolve(null);
    const context=canvas.getContext('webgl2',{antialias:false,alpha:!!options.still,stencil:false,depth:false,powerPreference:'high-performance'});
    if(!context)throw new Error('WebGL 2 unavailable');
    lap('context');
    await nextFrame();
    const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: false, alpha: !!options.still, stencil: false, depth: false, powerPreference: 'high-performance' });
    if (!renderer.capabilities.isWebGL2 && renderer.capabilities.isWebGL2 !== undefined) throw new Error('webgl2 required');
    renderer.setPixelRatio(1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = LIGHT.exposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.transmissionResolutionScale = 0.5;
    renderer.info.autoReset = false;
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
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
        uFogCol: { value: new THREE.Color(NIGHT.bg) }, uFogNear: { value: 100 }, uFogFar: { value: 200 }, uRackGain: { value: 1 }, uBlocker: { value: new THREE.Vector4() }, uNormal: { value: new THREE.Vector3() },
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
        const buffer=await roomData;
        if(buffer?.byteLength===768*1024*8){
            const map=new THREE.DataTexture(new Uint16Array(buffer),768,1024,THREE.RGBAFormat,THREE.HalfFloatType);
            map.mapping=THREE.CubeUVReflectionMapping;
            map.colorSpace=THREE.LinearSRGBColorSpace;
            map.minFilter=map.magFilter=THREE.LinearFilter;
            map.needsUpdate=true;
            scene.environment=map;
            scene.environmentIntensity=LIGHT.env;
            renderer.initTexture(map);
            lap('room-cache');
        }else{
        const room = new THREE.Scene();
        room.background = new THREE.Color('#0b1425');
        const panel = (w, h, color, intensity, x, y, z) => {
            const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
            mesh.position.set(x, y, z); mesh.lookAt(0, 0, 0); room.add(mesh);
        };
        panel(16, 9, '#eef6ff', 3.2, -9, 9, 5);
        panel(2, 12, '#d8e7ff', 1.8, 11, 3, -2);
        panel(22, 3, '#829bc1', 0.72, 0, 2, -12);
        panel(.56, 12, '#effaff', 4, -6.5, .4, 11);
        panel(15, .45, '#a9d6fb', 2, .6, -4.2, 9);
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
    }
    lap('environment');
    await nextFrame();

    /* ---------------------------------------------------------------- textures */

    // r183 Source.dataReady=false reserves immutable GPU storage without
    // allocating or uploading a CPU image. Initialise *with* the full mip chain
    // before the first batch temporarily disables automatic mip generation.
    // All three sources are whole 2D canvases. No unpack subregion is needed.
    // Three r183's general copy helper performs five synchronous getParameter calls.
    function uploadCanvas(src,dst,region,at){
        const gl=context, target=gl.TEXTURE_2D;
        const handle=renderer.properties.get(dst).__webglTexture;
        if(!handle||region||!(src.image instanceof HTMLCanvasElement)||dst.type!==THREE.UnsignedByteType)
            return renderer.copyTextureToTexture(src,dst,region,at);
        renderer.state.bindTexture(target,handle,gl.TEXTURE0);
        try{
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,dst.flipY);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,dst.premultiplyAlpha);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT,dst.unpackAlignment);
            gl.texSubImage2D(target,0,at.x,at.y,gl.RGBA,gl.UNSIGNED_BYTE,src.image);
            if(dst.generateMipmaps)gl.generateMipmap(target);
        }finally{renderer.state.unbindTexture();}
    }
    function emptyAtlas(w,h) {
        const texture = new THREE.DataTexture(null,w,h,THREE.RGBAFormat,THREE.UnsignedByteType);
        texture.source.dataReady = false;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.anisotropy = maxAniso;
        texture.needsUpdate = true;
        renderer.initTexture(texture);
        return texture;
    }
    const atlasTex = emptyAtlas(ATLAS_W,ATLAS_H);
    const tileCanvas = canvasOf(TILE.w, TILE.h, true);
    const tileSource = new THREE.Texture(tileCanvas.canvas);
    const tileAt = new THREE.Vector2();
    // Only slot zero is sampled for unloaded covers. Preserve its original RGBA.
    tileCanvas.g.fillStyle = '#1a2434';
    tileCanvas.g.fillRect(0,0,TILE.w,TILE.h);
    uploadCanvas(tileSource,atlasTex,null,tileAt);
    lap('cover-storage');
    await nextFrame();
    const slotRects = [];
    for (let slot = 0; slot < TILE.cols * TILE.rows; slot++) slotRects.push([((slot % TILE.cols) * TILE.w + TILE.pad) / ATLAS_W, (Math.floor(slot / TILE.cols) * TILE.h + TILE.pad) / ATLAS_H, (TILE.w - 2 * TILE.pad) / ATLAS_W, (TILE.h - 2 * TILE.pad) / ATLAS_H]);
    const slotRect = (slot) => slotRects[slot];
    const BLANK = slotRect(0);
    const tiles = new Map();          /* AnimeId -> { slot, state, stamp, url, bitmap } */
    const freeSlots = [];
    for (let slot = TILE.cols * TILE.rows - 1; slot >= 1; slot--) freeSlots.push(slot);
    const loadQueue = [], uploadQueue = [];
    let loading = 0, stamp = 0, wanted = new Set();

    // A new badge or divider used to re-upload a complete 2048² canvas.
    // Keep a small reusable scratch canvas per slot in this frame's batch.
    function plateTexture(size) {
        return { texture:emptyAtlas(size,size), keys:new Map(), rects:[], pool:[], dirty:new Map() };
    }
    function flushPlates(sheet) {
        let left = sheet.dirty.size;
        for (const patch of sheet.dirty.values()) {
            sheet.texture.generateMipmaps = --left === 0;
            uploadCanvas(patch.source,sheet.texture,null,patch.at);
            if (sheet.pool.length < 8) sheet.pool.push(patch);
        }
        sheet.dirty.clear();
    }
    function plateSlot(sheet, layout, key, draw) {
        let slot = sheet.keys.get(key);
        if(slot!==undefined){
            // Read order, not creation order. Existing labels stay valid as new rows appear.
            sheet.keys.delete(key);
            sheet.keys.set(key,slot);
            return sheet.rects[slot];
        }
        {
            slot=sheet.keys.size;
            if(slot===layout.cols*layout.rows){
                const old=sheet.keys.keys().next().value;
                slot=sheet.keys.get(old);
                sheet.keys.delete(old);
            }
            sheet.keys.set(key,slot);
            const x = (slot % layout.cols) * layout.w, y = Math.floor(slot / layout.cols) * layout.h;
            let patch = sheet.dirty.get(slot) || sheet.pool.pop();
            if (!patch) {
                patch = canvasOf(layout.w,layout.h,true);
                patch.source = new THREE.Texture(patch.canvas);
                patch.at = new THREE.Vector2();
            }
            patch.at.set(x,y);
            patch.g.save();
            patch.g.clearRect(0,0,layout.w,layout.h);
            draw(patch.g,layout.w,layout.h);
            patch.g.restore();
            sheet.dirty.set(slot,patch);
        }
        const x = (slot % layout.cols) * layout.w, y = Math.floor(slot / layout.cols) * layout.h;
        sheet.rects[slot] = [(x + 1) / layout.size, (y + 1) / layout.size, (layout.w - 2) / layout.size, (layout.h - 2) / layout.size];
        return sheet.rects[slot];
    }
    const badgeSheet = plateTexture(BADGE.size);
    const labelSheet = plateTexture(LABEL.size);
    const badgeData = new Map();     /* AnimeId -> rect */
    function badgeRect(badge) {
        if(!badge)return null;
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
            const paper=g.createLinearGradient(0,0,w,80);
            paper.addColorStop(0,'#f2fbff');paper.addColorStop(1,'#b1dae4');
            g.fillStyle=paper;g.beginPath();g.roundRect(4,4,w-8,76,16);g.fill();
            g.fillStyle='#367489';g.beginPath();g.roundRect(15,24,6,36,3);g.fill();
            g.fillStyle='#112940';g.textBaseline='middle';g.textAlign='left';
            const sub=String(group.small||'');
            g.font='700 44px "Microsoft YaHei UI",sans-serif';
            const main=String(group.big||'');
            const used=Math.min(sub?130:208,g.measureText(main).width);
            g.fillText(main,32,42,used);
            g.font='600 27px Bahnschrift,"Microsoft YaHei UI",sans-serif';
            g.fillStyle='#30566a';if(sub)g.fillText(sub,43+used,44,196-used);
            g.fillStyle='#9fbec9';g.beginPath();g.roundRect(8,86,w-16,36,10);g.fill();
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

    // Each atlas upload, pending choice or live actor slot owns one reference.
    // Unreferenced prints are LRU, independently of the fast-scrolling atlas.
    const prints = new Map(), owners = new WeakMap();
    const idleTiles = new Set(), idleJackets = new Set(), abandoned = new Set();
    const printStats = { hits:0, misses:0, reuse:0, evictions:0, aborted:0 };
    function evictPrint(entry) {
        if (prints.get(entry.key) !== entry) return;
        prints.delete(entry.key);
        clearTimeout(entry.expire); abandoned.delete(entry);
        idleJackets.delete(entry);
        idleTiles.delete(entry);
        if (!entry.bitmap) {
            entry.controller.abort();
            printStats.aborted++;
        } else {
            entry.texture?.dispose();
            entry.bitmap.close();
            printStats.evictions++;
        }
    }
    function releasePrint(entry) {
        if (!entry || --entry.refs || prints.get(entry.key) !== entry) return;
        if (!entry.bitmap) {
            // Briefly allow an interrupted selection to reverse during a slow read.
            abandoned.add(entry);
            if (abandoned.size > 6) evictPrint(abandoned.values().next().value);
            entry.expire = setTimeout(() => evictPrint(entry), 110);
            return;
        }
        const jacket = !!entry.texture;
        const idle = jacket ? idleJackets : idleTiles;
        idle.add(entry);
        let bytes = 0;
        for (const e of idle) bytes += e.bytes;
        const budget = (jacket ? 64 : 12) * 1024 * 1024;
        while (bytes > budget || idle.size > (jacket ? 12 : 64)) {
            const oldest = idle.values().next().value;
            bytes -= oldest.bytes;
            evictPrint(oldest);
        }
    }
    function claimPrint(url) {
        let key = url;
        try { key = new URL(url, document.baseURI).href; } catch (_) {}
        let entry = prints.get(key);
        if (entry) {
            printStats.hits++;
            clearTimeout(entry.expire); abandoned.delete(entry);
            idleTiles.delete(entry);
            idleJackets.delete(entry);
            entry.refs++;
            return entry;
        }
        printStats.misses++;
        entry = { key, refs:1, controller:new AbortController() };
        prints.set(key, entry);
        entry.ready = fetchBitmap(url, 1600, entry.controller.signal).then(bitmap => {
            if (disposed || prints.get(key) !== entry) {
                bitmap.close();
                throw new Error('Expired print');
            }
            entry.bitmap = bitmap;
            entry.bytes = bitmap.width * bitmap.height * 4;
            if (!entry.refs) {
                clearTimeout(entry.expire); abandoned.delete(entry);
                entry.refs++;
                releasePrint(entry);
            }
            return bitmap;
        }).catch(error => {
            if (prints.get(key) === entry) prints.delete(key);
            clearTimeout(entry.expire); abandoned.delete(entry);
            throw error;
        });
        return entry;
    }
    function jacketTexture(entry, url, quality) {
        if (entry.texture) {
            printStats.reuse++;
            return entry.texture;
        }
        const bitmap = entry.bitmap, texture = new THREE.Texture(bitmap);
        texture.colorSpace=THREE.SRGBColorSpace;texture.flipY=false;texture.generateMipmaps=true;
        texture.minFilter=THREE.LinearMipmapLinearFilter;texture.anisotropy=maxAniso;texture.needsUpdate=true;
        texture.userData={url,uv:fitRect(bitmap),quality};
        entry.texture = texture;
        owners.set(texture,entry);
        entry.bytes = Math.ceil(entry.bytes * (1 + 4/3)); // CPU pixels + GPU including mips
        return texture;
    }
    function releaseTexture(texture) { releasePrint(owners.get(texture)); }
    function destroyPrints() { for (const entry of prints.values()) evictPrint(entry); }
    // Third-party artwork can be displayed by an image element even when its
    // server doesn't grant canvas read access. Only upload local art to WebGL.
    function displayOnly(url) {
        try {
            const src = new URL(url, document.baseURI);
            return src.protocol !== 'data:' && src.origin !== location.origin;
        } catch (_) { return true; }
    }
    function fetchBitmap(url, maxHeight, signal) {
        if (displayOnly(url)) return Promise.reject(new Error('Display-only artwork'));
        return fetch(url,{credentials:'same-origin',signal}).then((response) => {
            if (!response.ok) throw new Error('image ' + response.status);
            return response.blob();
        }).then((blob) => {
            signal.throwIfAborted();
            return createImageBitmap(blob);
        }).then((bitmap) => {
            if (signal.aborted) { bitmap.close(); signal.throwIfAborted(); }
            if (!maxHeight || bitmap.height <= maxHeight) return bitmap;
            const width = Math.round(bitmap.width * maxHeight / bitmap.height);
            return createImageBitmap(bitmap, { resizeWidth: width, resizeHeight: maxHeight, resizeQuality: 'high' }).then((small) => { bitmap.close(); return small; },err=>{bitmap.close();throw err;});
        });
    }
    function pumpLoads() {
        while (!disposed && loading < 6 && loadQueue.length) {
            const id = loadQueue.shift();
            const tile = tiles.get(id);
            if (!tile || tile.state !== 'queued') continue;
            tile.state = 'loading';
            loading += 1;
            const entry = tile.entry = claimPrint(tile.url);
            entry.ready.then((bitmap) => {
                if (disposed||tiles.get(id) !== tile) return;
                tile.bitmap = bitmap;
                uploadQueue.push(tile);
                invalidate();
            }).catch(() => { if (tiles.get(id) === tile) { tile.entry=null;tile.state='failed'; } }).then(() => { loading -= 1; pumpLoads(); });
        }
    }
    function requestTile(item) {
        let tile = tiles.get(item.id);
        if (tile && tile.url === item.cover) { tile.stamp = stamp; return; }
        if (tile) {
            releasePrint(tile.entry);
            tiles.delete(item.id);
            freeSlots.push(tile.slot);
        }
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
        tile = { id:item.id, slot, state: 'queued', stamp, url: item.cover, bitmap: null };
        tiles.set(item.id, tile);
    }
    /* A few tiles a frame; one mip chain rebuild for the whole batch. */
    let coversDirty = false;
    function uploadTiles(limit) {
        let done = 0;
        // Discard obsolete completions before choosing the final upload.
        // Exactly one mip rebuild, even if the queue ends in a stale ID.
        let count = 0;
        for (let i=0; i<uploadQueue.length && count<limit; i++) {
            if (tiles.get(uploadQueue[i].id) === uploadQueue[i]) count++;
        }
        while (done < limit && uploadQueue.length) {
            const tile = uploadQueue.shift();
            if (tiles.get(tile.id) !== tile || !tile.bitmap) continue;
            const bitmap = tile.bitmap, g = tileCanvas.g;
            const [u,v,du,dv]=fitRect(bitmap);
            const tw=(TILE.w-2*TILE.pad)/du, th=(TILE.h-2*TILE.pad)/dv;
            g.fillStyle='#0b1320';g.fillRect(0,0,TILE.w,TILE.h);
            g.drawImage(bitmap,TILE.pad-u*tw,TILE.pad-v*th,tw,th);
            releasePrint(tile.entry);
            tile.entry = tile.bitmap = null;
            tile.state = 'ready';
            done += 1;
            atlasTex.generateMipmaps = done === count;
            tileAt.set((tile.slot % TILE.cols) * TILE.w, Math.floor(tile.slot / TILE.cols) * TILE.h);
            uploadCanvas(tileSource, atlasTex, null, tileAt);
        }
        atlasTex.generateMipmaps = true;
        if (done) coversDirty = true;
        return done;
    }
    const tileRect = (item) => { const tile = tiles.get(item.id); return tile && tile.url === item.cover && tile.state === 'ready' ? slotRect(tile.slot) : BLANK; };

    lap('textures');
    await nextFrame();

    /* ---------------------------------------------------------------- materials */
    const shader = (vertexShader, fragmentShader, uniforms, defines) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: Object.assign({}, lighting, uniforms), alphaToCoverage:fragmentShader===PLATE_FRAG, defines: defines || {} });
    const hover = new THREE.Vector3(0, 0, 0);
    const rackShellMat = shader(SHELL_VERT, SHELL_FRAG, { tInlay: { value: atlasTex }, uShell: { value: new THREE.Color(0.56, 0.67, 0.74) }, uBehind: { value: new THREE.Color(NIGHT.bg).multiplyScalar(2.2) }, uHover: { value: hover } });
    const rackPrintMat = shader(PRINT_VERT, PRINT_FRAG, { tA: { value: atlasTex } }, { RACK: 1 });
    const rackBadgeMat = shader(`${GLSL_COMMON}\n${PLATE_VERT}`, PLATE_FRAG, { tMap: { value: badgeSheet.texture } }, { RACK: 1 });
    const dividerMat = shader(`${GLSL_COMMON}\n${PLATE_VERT}`, PLATE_FRAG, { tMap: { value: labelSheet.texture } }, { RACK: 1, MOUNT: 1 });
    const glass = (transmission, roughness, thickness, color) => new THREE.MeshPhysicalMaterial({
        color, metalness: 0, ior: 1.46, transmission, roughness, thickness,
        attenuationColor: '#d3e4fd', attenuationDistance: 4.5, clearcoat: 0.16, clearcoatRoughness: 0.2, envMapIntensity: 1,
    });
    const MAT = {
        shell: glass(0.75, 0.36, 0.057, '#eef5ff'), rim: glass(0.30, 0.25, 0.06, '#fcfeff'),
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
    const rackMeshes = [instanced(G.rackBody, rackShellMat, printUv, CELLS), instanced(G.print.clone(), rackPrintMat, printUv, CELLS), instanced(G.badge.clone(), rackBadgeMat, badgeUv, CELLS)];
    const progress=new THREE.InstancedBufferAttribute(new Float32Array(CELLS),1);
    rackMeshes[1].geometry.setAttribute('aProgress',progress);
    const watched=item=>item?.total>0?M.clamp(item.watched/item.total,0,1):0;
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
            uMix: { value: 0 }, uGain: { value: 1 }, uSeat: { value: 0 }, uProgress: { value: 0 },
        });
        add(G.print, print);
        const badge = shader(`${GLSL_COMMON}\n${PLATE_VERT}`, PLATE_FRAG, { tMap: { value: badgeSheet.texture }, uRect: { value: new THREE.Vector4(0, 0, 0, 0) }, uGain: { value: 1 } });
        add(G.badge, badge);
        const lampMat = MAT.lamp.clone();
        const lamp = add(G.lamp, lampMat);
        lamp.position.copy(LAMP);
        const ring = add(G.lampRing, MAT.metal);
        ring.position.copy(LAMP); ring.position.z += C.d / 2 + 0.006;
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ade7cd', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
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
    let labelsOn=true;
    let fanLane = -1, fanDays = [], fanCount = 0, fanMoving = false;
    const fanP = M.spring(0), fanAnchorX = M.spring(0), fanAnchorZ = M.spring(0);
    function buildFanCase() {
        const fc = buildActor();
        fc.active = true;
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9 * 80 / 254), shader(`${GLSL_COMMON}\n${PLATE_VERT}`, PLATE_FRAG, { tMap: { value: labelSheet.texture }, uRect: { value: new THREE.Vector4(0, 0, 0, 0) }, uGain: { value: 1 } }));
        plate.position.set(-C.w / 2 + 0.95, C.h + 0.42, 0.03);
        const stem = new THREE.Mesh(new THREE.BoxGeometry(.072,.45,.074), MAT.metal);
        stem.position.set(-C.w / 2 + 0.36, C.h+.191,-.02);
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
            if(!day.ranks){
                const i=selLane===fanLane&&selRow>=day.start&&selRow<day.start+day.count?Math.floor((selRow-day.start)/per):0;
                day.order=Array.from({length:Math.ceil(day.count/per)},(_,k)=>k);
                day.order.unshift(...day.order.splice(i,1));
                day.ranks=day.order.map((_,k)=>M.spring(day.order.indexOf(k)));
            }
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
        uDistance: { value: 0 },
        tColor: { value: rt.texture }, tBlur: { value: up[0].texture }, tHalo: { value: down[2].texture }, uRes: { value: new THREE.Vector2(4, 4) }, uInk: { value: new THREE.Color(NIGHT.bg) },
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
    let rows = [], rowTargets = [], lastBrowse = -Infinity, followUntil = -Infinity;
    const open = new M.Quintic(0.96);
    const orbitX = M.spring(0), orbitY = M.spring(0);
    let cursorX=0, cursorY=0, firstRise = reduced ? 1 : 0;
    function orbit(x,y) {
        cursorX = Math.max(-1,Math.min(1,x)); cursorY = Math.max(-1,Math.min(1,y)); invalidate();
    }
    const mechanism = createTransport({THREE, M, C, camera, invalidate,
        onPhase: options.onPhase, getOwner() {
            if (!lanes.length || !open.isSettled() || firstRise<1) return null;
            if (selLane===fanLane && fanLane>=0) {
                return fanP.value===1 && !fanMoving && selRow<fanCount ? fanCases[selRow] : null;
            }
            const a=actorFor(selLane,selRow);
            return a && a.selected && a.lift.value===1 && a.turn.value===POSE.turn &&
                rows[selLane].value===rowTargets[selLane] && lane.value===laneTarget ? a : null;
        }
    });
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
            if (actor.artTex) releaseTexture(actor.artTex);
            actor.artTex = texture;
            actor.print.uniforms.tB.value = atlasTex;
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
    let occupancyDirty = false;
    function releaseActor(actor) {
        occupancyDirty = true;
        clearPrint(actor);actor.active = false; actor.selected = false; actor.group.visible = false; actor.artToken += 1; actor.art = 0;
        if (actor.artTex) { releaseTexture(actor.artTex); actor.artTex = null; }
        if (actor.nextTex) { releaseTexture(actor.nextTex); actor.nextTex = null; }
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
        setArt(actor, null, tileRect(actor.item), true);
        actor.group.visible = true;
        occupancyDirty = true;
        return actor;
    }
    function fitRect(bitmap) {
        const ar = bitmap.width / bitmap.height, target = C.coverW / C.coverH;
        if (ar > 1.2 || ar <= target) { const h = ar / target; return [0, (1 - h) / 2, 1, h]; }
        const w = target / ar;
        return [(1 - w) / 2, 0, w, 1];
    }
    /* A texture already fading in belongs to the glass until its blend finishes.
       Queue at most one decoded replacement. Never flash back to the atlas. */
    let incoming=null;
    function releaseIncoming(){
        releasePrint(incoming?.entry);
        incoming=null;
    }
    function passing(){ return !openTarget && !debug.manual && !reduced && performance.now() < followUntil - 80; }
    function anticipate(work){
        const url=work&&(options.poster?.(work)||work.cover);
        if(url&&incoming?.url===url)return;
        releaseIncoming();
        if(url){
            const entry=claimPrint(url);
            incoming={url,entry};
            entry.ready.catch(()=>{}); // holdPrint handles failure if selected
        }
    }
    function readJacket(url){
        if(incoming?.url!==url)return claimPrint(url);
        const entry=incoming.entry;incoming=null;
        return entry;
    }
    function cancelJacket(actor){
        releasePrint(actor.pendingPrint);
        actor.pendingPrint=null;
        actor.loadingPrint=false;
    }
    function clearPrint(actor){
        if(actor.deferredPrint){releaseTexture(actor.deferredPrint);actor.deferredPrint=null;}
        cancelJacket(actor);actor.requestedPrint='';
    }
    function nextPrint(actor,texture){
        const concealed=!actor.artTex&&actor.lift.value<.48&&actor.lane!==fanLane;
        setArt(actor,texture,texture.userData.uv,reduced||concealed);
        actor.blendTime=actor.lift.value>.91 ? .82 : .34;
        actor.art=texture.userData.quality;
    }
    function holdPrint(actor,url,level){
        if(!url||actor.requestedPrint===url)return;
        actor.requestedPrint=url;
        const token=++actor.artToken;
        if(actor.deferredPrint){releaseTexture(actor.deferredPrint);actor.deferredPrint=null;}
        const item=actor.item;
        actor.art=actor.art||1;
        cancelJacket(actor);
        actor.loadingPrint=true;
        const entry=actor.pendingPrint=readJacket(url);
        entry.ready.then(()=>{
            if(disposed||actor.artToken!==token||!actor.active||actor.item!==item)return;
            const texture=jacketTexture(entry,url,level);
            actor.pendingPrint=null; // reference transfers to a live slot
            if(actor.nextTex)actor.deferredPrint=texture;else nextPrint(actor,texture);
            actor.loadingPrint=false;
            invalidate();
        }).catch(()=>{
            if(disposed||actor.artToken!==token||!actor.active||actor.item!==item)return;
            cancelJacket(actor);
            if(url!==item.cover){
                options.onImageFailure?.(item,url);
                if(!actor.artTex&&!actor.nextTex)holdPrint(actor,item.cover,2);
            }
        });
    }
    function upgradeArt(actor) {
        const x=actor.item,high=options.poster?.(x);
        actor.art=actor.art||1;
        holdPrint(actor,high||x.cover,high&&high!==x.cover?3:2);
    }
    function refreshPrint(id,url){
        const a=selLane===fanLane?fanCases[selRow]:actorFor(selLane,selRow);
        if(!a?.item||String(a.item.id)!==String(id)||!url)return;
        holdPrint(a,url,url===a.item.cover?2:3);
    }

    // Keep display-only artwork in the browser image layer. The final
    // depth pass lets it show through distant scenery, never through a case.
    const distanceArt=options.still?document.createElement('div'):null;
    if(distanceArt){
        distanceArt.className='rh-distance';
        distanceArt.setAttribute('aria-hidden','true');
        canvas.before(distanceArt);
    }
    let photoId='',wantedStill='',stillSeq=0;
    function syncInsert(){
        if(!distanceArt)return;
        const item=lanes[selLane]?.items[selRow];
        const url=item&&options.still(item)||'',id=String(item?.id||'');
        if(wantedStill===url&&photoId===id)return;
        const sameOwner=photoId===id;
        photoId=id;wantedStill=url;
        const order=++stillSeq;
        if(!sameOwner||!url)distanceArt.replaceChildren();
        invalidate();
        if(!url)return;
        const pic=new Image();
        pic.alt='';pic.className='rh-still-image';pic.referrerPolicy='no-referrer';
        pic.src=url;
        pic.decode().then(()=>{
            if(order!==stillSeq||disposed)return;
            distanceArt.replaceChildren(pic);
            invalidate();
        }).catch(()=>{
            if(order===stillSeq&&!disposed)options.onImageFailure?.(item,url);
        });
    }
    function insertTrace(){
        const pic=distanceArt?.firstElementChild;
        return {visible:!!pic&&finalMat.uniforms.uDistance.value>0,
            attached:!!pic&&photoId===String(lanes[selLane]?.items[selRow]?.id),
            position:finalMat.uniforms.uDistance.value,url:pic?.src||'',quad:[]};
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
                printUv.array.set(tileRect(item), cell * 4);
                progress.array[cell]=watched(item);
                const rect = badgeRect(badgeData.get(item.id));
                if (rect) badgeUv.array.set(rect, cell * 4); else badgeUv.array.fill(0, cell * 4, cell * 4 + 4);
                if (M.laneFade(li - (lane.value - laneBase),n)>0 && !wanted.has(item.id)) { wanted.add(item.id); order.push([Math.abs(li) * 30 + Math.abs(ri), item]); }
            }
        }
        printUv.needsUpdate = true; badgeUv.needsUpdate = true; progress.needsUpdate=true;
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

    // Reuse static shelves while another row scrolls. A lane owns a fixed
    // matrix span, but its packed divider span can shift after a neighbour.
    const laneRows = new Float64Array(LANES), liveLabels = new Array(DIVIDER.max);
    const dividerStart = new Int16Array(LANES), dividerEnd = new Int16Array(LANES);
    let laidLane = NaN, laidFan = NaN, maskedRack = false;
    /* Rack, actor and fan transforms for the current spring values. */
    function layout(e) {
        const n = laneCount();
        const laneBase = Math.round(lane.value), laneFrac = lane.value - laneBase;
        let changed = laneBase !== lastLaneBase;
        for (let i = 0; i < n; i++) { const base = Math.round(rows[i].value); if (base !== lastRowBases[i]) { lastRowBases[i] = base; changed = true; } }
        lastLaneBase = laneBase;
        const masked = !!debug.removed?.size;
        const rebuild = occupancyDirty || assignDirty || lane.value !== laidLane || fanP.value !== laidFan || maskedRack || masked;
        laidLane = lane.value; laidFan = fanP.value; maskedRack = masked;
        if (changed || assignDirty) writeAssignments();
        else if (coversDirty) {
            // Same assignments: no sorting, rescheduling, badges or geometry.
            for (let cell=0; cell<CELLS; cell++)
                printUv.array.set(tileRect(lanes[cellLane[cell]].items[cellItem[cell]]),cell*4);
            printUv.needsUpdate = true;
        }
        coversDirty = false;
        const fanOut = fanLane >= 0 && fanP.value > 0;

        /* Actors first: their cells are left empty in the rack. */
        for (const actor of actors) {
            if (!actor.active) continue;
            const rowValue = rows[actor.lane].value;
            actor.relLane = M.laneRel(actor.lane, lane.value, n);
            actor.relRow = M.rowRel(actor.row, rowValue, lanes[actor.lane].items.length);
            actor.cellLane = Math.round(actor.relLane + laneFrac);
            actor.cellRow = Math.round(actor.relRow + rowValue - Math.round(rowValue));
            if (actor.cellRow < R.rowMin || actor.cellRow > R.rowMax || actor.cellLane < R.laneMin || actor.cellLane > R.laneMax) { releaseActor(actor); }
        }

        occupancyDirty = false;
        const m = matrices.array, dm = dividers.instanceMatrix.array, fades = cellFade.array;
        let dividerCount = 0, firstDirty = LANES, lastDirty = -1, dirtyDivider = DIVIDER.max;
        shownLanes.length = 0;
        for (let li = R.laneMin; li <= R.laneMax; li++) {
            const index = M.wrap(laneBase + li, n), shelf = lanes[index], count = shelf.items.length;
            const base = Math.round(rows[index].value), rowFrac = rows[index].value - base;
            const relLane = li - laneFrac, x = relLane * R.col, strength = M.laneStrength(relLane) * R.hill;
            /* A shelf owns one slot; every other slot that would repeat it stays empty. */
            const laneFade = M.laneFade(relLane, n);
            const lifted = fanOut && index === fanLane;
            if (laneFade > 0) shownLanes.push(index);
            const slot = li - R.laneMin;
            if (!rebuild && laneRows[slot] === rows[index].value && dividerStart[slot] === dividerCount) {
                // Cached geometry still uses these atlas slots. Keep their LRU order alive.
                if (labelSheet.keys.size >= LABEL.cols * LABEL.rows - DIVIDER.max) {
                    for(let j=dividerCount;j<dividerEnd[slot];j++)labelRect(liveLabels[j]);
                }
                dividerCount = dividerEnd[slot];
                continue;
            }
            firstDirty = Math.min(firstDirty,slot); lastDirty = slot;
            laneRows[slot] = rows[index].value;
            dividerStart[slot] = dividerCount;
            for (let ri = R.rowMin; ri <= R.rowMax; ri++) {
                const cell = (li - R.laneMin) * ROWS + (ri - R.rowMin), o = cell * 16;
                const relRow = ri - rowFrac, y = R.baseY + M.settle(relRow) * strength, z = relRow * R.row;
                cellX[cell] = x; cellY[cell] = y; cellZ[cell] = z;
                // A closed weekly lane uses the entire pooled row. Only the real
                // instances lift into the ring. Fade repeated copies into the rack.
                const unique = M.rowFade(relRow, count);
                const echo = index === fanLane && !unique;
                const fade = laneFade * (index !== fanLane ? unique : echo ? 1 - M.smooth(fanP.value * 3) : 1);
                fades[cell] = fade;
                let shown = fade > 0 && (!lifted || echo) ? 1 : 0;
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
                if (fade > 0 && !lifted && !echo && group >= 0 && shelf.groups[group].start === cellItem[cell] && dividerCount < DIVIDER.max && count > 1) {
                    dirtyDivider = Math.min(dirtyDivider,dividerCount); const d = dividerCount * 16;
                    dm.fill(0, d, d + 16);
                    dm[d] = 1; dm[d + 5] = 1; dm[d + 10] = 1; dm[d + 15] = 1;
                    /* Tabs next to the pickup slot duck below the lifted case. */
                    dm[d + 12] = x - C.w / 2 + 0.1 + DIVIDER.w / 2;
                    dm[d + 13] = R.baseY + M.settle(relRow - 0.5) * strength + C.h + DIVIDER.rise - DIVIDER.duck * M.bell(relRow - 0.5, 1.4) * M.bell(relLane, 0.5) - DIVIDER.h / 2;
                    dm[d + 14] = z - R.row / 2;
                    liveLabels[dividerCount]=shelf.groups[group];
                    dividerUv.array.set(labelRect(liveLabels[dividerCount]), dividerCount * 4);
                    dividerFade.array[dividerCount] = fade;
                    dividerCount += 1;
                }
            }
            dividerEnd[slot] = dividerCount;
        }
        if (lastDirty >= 0) {
            if (!rebuild) {
                const start = firstDirty * ROWS, count = (lastDirty - firstDirty + 1) * ROWS;
                matrices.addUpdateRange(start * 16, count * 16);
                cellFade.addUpdateRange(start, count);
            }
            matrices.needsUpdate = true; cellFade.needsUpdate = true;
        }
        dividers.count = dividerCount;
        if (dirtyDivider < dividerCount) {
            dividers.instanceMatrix.needsUpdate = true;
            dividerUv.needsUpdate = true; dividerFade.needsUpdate = true;
        }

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
        actor.print.uniforms.uProgress.value = watched(actor.item);
        actor.badge.uniforms.uGain.value = badgeGain;
        const rect = badgeRect(badgeData.get(actor.item.id));
        if (rect) actor.badge.uniforms.uRect.value.set(...rect); else actor.badge.uniforms.uRect.value.set(0, 0, 0, 0);
        if (!actor.artTex && !actor.nextTex) actor.print.uniforms.uRectA.value.set(...tileRect(actor.item));
        actor.lamp.visible = actor.ring.visible = lit > 0.01 || lamp;
        actor.lampMat.emissive.set(actor.glowAmount.value > 0.02 ? '#beffe3' : '#8fa6c4');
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
            const tier=Math.max(0,day.ranks[fc.tier].value);
            fc.first=fc.col===0&&fc.tier===day.order[0];
            // The incoming row travels in front of the outgoing row at the crossing.
            const crossing=day.order[0]===fc.tier?Math.sin(Math.PI*Math.min(tier,1))*.67:0;
            const depth=FAN.radius-tier*FAN.tierBack+crossing-fc.col*.2+fc.lift.value*FAN.out;
            const lx = Math.sin(a) * depth, lz = Math.cos(a) * depth - FAN.radius;
            const fx = FAN.ox + lx * FAN.cos + lz * FAN.sin, fz = FAN.oz - lx * FAN.sin + lz * FAN.cos;
            const high=tier*FAN.tierRise;
            const retreat=mine?0:Math.max(e,mechanism.focus());
            const fy=R.baseY+high+fc.lift.value*FAN.raise
            if(retreat>0){
                // Part the two wings above the grooves. Their date flags and
                // every tier follow the same parent transform on the way back.
                const side=Math.sign(arc)||Math.sign(k-selected);
                const slide=retreat*s, reach=Math.max(12,aspect*7);
                group.position.x+=slide*side*reach;
                group.position.z-=slide*(9+high);
            }
                + Math.sin(Math.PI * s) * (2.2 + 0.1 * k);
            const relRow = M.rowRel(k, rowValue, total);
            group.position.set(M.lerp(relLane * R.col, fx, s), M.lerp(R.baseY + M.field(relRow, relLane), fy, s), M.lerp(relRow * R.row, fz, s));
            group.rotation.set(M.tilt(relRow, relLane) * (1 - s), s * (FAN.yaw * RAD + a * (1 - e)), 0);
            const rackGain = M.lerp(GAIN.far, GAIN.near, M.bell(relLane, 0.8) * M.bell(relRow, 9));
            const focus = selected >= 0 && fanCases[selected].day === fc.day;
            dress(fc, M.lerp(rackGain, mine ? GAIN.hero : focus ? 1.08 : 0.86, s), M.lerp(0.5, mine ? 1.25 : 1, s), mine ? s * (1 - e) : 0, mine && s > 0.5);
            fc.stem.visible=fc.plate.visible=labelsOn&&fc.first && s>.6 && e<.965;
            if(fc.plate.visible){
                const r=labelRect(shelf.groups[fc.day]);
                fc.plate.material.uniforms.uRect.value.set(r[0],r[1],r[2],r[3]*84/126);
            }
            fc.plate.material.uniforms.uGain.value = M.smooth((s - 0.6) / 0.4) * (1 - e) * (focus ? 1 : 0.8);
        }
        for (const ring of tableLines) { ring.visible = s > 0.01; ring.material.opacity = ring.userData.opacity * s * (1 - 0.6 * e); }
    }

    function applyCamera(e) {
        const caster=actorFor(selLane,selRow), p=caster?.group.position;
        const blocker=lighting.uBlocker.value;
        if(!caster || caster.lift.value<.01 || !caster.active){
            blocker.w=0;
        }else{
            blocker.set(p.x,p.y+C.h/2,p.z,caster.lift.value*(1-mechanism.focus()));
            lighting.uNormal.value.set(0,0,1).applyQuaternion(caster.group.quaternion);
        }
        const fanned = fanLane >= 0 ? M.smooth(fanP.value) : 0;
        M.mixView(M.viewFor('browse', aspect), M.viewFor('fan', aspect), fanned, baseView);
        M.mixView(baseView, M.viewFor('detail', aspect), e, view);
        /* A dossier opened on the turntable is read where the case stands, facing the way the table faces. */
        view.ax = baseView.ax; view.az = baseView.az; view.dy = baseView.dy; view.yaw -= FAN.yaw * fanned * e;
        view.yaw += swayYaw.value + orbitX.value * (1 - 0.55*e) + 7 * (1 - M.smooth(firstRise));
        view.el += swayEl.value + orbitY.value * (1 - 0.55*e) + 3 * (1 - M.smooth(firstRise));
        if(options.pocket){
            view.sx=.5;view.sy=.45;view.span=Math.max(8.85,6.3/aspect);
            view.right0=2;view.right1=3;view.rightS=0;view.top1=.17;view.topS=.44;
            view.bottom0=.015;view.bottom1=.23;view.bottomS=.84;view.spots=0;
        }
        if(!options.pocket&&aspect>1.13){
            const reading=width<=1200 ? .623 : .652;
            view.right0=M.lerp(.424,.37,e);
            view.right1=M.lerp(reading,.502,e);
            view.rightS=M.lerp(.923,.935,e);
            view.bottom0=.063;view.bottom1=.283;view.bottomS=.928;
            view.spots=M.lerp(.78,.54,e);
            // Keep the active case and its title on separate sides at small widths.
            const compact=M.smooth((1.55-aspect)/.47);
            view.sx-=compact*(1.-e)*(.033+.042*fanned);
            view.span*=1.+compact*.043*(1.-e);
            view.sx-=.026*(1.-e)*fanned;
        }
        if(!options.pocket&&aspect<=1.13)view.spots=M.lerp(.98,.89,e);
        mechanism.frame(view,aspect);
        finalMat.uniforms.uDistance.value=distanceArt?.firstElementChild?e*(1-mechanism.playingFocus()):0;
        /* The shelves stay under the fan as its setting, a little dimmer. */
        lighting.uRackGain.value = (1 - 0.15 * fanned) * (1 - mechanism.focus() * .65);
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
        u.uSpotA.value.set(.095,.119,aspect<=1.13 ? .34 : .299,aspect<=1.13 ? .218 : .264);
        u.uSpots.value = view.spots;
    }

    // One exchange stays in dossier coordinates. Close at the back of the
    // stroke, hand off the hinge there, then spring forward and unfold.
    let swap=null;
    function cancelExchange(){swap=null;}
    function exchange(commit){
        if(!openTarget||!mechanism.canExchange()||reduced)return false;
        if(swap?.commit){swap.commit=commit;return true;}
        swap={start:performance.now(),commit,lid:swap?.lid??1,from:swap?.lid??1,
            z:swap?.z??0,origin:swap?.z??0,y:swap?.y??0,base:swap?.y??0};
        invalidate();
        return true;
    }
    function advanceExchange(){
        if(!swap)return false;
        const p=M.clamp((performance.now()-swap.start)/600,0,1);
        const close=M.smooth(p/.24),jump=M.smooth((p-.24)/.43);
        swap.lid=swap.from*(1-close)+M.smooth((p-.44)/.56);
        swap.z=M.lerp(swap.origin,-1.55,close)+2.03*jump-.48*M.smooth((p-.67)/.33);
        swap.y=swap.base*(1-close)+.32*Math.sin(Math.PI*jump);
        const change=p>=.24&&swap.commit;
        if(change){swap.commit=null;change();}
        if(p>=1)swap=null;
        return !!change;
    }

    /* Advance every spring by dt. Returns true while anything is still moving. */
    function update(dt) {
        const n = laneCount();
        if (!n) return false;
        let moving = false;
        const snap = reduced || advanceExchange();
        const step = (s, target, rate, eps, veps) => {
            if (snap) { s.value = target; s.velocity = 0; return; }
            if (s.value === target && s.velocity === 0) return;
            M.damp(s, target, rate, dt);
            if (M.settled(s, target, eps, veps)) { s.value = target; s.velocity = 0; } else moving = true;
        };
        step(lane, laneTarget, RATE.lane, 0.0006, 0.004);
        const browseRate=openTarget||open.value>.01 ? RATE.row : performance.now()<followUntil ? 34 : 17;
        for (let i = 0; i < n; i++) step(rows[i], rowTargets[i], i===selLane?browseRate:RATE.row, 0.0006, 0.004);
        if (snap) open.snap(openTarget); else { open.update(openTarget, dt); if (!open.isSettled()) moving = true; }
        const e = open.value;
        step(swayYaw, M.clamp(lane.velocity / 2.5, -1, 1) * 1.03 * (1 - e), RATE.sway, 0.002, 0.01);
        step(swayEl, M.clamp(rows[selLane].velocity / 3, -1, 1) * 0.34 * (1 - e), RATE.sway, 0.002, 0.01);

        step(orbitX, snap ? 0 : 3.7*cursorX, 7.8, .004, .01);
        step(orbitY, snap ? 0 : -2.45*cursorY, 7.8, .004, .01);
        if (firstRise < 1) { firstRise = snap ? 1 : Math.min(1, firstRise+dt/1.02); moving=true; }
        const nearLane = Math.abs(lane.value - laneTarget) < 0.6, nearRow = Math.abs(rows[selLane].value - rowTargets[selLane]) < 0.75;
        const arriving = nearLane && nearRow;
        const fanned = fanLane >= 0 && selLane === fanLane;
        if (fanLane >= 0) {
            const before = moving;
            moving = false;
            const selected = fanned ? Math.min(selRow, fanCount - 1) : -1;
            for (let d = 0; d < fanDays.length; d++) step(fanDays[d].open, selected >= 0 && fanCases[selected].day === d ? 1 : 0, RATE.fanSlide, 0.002, 0.01);
            fanCursors();
            for(const day of fanDays){
                const inDay=selected>=day.start&&selected<day.start+day.count;
                const target=inDay?Math.floor((selected-day.start)/day.per):0;
                if(day.order[0]!==target){
                    day.order.unshift(...day.order.splice(day.order.indexOf(target),1));
                }
                for(let rank=0;rank<day.order.length;rank++)
                    step(day.ranks[day.order[rank]],rank,10.6,.0007,.005);
            }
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
            if(firstHolder===actor&&actor.selected){
                // Clear the adjacent edge before turning. All timing starts with the first
                // PRESENTED frame, after compilation, environment baking and texture transfer.
                actor.lift.value=M.smooth((firstRise-.105)/.55);
                actor.lift.velocity=0;
                actor.turn.value=POSE.preTurn*M.smooth((firstRise-.3)/.29)
                    +(POSE.turn-POSE.preTurn)*M.smooth((firstRise-.595)/.365);
                actor.turn.velocity=0;
                if(firstRise>=1)firstHolder=null;
            }else step(actor.lift, liftGoal, RATE.lift, 0.0008, 0.006);
            const turnGoal = M.turnTarget(actor.selected, actor.lift.value * POSE.lift);
            if(actor!==firstHolder)step(actor.turn, turnGoal, turnGoal === 0 ? RATE.turnBack : RATE.turn, 0.02, 0.1);
            step(actor.glowAmount, actor.selected && lampHover && e < 0.05 ? 1 : 0, 18, 0.01, 0.05);
            if (!actor.selected && actor.lift.value === 0 && actor.turn.value === 0) { releaseActor(actor); continue; }
            if (actor.selected) {
                actor.heldFor += dt;
                if (actor.art === 0 && !passing()) upgradeArt(actor);
                if (actor.art === 0) moving = true;
            } else actor.heldFor = 0;
            if (advanceArt(actor, dt, snap)) moving = true;
        }
        if (mechanism.update(dt,snap,!!options.still&&!!openTarget) || swap) moving=true;
        lastMoving=moving;
        if(moving)restSent=false;
        else if(!restSent&&firstRise>=1&&options.onRest){restSent=true;queueMicrotask(options.onRest);}
        return moving;
    }

    /* Cross-fade of a case's print to its next texture. Returns true while it is still fading. */
    function advanceArt(actor, dt, snap) {
        if (!(actor.fade > 0)) return false;
        actor.fade = Math.min(1, actor.fade + dt / (snap ? 0.001 : (actor.blendTime || .34)));
        actor.print.uniforms.uMix.value = M.smooth(actor.fade);
        if (actor.fade < 1) return true;
        if (actor.artTex) releaseTexture(actor.artTex);
        actor.artTex = actor.nextTex; actor.nextTex = null;
        actor.print.uniforms.tA.value = actor.print.uniforms.tB.value;
        actor.print.uniforms.uRectA.value.copy(actor.print.uniforms.uRectB.value);
        actor.print.uniforms.uMix.value = 0;
        actor.fade = 0;
        if(actor.deferredPrint){
            const next=actor.deferredPrint;actor.deferredPrint=null;
            nextPrint(actor,next);
            return true;
        }
        return false;
    }

    function draw() {
        if (!laneCount() || !width) return;
        const e = open.value;
        layout(e);
        flushPlates(labelSheet);
        flushPlates(badgeSheet);
        mechanism.place(swap);
        applyCamera(e);
        if(swap){
            // Displace the physical case after framing so the lens does not follow it.
            const actor=selLane===fanLane?fanCases[selRow]:actorFor(selLane,selRow);
            if(actor){actor.group.translateZ(swap.z);actor.group.position.y+=swap.y;}
        }
        const hidden=[]; if(debug.removed?.size){
            [...actors,...fanCases].forEach((a,i)=>{if(debug.removed.has('a'+i)&&a.group.visible){hidden.push(a.group);a.group.visible=false}});
            for(const k of debug.removed)if(k[0]==='r')cellFade.array[Number(k.slice(1))]=0;
            cellFade.needsUpdate=true;
        }
        renderer.info.reset();
        renderer.setRenderTarget(rt);
        try{renderer.render(scene, camera)}finally{for(const group of hidden)group.visible=true}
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
        mechanism.afterDraw();
        if(options.onView&&!mechanism.active())options.onView();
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
        if (!mechanism.active() && holder && e === 0 && openTarget === 0) {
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
        if (presented && !raf && !disposed && !debug.manual) { if (!wasActive) lastTime = performance.now(); raf = requestAnimationFrame(tick); }
    }
    /* Sustained slow frames lower the render resolution; a single hitch does not. */
    let recovery = 0, slowRun = 0, sampleCount = 0, sampleSum = 0;
    function governorSample(elapsed) {
        if(document.hidden)return;
        sampleSum += elapsed; sampleCount += 1;
        if (sampleCount < 40) return;
        const average = sampleSum / sampleCount;
        sampleSum = 0; sampleCount = 0;
        slowRun = average > 24 ? slowRun + 1 : 0;
        // Restore native detail only after sustained headroom, never during a cut.
        recovery = governor < 1 && average < 13 && !openTarget && !debug.manual ? recovery+1 : 0;
        if(recovery>=6){governor=Math.min(1,governor/0.8);recovery=0;resize();}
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
        // ResizeObserver's first notification often repeats the startup size.
        if (canvas.width===w && canvas.height===h && rt.width===w && rt.height===h &&
            finalMat.uniforms.uRes.value.x===w && finalMat.uniforms.uRes.value.y===h) {
            invalidate();
            return;
        }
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
    function rayResult(pool,lane,row,actor,selected,x,z,insert=false){
        const result=pool||{};
        result.lane=lane;result.row=row;result.actor=actor;result.selected=selected;
        result.x=x;result.z=z;result.insert=insert;
        return result;
    }
    function pick(clientX, clientY, viewport, pool) {
        if (!laneCount() || open.value > 0.02) return null;
        const rect = viewport || canvas.getBoundingClientRect();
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
            if (t >= 0 && t < best) { best = t; hit=rayResult(pool,actor.lane,actor.row,true,actor.selected,0,0); }
        }
        if (fanLane >= 0 && fanP.value > 0.5) {
            for (let k = 0; k < fanCount; k++) {
                inverse.copy(fanCases[k].group.matrixWorld).invert();
                local.copy(origin).applyMatrix4(inverse);
                localDir.copy(ray).transformDirection(inverse);
                const t = slab(local.x, local.y, local.z, localDir.x, localDir.y, localDir.z, -C.w / 2, C.w / 2, 0, C.h, -C.d / 2, C.d / 2);
                if (t >= 0 && t < best && origin.y+t*ray.y>R.floorY) { best = t; hit=rayResult(pool,fanLane,k,true,selLane===fanLane&&k===selRow,0,0); }
            }
        }
        const laneFrac = lane.value - Math.round(lane.value);
        for (let cell = 0; cell < CELLS; cell++) {
            if (!cellShown[cell] || cellFade.array[cell] < 0.3) continue;
            const relLane = Math.floor(cell / ROWS) + R.laneMin - laneFrac;
            if (Math.abs(cellZ[cell] / R.row) > -R.rowMin - 2.2 || relLane < R.laneMin + 0.4 || relLane > R.laneMax - 0.4) continue;
            const t = slab(origin.x, origin.y, origin.z, ray.x, ray.y, ray.z, cellX[cell] - C.w / 2, cellX[cell] + C.w / 2, cellY[cell], cellY[cell] + C.h, cellZ[cell] - C.d / 2, cellZ[cell] + C.d / 2);
            if (t >= 0 && t < best) { best = t; hit=rayResult(pool,cellLane[cell],cellItem[cell],false,false,cellX[cell]/R.col,cellZ[cell]/R.row); }
        }
        return hit;
    }
    function hoverAt(clientX, clientY, resolved) {
        const hit = clientX == null ? null : resolved===undefined ? pick(clientX,clientY):resolved;
        const on = hit && !hit.actor ? 1 : 0;
        if (on !== hover.z || (on && (hover.x !== hit.x || hover.y !== hit.z))) {
            hover.set(on ? hit.x : 0, on ? hit.z : 0, on);
            invalidate();
        }
        return Boolean(hit && !hit.selected);
    }

    /* ---------------------------------------------------------------- public */
    function setLanes(next, laneIndex, rowIndices) {
        releaseIncoming();
        mechanism.leaveDossier();
        const previous=lanes.length&&selLane!==fanLane?actorFor(selLane,selRow):null;
        const target=next[laneIndex].items[rowIndices[laneIndex]];
        const keep=previous&&previous.item.id===target.id&&lanes[selLane].key===next[laneIndex].key?previous:null;
        for (const actor of actors) if (actor.active&&actor!==keep) releaseActor(actor);
        lanes = next;
        selLane = laneIndex; selRow = rowIndices[laneIndex];
        lane.value = laneTarget = laneIndex; lane.velocity = 0;
        rows = rowIndices.map((index) => M.spring(index));
        rowTargets = rowIndices.slice();
        lastLaneBase = NaN; lastRowBases = [];
        badgeData.clear();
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
                clearPrint(fc);fc.item = shelf.items[k]; fc.day = shelf.groupOf[k]; fc.first = fanDays[fc.day].start === k;
                fc.lift.value = selLane === fanLane && k === selRow ? 1 : 0; fc.lift.velocity = 0;
                fc.glowAmount.value = 0; fc.glowAmount.velocity = 0; fc.art = 0; fc.artToken += 1;
                if (fc.nextTex) { releaseTexture(fc.nextTex); fc.nextTex = null; }
                setArt(fc, null, tileRect(fc.item), true);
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
        for(let k=fanCount;k<fanCases.length;k++){
            const fc=fanCases[k];
            clearPrint(fc);fc.artToken++;
            if(fc.nextTex){releaseTexture(fc.nextTex);fc.nextTex=null;}
            setArt(fc,null,BLANK,true);
            fc.item=null;
        }
        if(keep){
            if(keep.item!==target&&keep.pendingPrint){cancelJacket(keep);keep.artToken++;keep.requestedPrint='';keep.art=0;}
            keep.lane=selLane;keep.row=selRow;keep.item=target;
        }
        else if (selLane !== fanLane) { const actor = acquireActor(selLane, selRow, reduced || firstRise>=1);
            firstHolder=firstRise<1?actor:null; if (actor) actor.selected = true; }
        syncInsert();invalidate();
    }
    function select(laneIndex, rowIndex) {
        if (laneIndex !== selLane || rowIndex !== selRow) mechanism.leaveDossier();
        firstHolder=null;restSent=false;
        const n = laneCount();
        if (!n) return;
        /* The rail travels by what is on stage: a shelf two slots ahead comes two slots nearer. */
        laneTarget += Math.round(M.laneRel(laneIndex, laneTarget, n));
        if (!openTarget && laneIndex===selLane && rowIndex!==selRow) {
            const now=performance.now();
            if(now-lastBrowse<185) followUntil=now+200;
            lastBrowse=now;
            const motion=rows[laneIndex];
            if(motion.velocity*M.rowRel(rowIndex,rowTargets[laneIndex],lanes[laneIndex].items.length)<0)motion.velocity=0;
        }
        rowTargets[laneIndex] += Math.round(M.rowRel(rowIndex, rowTargets[laneIndex], lanes[laneIndex].items.length));
        selLane = laneIndex; selRow = rowIndex;
        if(!passing()&&selLane!==fanLane&&!actorFor(selLane,selRow))anticipate(lanes[selLane].items[selRow]);
        else releaseIncoming();
        syncInsert();invalidate();
    }
    function setView(isOpen) { if(!isOpen)cancelExchange(); openTarget = isOpen ? 1 : 0; invalidate(); }
    function setBadge(id, badge) {
        if (badge) badgeData.set(id, badge); else badgeData.delete(id);
        assignDirty = true;
        invalidate();
    }
    function setLamp(on) { lampHover = Boolean(on); invalidate(); }
    function describe() {
        const actor=lanes.length?(selLane===fanLane?fanCases[selRow]:actorFor(selLane,selRow)):null;
        const quad = M.heroQuad(frame, actor ? actor.turn.value * (1 - open.value) : 0, width, height);
        return {
            insert:insertTrace(),jacket:{progress:actor?.print.uniforms.uProgress.value,url:actor?.artTex?.userData.url,loading:actor?.loadingPrint,mix:actor?.print.uniforms.uMix.value},
            matrix:camera.matrixWorld.elements.slice(), eye:camera.position.toArray(), firstRise,
            showing:cellShown.reduce((a,b)=>a+b,0), geometry:G.rackBody.attributes.position.count,
            current:lanes[selLane]?.items[selRow]?.id, mechanism:mechanism.describe(),
            lane: lane.value, laneTarget, row: lanes.length ? rows[selLane].value : 0, rowTarget: lanes.length ? rowTargets[selLane] : 0,
            open: open.value, lift: actor ? actor.lift.value : 0, turn: actor ? actor.turn.value * (1 - open.value) : 0,
            exchange:swap?{lid:swap.lid,z:swap.z}:null,
            weeklySlots:fanLane<0?0:cellShown.reduce((sum,v,i)=>sum+(cellLane[i]===fanLane?v:0),0),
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
    debug.printCache = () => ({
        ...printStats, entries:prints.size, idleJackets:idleJackets.size, idleTiles:idleTiles.size,
        idleBytes:[...idleJackets,...idleTiles].reduce((sum,e)=>sum+e.bytes,0),
        live:[...prints.values()].filter(e=>e.refs>0).length,
        pending:[...prints.values()].filter(e=>!e.bitmap).length,
    });
    debug.materials=()=>({
        sharedPrint:rackMeshes[0].geometry.getAttribute('aUv')===printUv&&rackShellMat.uniforms.tInlay.value===atlasTex,
        labels:dividers.count,mountVertices:G.divider.attributes.position.count,
        stem:G.divider.attributes.aPart.array.includes(3),depth:rt.depthTexture?.isDepthTexture,
        ready:[...tiles.values()].filter(t=>t.state==='ready').length,
        scale,preloaded,downloads:loading,queued:uploadQueue.length});

    const sleeveCorner=new THREE.Vector3();
    function sleeveBox(dest){
        const actor=selLane===fanLane && fanLane>=0 ? fanCases[selRow] : actorFor(selLane,selRow);
        if(!actor?.group?.visible)return null;
        const frame=actor.group.matrixWorld;
        // The actual glass slab used by pick(), in current CSS pixels.
        let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
        for(let k=0;k<8;k++){
            sleeveCorner.set(((k&1) ? .5 : -.5)*C.w,k&2?C.h:0,((k&4) ? .5 : -.5)*C.d).applyMatrix4(frame).project(camera);
            const x=(1+sleeveCorner.x)*width/2,y=(1-sleeveCorner.y)*height/2;
            left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
        const box=dest||{};
        box.left=left;box.top=top;box.right=right;box.bottom=bottom;
        return box;
    }
    debug.labelsVisible=on=>{
        if(labelsOn===on)return;
        labelsOn=dividers.visible=on;
        invalidate();
    };
    debug.liftSources=()=>{
        const r=canvas.getBoundingClientRect(),rows=[],seen=new Set();
        function take(item,m,key){
            if(!item?.cover||seen.has(item.id))return;
            const v=new THREE.Vector3(0,C.h/2,0).applyMatrix4(m);
            const mv=new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse,m);
            const e=new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().extractRotation(mv),'YXZ');
            const s=r.height*.5*camera.projectionMatrix.elements[5]*new THREE.Vector3().setFromMatrixScale(m).x/-v.clone().applyMatrix4(camera.matrixWorldInverse).z;
            v.project(camera);
            const x=r.left+(1+v.x)*r.width/2,y=r.top+(1-v.y)*r.height/2;
            if(s<=0||x<-C.w*s*.45||x>innerWidth+C.w*s*.45||y<-C.h*s*.45||y>innerHeight+C.h*s*.45)return;
            seen.add(item.id);
            rows.push({key,id:item.id,title:item.title,cover:item.cover,x,y,w:C.w*s,h:C.h*s,d:C.d*s,rx:-e.x,ry:e.y,rz:-e.z,hero:item.id===lanes[selLane]?.items[selRow]?.id});
        }
        [...actors,...fanCases].forEach((a,i)=>{if(a.group.visible)take(a.item,a.group.matrixWorld,'a'+i)});
        for(let k=0;k<CELLS;k++)if(cellShown[k]&&cellFade.array[k]>.38)take(lanes[cellLane[k]]?.items[cellItem[k]],new THREE.Matrix4().fromArray(matrices.array,k*16),'r'+k);
        const extra=[];
        for(const l of lanes)for(const item of l.items)if(item.cover&&!seen.has(item.id)){extra.push({id:item.id,title:item.title,cover:item.cover});seen.add(item.id)}
        return {rows,extra};
    };
    debug.liftMask=keys=>{debug.removed=new Set(keys);draw()};
    debug.stageWork=()=>{
        // Recompute actual selection and camera pose behind the opaque wall.
        const was=reduced;
        debug.removed=new Set();
        try{
            reduced=true;
            update(1/60);update(1/60);
            draw();
        }finally{reduced=was}
        return debug.liftSources().rows.find(p=>p.hero);
    };
    debug.sleeveBox=sleeveBox;
    debug.trace = (x,y)=>{
        const hit=pick(x,y);
        if(!hit)return null;
        const item=lanes[hit.lane]?.items[hit.row];
        return {...hit,id:item?.id,title:item?.title};
    };
    debug.project = () => {
        // The actual instanced mesh buffer—not a second model of the layout.
        const racks=[], frame=new THREE.Matrix4(), point=new THREE.Vector3();
        for(let k=0;k<CELLS;k++){
            if(!cellShown[k]||cellFade.array[k]<.5)continue;
            frame.fromArray(matrices.array,k*16);
            point.set(-C.w/2+.12,C.h-.1,0).applyMatrix4(frame);
            const depth=point.distanceTo(camera.position);
            point.project(camera);
            if(Math.abs(point.x)>1||Math.abs(point.y)>1)continue;
            racks.push({k,x:(1+point.x)*width/2,y:(1-point.y)*height/2,depth});
        }
        return racks;
    };
    debug.frames = () => ({ intervals: Array.from(stats.frames.subarray(0, Math.min(stats.count, stats.frames.length))), slow: stats.slow, rendered: stats.rendered });
    debug.resetFrames = () => { stats.count = 0; stats.slow = 0; };
    debug.renderer = () => { const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown'; };

    const onMotion = () => { reduced = reducedQuery.matches; invalidate(); };
    reducedQuery.addEventListener('change', onMotion);
    const onLost = (event) => { event.preventDefault(); disposed = true; destroyPrints(); if (options.onLost) options.onLost(); };
    canvas.addEventListener('webglcontextlost', onLost);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    /* First frame: programs compiled off the main thread where the driver allows, the nearest covers already in the atlas. */
    setLanes(options.lanes, options.lane, options.rows);
    if(selLane!==fanLane) anticipate(lanes[selLane].items[selRow]);
    resize();
    layout(0);
    applyCamera(0);
    flushPlates(labelSheet);
    flushPlates(badgeSheet);
    lap('layout');
    let preloaded=0,preflight=0,priming=true;
    function prime(){
        if(disposed||!priming)return;
        preloaded+=uploadTiles(10);
        preflight=requestAnimationFrame(prime);
    }
    preflight=requestAnimationFrame(prime);
    try {
    /* One program at a time, with a frame in between whenever building one took noticeable time. */
    await nextFrame();
    renderer.setRenderTarget(rt);
    const programs=[];
    let slice = performance.now();
    for (const object of actors[0].group.children.concat(rackMeshes, [dividers, floor])) {
        const began = performance.now();
        const ready = renderer.compileAsync(object, camera, scene);
        const spent = performance.now() - began;
        programs.push(ready);
        if (spent > 6 || performance.now()-slice > 6) {
            await nextFrame();
            slice = performance.now();
        }
    }
    await Promise.all(programs);
    lap('compile-scene');
    /* The post programs too: intermediate passes against a float target, the last one against the screen. */
    const warm = new THREE.Scene();
    for (const material of [prefilterMat, downMat, upMat]) warm.add(new THREE.Mesh(G.quad, material));
    renderer.setRenderTarget(down[0]);
    const postReady=renderer.compileAsync(warm, postCam);
    warm.clear();
    warm.add(new THREE.Mesh(G.quad, finalMat));
    renderer.setRenderTarget(null);
    await Promise.all([postReady,renderer.compileAsync(warm, postCam)]);
    lap('compile-post');
    for (const target of [...down,...up]) renderer.initRenderTarget(target);
    lap('post-storage');
    }finally{
        priming=false;
        cancelAnimationFrame(preflight);
    }
    await nextFrame();
    const deadline = performance.now() + 700;
    const first = lanes[selLane].items[selRow];
    while (!disposed && performance.now() < deadline) {
        uploadTiles(8);
        const tile = tiles.get(first.id);
        if (!first.cover || (tile && (tile.state === 'ready' || tile.state === 'failed')) && uploadQueue.length === 0 && [...tiles.values()].filter((t) => t.state === 'ready').length >= Math.min(24, wanted.size)) break;
        await nextFrame();
    }
    lap('tiles');
    // Warm the selected GPU texture before frame one. The normal actor path
    // still owns selection, fallback and blending after latest() is sampled.
    if (!disposed && incoming?.entry.bitmap) {
        const firstPrint = incoming.entry;
        const level = incoming.url===first.cover?2:3;
        renderer.initTexture(jacketTexture(firstPrint,incoming.url,level));
        lap('opening-jacket');
        await nextFrame();
    }
    if(!disposed&&options.latest){
        const now=options.latest();
        if(now.lanes!==lanes||now.lane!==selLane||now.rows.some((n,i)=>n!==rowTargets[i])||now.detail){
            if(now.detail){firstRise=1;openTarget=1;open.snap(1);}
            setLanes(now.lanes,now.lane,now.rows);
            if(now.detail)applyCamera(1);
        }
    }
    if(disposed)throw new Error('Context lost during warmup');
    draw();
    lap('first-frame');
    // Do not block the next input callback while the driver finishes the first GL submission.
    const fence=context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE,0);
    if(fence){
        context.flush();
        const limit=performance.now()+320;
        while(!disposed&&performance.now()<limit&&context.clientWaitSync(fence,0,0)===context.TIMEOUT_EXPIRED)await nextFrame();
        context.deleteSync(fence);
        lap('first-present');
    }
    presented=true;
    invalidate();
    debug.init = () => laps.map((entry, i) => [entry[0], i ? entry[1] - laps[i - 1][1] : entry[1]]);

    return {
        exchange, cancelExchange, setLanes, select, setView, setBadge, setLamp, pick, hover: hoverAt, resize, invalidate, debug,
        orbit, sleeveBox, transport:mechanism, atRest:()=>firstRise>=1&&!lastMoving,
        refreshPrint,refreshStill:syncInsert,
        dispose() {
            disposed = true;
            if (raf) cancelAnimationFrame(raf);
            observer.disconnect();
            reducedQuery.removeEventListener('change', onMotion);
            canvas.removeEventListener('webglcontextlost', onLost);
            destroyPrints();
            tiles.clear();loadQueue.length=0;uploadQueue.length=0;
            mechanism.destroy();++stillSeq;distanceArt?.remove();releaseIncoming();
            for(const a of [...actors,...fanCases])clearPrint(a);
            const resources=new Set();
            scene.traverse(o=>{
                if(o.geometry)resources.add(o.geometry);
                if(o.material)resources.add(o.material);
            });
            for(const t of [rt,...down,...up,atlasTex,badgeSheet.texture,labelSheet.texture,glowTex,scene.environment,
                prefilterMat,downMat,upMat,finalMat]) if(t)resources.add(t);

            for(const r of resources)r.dispose?.();
            renderer.dispose();
        },
    };
}






