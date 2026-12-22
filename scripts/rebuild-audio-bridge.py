"""Reproduce the Web1 4.0 entry from @libmedia/avplayer 1.3.1. LGPL-3.0-or-later."""
from pathlib import Path
from hashlib import sha256

lib = Path(__file__).resolve().parents[1] / "payload/js/vendor/libmedia-1.3.1/dist/umd"
original = (lib / "avplayer.js").read_bytes()
assert sha256(original).hexdigest() == "4efacaa1e4720310cbc301124898ee82d9ff9dbbff5c7ba82b1393db346f2be2"
header = b'/*! Web1 audio bridge, a local modification of libmedia AVPlayer 1.3.1 by Gaoxing Zhao.\n * LGPL-3.0-or-later. Upstream commit 152f629d3021fd8013efa464fcb7b55f9fbe7753.\n * Modified 2026-12-12: AudioData to AVFrame adapter in module 59243 only.\n * Original entry, license files and notices are distributed alongside this alternative.\n */\n'
replacement = b"59243:(__module, exports, lib)=>{\n/* Web1 candidate modification \xc2\xb7 2026-12-12 \xc2\xb7 LGPL-3.0-or-later\n   The AVPlayer frame pool supplies an AVFrame address, not an object with nested JS fields.\n   Use 1.3.1's own pool, typed field accessors and channel allocator, as in module 86523. */\nlib.d(exports,{t:()=>fromAudioData});\nconst get=lib(56238).f, put=lib(6927).M, frames=lib(86523), samples=lib(445);\nconst clock=lib(29688), memory=lib(80209);\nconst formats={'u8':0,'s16':1,'s32':2,'f32':3,'u8-planar':5,'s16-planar':6,'s32-planar':7,'f32-planar':8};\nfunction fromAudioData(input, target){\n    const format=formats[input.format];\n    if(format===undefined)throw new Error('Unsupported AudioData format');\n    const frame=target || frames.FP();\n    if(!frame)throw new Error('AVFrame allocation failed');\n    put[15](frame+152,input.sampleRate);\n    put[15](frame+76,input.numberOfFrames);\n    put[15](frame+292,input.numberOfChannels);\n    put[15](frame+80,format);\n    put[17](frame+104,input.timestamp<0?clock.Dh:BigInt(Math.floor(input.timestamp)));\n    put[17](frame+312,BigInt(Math.floor(input.duration)));\n    put[15](frame+120,1);\n    put[15](frame+124,clock.SF);\n    if(frames.rh(frame)<0)throw new Error('AVFrame audio allocation failed');\n    const planes=samples.K0(format)?input.numberOfChannels:1;\n    const first=get[20](frame+64),capacity=get[15](frame+32);\n    for(let planeIndex=0;planeIndex<planes;planeIndex++){\n        const plane=get[20](first+planeIndex*4);\n        if(!plane||input.allocationSize({planeIndex})>capacity)throw new Error('Invalid AVFrame plane');\n        input.copyTo(memory.s3(plane,capacity),{planeIndex});\n    }\n    return frame;\n}}"
result = header + original[:original.index(b"59243:")] + replacement + original[original.index(b",59474:"):]
assert sha256(result).hexdigest() == "ff4a3264c341841e06dc5dc83e1efda5242b1817683115402178d4dee096306f"
out = lib / "avplayer-web1-ff4a3264c34184.js"
if out.exists():
    assert out.read_bytes() == result
else:
    out.write_bytes(result)
print("Verified", sha256(result).hexdigest())
