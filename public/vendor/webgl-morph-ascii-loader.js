/* AGwargon scope wrapper */
(function(){
/**
 * WebGLMorphAsciiLoader — Complete Standalone Fullscreen 3D Cutscene
 * Sculpted Graphite Direct-WebGL raymarched 3D sculpture constructed
 * directly out of living 7-bit ASCII & machined contour effects that
 * smoothly morphs across Octahedron -> Torus -> Chamfer Cube -> Core,
 * while the entire anodized viewport background acts as the loading bar.
 * Strictly enforces >= 2000ms duration. Zero external libraries/assets.
 *
 * Usage (Auto-run boot splash):
 *   const loader = new WebGLMorphAsciiLoader({
 *     accent: "silver", // "silver" | "sage" | "crimson"
 *     duration: 3200,
 *     minDuration: 2000,
 *     onComplete: () => console.log("App ready")
 *   });
 *
 * Usage (Async manual progress, still enforces >= 2000ms):
 *   const loader = new WebGLMorphAsciiLoader({ autoRun: false });
 *   loader.setProgress(0.45, "LOADING WORKSPACE");
 *   loader.finish();
 */

const ASCII_ATLAS_GLYPHS = [" ",".",":","-","~","_","=","+","|","/","\\","<",">","[","]","#","*","x","o","0","1","^","\"",";","!","?","%","$","@","&","A","X"];

const VERTEX_SHADER_SOURCE = "attribute vec2 a_position;\nvoid main() {\n    gl_Position = vec4(a_position, 0.0, 1.0);\n}";

const FRAGMENT_SHADER_SOURCE = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n\nuniform sampler2D u_atlas;     // Procedural 32-glyph ASCII atlas (1024x64)\nuniform vec2  u_vp;            // Physical canvas size (px)\nuniform float u_dpr;           // Device pixel ratio\nuniform float u_time;          // Continuous animation clock (seconds)\nuniform float u_boot;          // 0..1 intro awaken curve\nuniform float u_progress;      // 0..1 fullscreen loading bar progress\nuniform float u_morphPhase;    // Continuous 0..3+ morph phase across 4 shapes\nuniform float u_doneT;         // 0..1 completion sage wave\nuniform float u_fade;          // 0..1 premultiplied overlay opacity\nuniform vec2  u_mouse;         // -1..1 damped pointer parallax\nuniform vec3  u_accent;        // Primary accent tint (silver / sage / crimson)\nuniform vec3  u_accentLt;      // Specular accent highlight\nuniform vec3  u_shapeGeo;      // x: centerX, y: centerY, z: shapeRadius (CSS px)\nuniform float u_reduced;       // 1.0 calm strobe-free mode for reduced motion\n\nconst float PI  = 3.14159265359;\nconst float TAU = 6.28318530718;\n\n// Sculpted Graphite anodized hardware palette\nconst vec3 COL_VOID     = vec3(0.036, 0.041, 0.052);\nconst vec3 COL_WELL_LO  = vec3(0.046, 0.052, 0.066);\nconst vec3 COL_WELL_HI  = vec3(0.072, 0.081, 0.100);\nconst vec3 COL_PLATE_LO = vec3(0.098, 0.109, 0.132);\nconst vec3 COL_PLATE_HI = vec3(0.148, 0.163, 0.192);\nconst vec3 COL_CORE_DK  = vec3(0.052, 0.058, 0.074);\nconst vec3 COL_STEEL    = vec3(0.470, 0.502, 0.557);\nconst vec3 COL_SILVER   = vec3(0.770, 0.800, 0.850);\nconst vec3 COL_SPEC     = vec3(0.950, 0.962, 0.985);\nconst vec3 COL_SAGE     = vec3(0.320, 0.700, 0.490);\nconst vec3 COL_SAGE_LT  = vec3(0.730, 0.920, 0.810);\n\nmat2 rot2(float a) {\n    float c = cos(a);\n    float s = sin(a);\n    return mat2(c, -s, s, c);\n}\n\n// Premultiplied Porter-Duff source-over composite\nvoid over(inout vec4 dst, vec3 col, float alpha) {\n    float a = clamp(alpha, 0.0, 1.0);\n    dst.rgb = clamp(col, 0.0, 1.0) * a + dst.rgb * (1.0 - a);\n    dst.a   = a + dst.a * (1.0 - a);\n}\n\n// Safe bounded deterministic hash\nfloat hash21(vec2 p) {\n    vec3 p3 = fract(vec3(p.xyx) * 0.1031);\n    p3 += dot(p3, p3.yzx + 33.33);\n    return fract((p3.x + p3.y) * p3.z);\n}\n\n// 2D rounded box SDF (CSS px)\nfloat sdRoundBox2D(vec2 p, vec2 b, float r) {\n    vec2 q = abs(p) - b + vec2(r);\n    return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;\n}\n\n// -----------------------------------------------------------------\n// EXACT 3D ARCHITECTURAL PRIMITIVE SDFs (GLSL ES 1.00 SAFE)\n// -----------------------------------------------------------------\nfloat sdOctahedron(vec3 p, float s) {\n    vec3 q = abs(p);\n    float m = q.x + q.y + q.z - s;\n    vec3 r;\n    if (3.0 * q.x < m) r = q.xyz;\n    else if (3.0 * q.y < m) r = q.yzx;\n    else if (3.0 * q.z < m) r = q.zxy;\n    else return m * 0.57735027;\n    float k = clamp(0.5 * (r.z - r.y + s), 0.0, s);\n    return length(vec3(r.x, r.y - s + k, r.z - k));\n}\n\nfloat sdTorusZ(vec3 p, vec2 t) {\n    vec2 q = vec2(length(p.xy) - t.x, p.z);\n    return length(q) - t.y;\n}\n\nfloat sdRoundBox3D(vec3 p, vec3 b, float r) {\n    vec3 q = abs(p) - b;\n    return length(max(q, vec3(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0) - r;\n}\n\nfloat sdHarmonicCore(vec3 p, float settle) {\n    float amp = 0.052 * (1.0 - settle * 0.72);\n    float fl = amp * (sin(p.x * 5.0) * sin(p.y * 5.0) + sin(p.z * 5.0) * cos(p.x * 4.2));\n    return length(p) - 0.80 + fl;\n}\n\nfloat evalPrimitive(vec3 p, float idx, float settle) {\n    if (idx < 0.5) return sdOctahedron(p, 1.06) - 0.075;\n    if (idx < 1.5) return sdTorusZ(p, vec2(0.67, 0.255));\n    if (idx < 2.5) return sdRoundBox3D(p, vec3(0.52), 0.125);\n    return sdHarmonicCore(p, settle);\n}\n\n// Smooth morphing 3D SDF with gentle sculptural twist during transition\nfloat mapShape(vec3 pWorld, mat3 mW2O, float mPhase, float settle, float scale) {\n    vec3 p = (mW2O * pWorld) / max(scale, 0.05);\n    float cyc = mod(max(mPhase, 0.0), 4.0);\n    float iA = floor(cyc);\n    float iB = mod(iA + 1.0, 4.0);\n    float fr = fract(cyc);\n    // Hold briefly at each clean architectural form, then ease smoothly\n    float s1 = smoothstep(0.16, 0.84, fr);\n    float blend = s1 * s1 * (3.0 - 2.0 * s1);\n    float morphEnv = sin(blend * PI);\n\n    // Gentle torsional twist while the 3D geometry re-compiles\n    vec3 q = p;\n    if (morphEnv > 0.005) {\n        q.xz = rot2(morphEnv * 0.34 * q.y) * q.xz;\n    }\n\n    float dA = evalPrimitive(q, iA, settle);\n    float dB = evalPrimitive(q, iB, settle);\n    return mix(dA, dB, blend) * scale;\n}\n\n// 4-tap tetrahedron analytical gradient normal\nvec3 calcNormal(vec3 p, mat3 mW2O, float mPhase, float settle, float scale) {\n    const float h = 0.0028;\n    const vec2 k = vec2(1.0, -1.0);\n    return normalize(\n        k.xyy * mapShape(p + k.xyy * h, mW2O, mPhase, settle, scale) +\n        k.yyx * mapShape(p + k.yyx * h, mW2O, mPhase, settle, scale) +\n        k.yxy * mapShape(p + k.yxy * h, mW2O, mPhase, settle, scale) +\n        k.xxx * mapShape(p + k.xxx * h, mW2O, mPhase, settle, scale) +\n        vec3(1e-6)\n    );\n}\n\n// Guarded glyph atlas sampler (1024x64 -> 32 cells of 32x64 px)\nfloat sampleGlyph(float idx, vec2 uv) {\n    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;\n    float ci = clamp(floor(idx + 0.5), 0.0, 31.0);\n    float u = (ci + clamp(uv.x, 0.02, 0.98)) / 32.0;\n    float v = clamp(uv.y, 0.02, 0.98);\n    return texture2D(u_atlas, vec2(u, v)).a;\n}\n\n// Architectural 7-bit ASCII luminance ramp (switches to structural ticks mid-morph)\nfloat asciiSurfaceIdx(float lum, float morphEnv, float cellHash) {\n    if (morphEnv > 0.45 && lum > 0.34 && lum < 0.72 && cellHash > 0.62) {\n        if (cellHash > 0.88) return 13.0; // [\n        if (cellHash > 0.76) return 9.0;  // /\n        return 7.0;                       // +\n    }\n    if (lum >= 0.90) return 16.0; // *\n    if (lum >= 0.80) return 15.0; // #\n    if (lum >= 0.70) return 18.0; // o\n    if (lum >= 0.60) return 17.0; // x\n    if (lum >= 0.50) return 6.0;  // =\n    if (lum >= 0.40) return 7.0;  // +\n    if (lum >= 0.30) return 3.0;  // -\n    if (lum >= 0.21) return 2.0;  // :\n    if (lum >= 0.12) return 1.0;  // .\n    return 0.0;\n}\n\nvoid main() {\n    vec2 vpSafe = max(u_vp, vec2(1.0));\n    float dpr = max(u_dpr, 0.5);\n    vec2 vpCss = vpSafe / dpr;\n    // CSS pixel coordinates (Y downward for exact DOM HUD lock)\n    vec2 p = vec2(gl_FragCoord.x, vpSafe.y - gl_FragCoord.y) / dpr;\n\n    float t = u_time;\n    float boot = clamp(u_boot, 0.0, 1.0);\n    float prog = clamp(u_progress, 0.0, 1.0);\n    float doneT = clamp(u_doneT, 0.0, 1.0);\n    float fade = clamp(u_fade, 0.0, 1.0);\n    float reduced = u_reduced;\n    float mPhase = u_morphPhase;\n\n    // Compute morph pulse envelope (0 on steady shape, 1 mid-morph)\n    float mFr = fract(max(mPhase, 0.0));\n    float mS = smoothstep(0.16, 0.84, mFr);\n    float morphEnv = sin(mS * mS * (3.0 - 2.0 * mS) * PI) * (1.0 - smoothstep(0.1, 0.8, doneT));\n\n    // Smooth accent transition toward muted sage on completion\n    float sageMix = smoothstep(0.05, 0.65, doneT);\n    vec3 activeCol = mix(u_accent, COL_SAGE, sageMix);\n    vec3 activeLt  = mix(u_accentLt, COL_SAGE_LT, sageMix);\n\n    float shapeRadPx = max(u_shapeGeo.z, 1.0);\n    vec2 sp = vec2((p.x - u_shapeGeo.x) / shapeRadPx, -(p.y - u_shapeGeo.y) / shapeRadPx);\n    float rScreen = length(sp);\n    float breathe = (reduced > 0.5) ? 1.0 : (0.95 + 0.05 * sin(t * 2.0));\n    float emitPower = boot * (0.76 + 0.24 * prog + 0.16 * morphEnv + 0.20 * sin(doneT * PI)) * breathe;\n\n    // =================================================================\n    // 1. FULLSCREEN ANODIZED LOADING BAR BACKDROP\n    //    (Entire viewport advances left->right as a machined gauge plate)\n    // =================================================================\n    vec2 uvN = p / max(vpCss, vec2(1.0));\n    float barEdgeX = prog * vpCss.x;\n    float dxEdge = p.x - barEdgeX; // < 0 filled plate, > 0 recessed cavity\n    float fillMask = 1.0 - smoothstep(-0.75, 0.75, dxEdge);\n\n    // Recessed unfilled chamber (right side of advancing edge)\n    vec2 wellKey = (uvN - vec2(0.55, 0.25)) * vec2(1.1, 1.3);\n    vec3 wellCol = mix(COL_WELL_LO, COL_WELL_HI, exp(-dot(wellKey, wellKey) * 1.9) * 0.65);\n    // Subtle recessed architectural scanlines inside unfilled cavity\n    float cavityGrain = (sin(p.y * 0.7854) * 0.5 + 0.5) * 0.012;\n    wellCol -= cavityGrain;\n\n    // Raised anodized filled plate (left side of advancing edge)\n    vec2 plateKey = (uvN - vec2(0.28, 0.22)) * vec2(1.15, 1.35);\n    vec3 plateCol = mix(COL_PLATE_LO, COL_PLATE_HI, exp(-dot(plateKey, plateKey) * 2.1) * 0.85);\n    // Gentle horizontal progression sheen toward the active leading edge\n    float leadApproach = exp(-max(-dxEdge, 0.0) / max(vpCss.x * 0.22, 90.0));\n    plateCol += mix(activeCol, activeLt, 0.35) * leadApproach * 0.075 * boot;\n\n    vec3 bgCol = mix(wellCol, plateCol, fillMask);\n\n    // Soft directional shadow cast by the raised filled plate into the unfilled cavity\n    if (dxEdge > 0.0 && prog > 0.002 && prog < 0.999) {\n        float edgeShadow = exp(-dxEdge / 26.0) * 0.44 * boot;\n        bgCol *= (1.0 - edgeShadow);\n    }\n\n    // Subtle ambient optical wash emitted by the 3D morphing sculpture onto the bar\n    float shapeWash = exp(-rScreen * rScreen * 0.32) * (0.11 + 0.04 * fillMask) * emitPower;\n    bgCol += mix(activeCol, activeLt, 0.30) * shapeWash;\n\n    // Calm horizontal sage completion wave sweeping cleanly across the anodized plate\n    if (doneT > 0.005 && doneT < 0.995) {\n        float waveX = mix(-0.15, 1.15, doneT) * vpCss.x;\n        float wd = (p.x - waveX) / max(vpCss.x * 0.18, 80.0);\n        bgCol += COL_SAGE_LT * exp(-(wd * wd)) * sin(doneT * PI) * 0.14;\n    }\n\n    // Gentle corner vignette + fine anodized micro-grain (prevents 8-bit banding)\n    vec2 vigD = (uvN - vec2(0.5)) * vec2(1.22, 1.22);\n    bgCol *= 1.0 - clamp(dot(vigD, vigD) * 0.30, 0.0, 0.34);\n    bgCol += (hash21(gl_FragCoord.xy + fract(t) * 17.0) - 0.5) * 0.009;\n\n    vec4 outCol = vec4(clamp(bgCol, 0.0, 1.0), 1.0);\n\n    // Precision architectural gauge ticks along top & bottom rails (50 minor / 10 major)\n    float topDist = p.y;\n    float botDist = vpCss.y - p.y;\n    float railDist = min(topDist, botDist);\n    if (railDist < 16.0) {\n        float tickStep = max(vpCss.x / 50.0, 12.0);\n        float tickIdx = floor(p.x / tickStep + 0.5);\n        float tx = abs(p.x - tickIdx * tickStep);\n        float isMajor = (mod(tickIdx, 5.0) < 0.5) ? 1.0 : 0.0;\n        float tHeight = mix(5.0, 11.0, isMajor);\n        float tickMask = (1.0 - smoothstep(0.35, 1.05, tx)) * (1.0 - smoothstep(tHeight - 0.6, tHeight + 0.6, railDist));\n        vec3 tickCol = mix(COL_STEEL, activeLt, fillMask * 0.65);\n        float tickAlpha = mix(0.11, 0.34, fillMask) * mix(0.65, 1.0, isMajor) * boot;\n        over(outCol, tickCol, tickMask * tickAlpha);\n    }\n\n    // Whisper-quiet recessed horizon datum hairline across the middle of the gauge\n    float horizonMask = 1.0 - smoothstep(0.3, 1.1, abs(p.y - u_shapeGeo.y));\n    over(outCol, mix(COL_STEEL, activeLt, fillMask * 0.4), horizonMask * mix(0.045, 0.085, fillMask) * boot);\n\n    // Advancing vertical bezel + quiet 2-column ASCII construction seam along barEdgeX\n    float edgeActive = smoothstep(0.002, 0.02, prog) * (1.0 - smoothstep(0.988, 1.0, prog)) * boot;\n    if (edgeActive > 0.002 && abs(dxEdge) < 58.0) {\n        // Subtle trailing ASCII telemetry wake right behind the moving edge\n        if (dxEdge < -2.0 && dxEdge > -54.0 && reduced < 0.5) {\n            float seamCell = 14.0;\n            vec2 sId = floor(vec2(p.x, p.y) / seamCell);\n            vec2 sUv = fract(vec2(p.x, p.y) / seamCell);\n            float sh = hash21(sId + vec2(floor(t * 5.0) * 0.13, 2.7));\n            float prox = 1.0 - smoothstep(4.0, 52.0, -dxEdge);\n            if (sh > 0.56) {\n                float sgIdx = (sh > 0.86) ? 7.0 : ((sh > 0.72) ? 2.0 : 1.0);\n                vec2 gUv = vec2(sUv.x, 0.25 + sUv.y * 0.5);\n                float gM = sampleGlyph(sgIdx, gUv);\n                over(outCol, mix(COL_STEEL, activeLt, prox * 0.65), gM * prox * 0.24 * edgeActive);\n            }\n        }\n\n        // Soft vertical optical glow + razor-sharp 1px machined edge catch-light\n        float edgeAura = exp(-abs(dxEdge) * 0.055) * 0.13;\n        float edgeLine = exp(-(dxEdge * dxEdge) * 1.15);\n        over(outCol, activeCol, edgeAura * edgeActive);\n        over(outCol, mix(activeLt, COL_SPEC, 0.55), edgeLine * 0.72 * edgeActive);\n\n        // Sculpted vernier caliper index tabs riding at top & bottom rails\n        float dTabTop = sdRoundBox2D(vec2(dxEdge, p.y - 3.0), vec2(5.5, 4.5), 2.5);\n        float dTabBot = sdRoundBox2D(vec2(dxEdge, (vpCss.y - p.y) - 3.0), vec2(5.5, 4.5), 2.5);\n        float tabMask = 1.0 - smoothstep(-0.6, 0.6, min(dTabTop, dTabBot));\n        over(outCol, mix(COL_SILVER, activeLt, 0.55), tabMask * 0.82 * edgeActive);\n    }\n\n    // Grounded ambient contact shadow beneath the suspended 3D sculpture\n    vec2 shDelta = vec2((p.x - u_shapeGeo.x) / (shapeRadPx * 0.92), (p.y - (u_shapeGeo.y + shapeRadPx * 1.24)) / (shapeRadPx * 0.12));\n    float shDist2 = dot(shDelta, shDelta);\n    if (shDist2 < 2.8) {\n        over(outCol, COL_VOID, exp(-shDist2 * 2.1) * 0.52 * boot);\n    }\n\n    // Soft emissive halo behind the 3D sculpture\n    if (rScreen < 2.05) {\n        float halo = exp(-rScreen * rScreen * 1.55) * 0.14 * emitPower;\n        over(outCol, mix(activeCol, activeLt, 0.45), halo);\n    }\n\n    // =================================================================\n    // 2. TRUE 3D RAYMARCHED MORPHING SCULPTURE MADE OF LIVING ASCII\n    //    (Pixel-exact 3D bevel/contours + cell-locked zero-tear ASCII)\n    // =================================================================\n    if (rScreen < 1.38 && boot > 0.004) {\n        float omB = clamp(1.0 - boot, 0.0, 1.0);\n        float shapeScale = mix(0.84, 1.00, 1.0 - omB * omB * omB) + sin(doneT * PI) * 0.025;\n        float settle = smoothstep(0.05, 0.85, doneT);\n\n        // Continuous graceful 3D orbital tumble + damped pointer parallax\n        float yaw   = (reduced > 0.5) ? 0.52 : (t * 0.48 + u_mouse.x * 0.85);\n        float pitch = (reduced > 0.5) ? 0.34 : (0.34 + sin(t * 0.52) * 0.18 - u_mouse.y * 0.58);\n        float roll  = (reduced > 0.5) ? 0.12 : (sin(t * 0.31) * 0.14);\n        float cy = cos(yaw), sy = sin(yaw);\n        float cx = cos(pitch), sx = sin(pitch);\n        float cz = cos(roll), sz = sin(roll);\n        // Orthogonal Ry(yaw) * Rx(pitch) * Rz(roll) world-to-object transpose\n        mat3 mRY = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);\n        mat3 mRX = mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);\n        mat3 mRZ = mat3(cz, sz, 0.0, -sz, cz, 0.0, 0.0, 0.0, 1.0);\n        mat3 mO2W = mRY * mRX * mRZ;\n        mat3 mW2O = mat3(\n            mO2W[0][0], mO2W[1][0], mO2W[2][0],\n            mO2W[0][1], mO2W[1][1], mO2W[2][1],\n            mO2W[0][2], mO2W[1][2], mO2W[2][2]\n        );\n\n        float camDist = 3.45;\n        float tanHalf = 0.345;\n        vec3 ro = vec3(0.0, 0.0, camDist);\n        vec3 rd = normalize(vec3(sp * tanHalf, -1.0));\n\n        // Exact pixel raymarch for razor-sharp 3D silhouette & machined edges\n        float tRay = 1.65;\n        float minD = 9.0;\n        float hitPx = 0.0;\n        for (int i = 0; i < 36; i++) {\n            vec3 rp = ro + rd * tRay;\n            float d = mapShape(rp, mW2O, mPhase, settle, shapeScale);\n            minD = min(minD, d);\n            if (d < 0.0022) {\n                hitPx = 1.0;\n                break;\n            }\n            tRay += d * 0.78;\n            if (tRay > 5.35) break;\n        }\n\n        // Soft anti-aliased edge feather around exact 3D silhouette\n        float pxWorld = (tanHalf * camDist) / shapeRadPx;\n        float silMask = (hitPx > 0.5) ? 1.0 : (1.0 - smoothstep(0.0, pxWorld * 1.45, minD));\n        silMask *= boot;\n\n        if (silMask > 0.002) {\n            vec3 hitW = ro + rd * tRay;\n            vec3 nW = calcNormal(hitW, mW2O, mPhase, settle, shapeScale);\n            vec3 posObj = (mW2O * hitW) / max(shapeScale, 0.05);\n            vec3 viewDir = normalize(-rd);\n            float NdotV = max(dot(nW, viewDir), 0.0);\n            float omv = clamp(1.0 - NdotV, 0.0, 1.0);\n            float fres = omv * omv * omv;\n\n            // Studio 3-point lighting + subtle light bounce from the advancing bar edge\n            vec3 Lkey = normalize(vec3(-0.48, 0.62, 0.62));\n            vec3 Lrim = normalize(vec3( 0.68, -0.42, -0.58));\n            float diff = max(dot(nW, Lkey), 0.0);\n            float rimL = max(dot(nW, Lrim), 0.0);\n            vec3 H = normalize(Lkey + viewDir);\n            float nh = max(dot(nW, H), 0.0);\n            float nh2 = nh * nh; float nh4 = nh2 * nh2; float spec = nh4 * nh4 * nh4;\n\n            // Deep semi-translucent smoked-graphite body so ASCII reads as the true material\n            float depthNorm = clamp((4.55 - tRay) / 1.90, 0.0, 1.0);\n            vec3 shapeCol = mix(COL_VOID, COL_CORE_DK * 1.45, diff * 0.72 + 0.16);\n            shapeCol += mix(COL_STEEL, activeCol, 0.45) * rimL * 0.16;\n\n            // Subtle glowing volumetric inner heart visible through the sculpted shell\n            float coreGlow = exp(-dot(posObj, posObj) * 1.35) * (0.20 + 0.18 * morphEnv + 0.12 * prog);\n            shapeCol += mix(activeCol, activeLt, 0.35) * coreGlow * (0.45 + 0.55 * NdotV);\n\n            // Fine machined 3D object-space topographic contour slices\n            float sliceCoord = posObj.y * 5.2 + posObj.x * 1.4 - t * 0.32;\n            float sliceDist = abs(fract(sliceCoord) - 0.5);\n            float sliceLine = (1.0 - smoothstep(0.02, 0.075, sliceDist)) * (0.12 + 0.24 * morphEnv);\n            shapeCol += mix(COL_STEEL, activeLt, 0.55) * sliceLine * (0.35 + 0.65 * diff);\n\n            // Crisp cell-locked 3D ASCII surface (zero torn or split glyphs!)\n            float cellPx = (shapeRadPx < 98.0) ? 9.5 : 11.5;\n            vec2 relP = p - u_shapeGeo.xy;\n            vec2 cellId = floor(relP / cellPx);\n            vec2 cellUv = fract(relP / cellPx);\n            vec2 cellCenterCss = (cellId + 0.5) * cellPx;\n            vec2 cellSp = vec2(cellCenterCss.x / shapeRadPx, -cellCenterCss.y / shapeRadPx);\n\n            // Raymarch strictly at cell center so every pixel in the cell shares one exact 3D sample\n            vec3 cRd = normalize(vec3(cellSp * tanHalf, -1.0));\n            float cT = 1.65;\n            float cHit = 0.0;\n            for (int j = 0; j < 26; j++) {\n                vec3 crp = ro + cRd * cT;\n                float cd = mapShape(crp, mW2O, mPhase, settle, shapeScale);\n                if (cd < 0.0045) {\n                    cHit = 1.0;\n                    break;\n                }\n                cT += cd * 0.82;\n                if (cT > 5.35) break;\n            }\n\n            if (cHit > 0.5) {\n                vec3 cPosW = ro + cRd * cT;\n                vec3 cN = calcNormal(cPosW, mW2O, mPhase, settle, shapeScale);\n                vec3 cObj = (mW2O * cPosW) / max(shapeScale, 0.05);\n                vec3 cV = normalize(-cRd);\n                float cNdotV = max(dot(cN, cV), 0.0);\n                float cOmv = clamp(1.0 - cNdotV, 0.0, 1.0);\n                float cFres = cOmv * cOmv;\n                float cDiff = max(dot(cN, Lkey), 0.0);\n                float cRim  = max(dot(cN, Lrim), 0.0);\n                vec3 cH = normalize(Lkey + cV);\n                float cNh = max(dot(cN, cH), 0.0);\n                float cSpec = cNh * cNh * cNh * cNh * cNh * cNh;\n                float cDepth = clamp((4.55 - cT) / 1.85, 0.0, 1.0);\n\n                // Flowing 3D object-space harmonic band + subtle morph re-compile wave\n                float cWave = sin(cObj.x * 2.6 + cObj.y * 2.3 + cObj.z * 2.0 - t * 1.15) * 0.5 + 0.5;\n                float cBand = exp(-pow(abs(cObj.y - sin(t * 1.1) * 0.72), 2.0) * 6.5) * (0.20 + 0.35 * morphEnv);\n                float cHash = hash21(cellId + vec2(floor(t * 4.0) * (reduced > 0.5 ? 0.0 : 0.17), 5.3));\n                float cJitter = (reduced > 0.5) ? 0.0 : (cHash - 0.5) * (0.04 + 0.14 * morphEnv);\n\n                float cLum = clamp(\n                    0.10 + cDiff * 0.48 + cSpec * 0.38 + cFres * 0.26 + cRim * 0.14 +\n                    cWave * 0.16 + cBand + prog * 0.08 + cJitter,\n                    0.0, 1.0\n                );\n\n                float gIdx = asciiSurfaceIdx(cLum, morphEnv, cHash);\n                // Sample centered 1:1 square window of the 32x64 atlas cell\n                vec2 gUv = vec2(cellUv.x, 0.25 + cellUv.y * 0.50);\n                float gAlpha = sampleGlyph(gIdx, gUv);\n\n                // Depth-graded metallic luminance (front pops bright, far curves recede)\n                float hot = smoothstep(0.62, 0.94, cLum);\n                vec3 gCol = mix(COL_STEEL, activeLt, 0.28 + hot * 0.58 + morphEnv * 0.16);\n                gCol = mix(gCol, COL_SPEC, hot * 0.45 + cSpec * 0.35);\n                float depthVis = 0.42 + 0.58 * cDepth;\n\n                // Subtle micro-glow behind bright specular ASCII glyphs\n                vec2 cOff = cellUv - 0.5;\n                float gBloom = exp(-dot(cOff, cOff) * 5.2) * hot * depthVis * 0.20;\n                shapeCol += activeCol * gBloom;\n                shapeCol = mix(shapeCol, gCol, gAlpha * (0.38 + 0.62 * cLum) * depthVis);\n            }\n\n            // Specular highlight + razor-sharp machined 1px Fresnel silhouette rim\n            float edgePulse = exp(-abs(dxEdge) * 0.018) * edgeActive * 0.26;\n            shapeCol += COL_SPEC * spec * 0.24;\n            shapeCol += mix(activeCol, activeLt, 0.58) * fres * (0.64 + 0.22 * morphEnv + edgePulse);\n            float rimHair = smoothstep(0.70, 0.98, omv);\n            shapeCol += mix(COL_SILVER, COL_SPEC, 0.52) * rimHair * (0.30 + 0.18 * depthNorm);\n\n            // Smooth semi-translucent composite (allows hollow torus hole to stay 100% open)\n            float bodyAlpha = silMask * clamp(0.84 + 0.16 * fres + 0.10 * diff, 0.0, 1.0);\n            over(outCol, clamp(shapeCol, 0.0, 1.0), bodyAlpha);\n        }\n    }\n\n    // Premultiplied fade output for crisp composite over live app DOM\n    gl_FragColor = vec4(clamp(outCol.rgb, 0.0, 1.0) * fade, outCol.a * fade);\n}";

function buildAsciiAtlasCanvas() {
            const c = document.createElement('canvas');
            c.width = 1024;
            c.height = 64;
            const ctx = c.getContext('2d');
            if (!ctx) return c;
            ctx.clearRect(0, 0, c.width, c.height);
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = '600 28px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
            for (let i = 0; i < ASCII_ATLAS_GLYPHS.length; i++) {
                const ch = ASCII_ATLAS_GLYPHS[i];
                if (ch && ch !== ' ') {
                    ctx.fillText(ch, i * 32 + 16, 32);
                }
            }
            return c;
        }

function renderMorphAsciiLoaderCanvas2D(ctx, w, h, u) {
            ctx.save();
            ctx.clearRect(0, 0, w, h);
            const dpr = Math.max(u.dpr || 1, 0.5);
            ctx.scale(dpr, dpr);

            const vw = w / dpr;
            const vh = h / dpr;
            const fade = Math.max(0, Math.min(1, u.fade));
            if (fade <= 0.002) {
                ctx.restore();
                return;
            }

            const L = u.layout;
            const prog = Math.max(0, Math.min(1, u.progress));
            const sageMix = Math.max(0, Math.min(1, (u.doneT - 0.05) / 0.6));

            let accentHex = '#c8d0dd';
            let accentSoft = 'rgba(200,208,221,0.28)';
            if (u.accent === 'sage' || sageMix > 0.45) {
                accentHex = '#62bd8a';
                accentSoft = 'rgba(98,189,138,0.28)';
            } else if (u.accent === 'crimson') {
                accentHex = '#cf5b68';
                accentSoft = 'rgba(207,91,104,0.28)';
            }

            // 1. Fullscreen anodized loading bar backdrop
            const barEdgeX = prog * vw;
            ctx.globalAlpha = fade;
            ctx.fillStyle = '#0c0e12';
            ctx.fillRect(0, 0, vw, vh);

            // Filled raised plate (left of barEdgeX)
            const plateG = ctx.createLinearGradient(0, 0, Math.max(1, barEdgeX), vh);
            plateG.addColorStop(0, '#222630');
            plateG.addColorStop(1, '#161920');
            ctx.fillStyle = plateG;
            ctx.fillRect(0, 0, barEdgeX, vh);

            // Soft shadow cast rightwards + crisp vertical edge bezel
            if (prog > 0.004 && prog < 0.996) {
                const shG = ctx.createLinearGradient(barEdgeX, 0, barEdgeX + 26, 0);
                shG.addColorStop(0, 'rgba(0,0,0,0.45)');
                shG.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = shG;
                ctx.fillRect(barEdgeX, 0, 26, vh);

                ctx.fillStyle = accentHex;
                ctx.globalAlpha = fade * 0.72;
                ctx.fillRect(barEdgeX - 0.75, 0, 1.5, vh);
            }

            // Top & bottom architectural gauge ticks
            const tickStep = Math.max(vw / 50, 12);
            for (let i = 0; i <= 50; i++) {
                const tx = i * tickStep;
                const major = (i % 5 === 0);
                const th = major ? 11 : 5;
                const filled = tx <= barEdgeX;
                ctx.fillStyle = filled ? accentHex : '#6d7584';
                ctx.globalAlpha = fade * (filled ? 0.34 : 0.12) * (major ? 1.0 : 0.65);
                ctx.fillRect(tx - 0.5, 0, 1, th);
                ctx.fillRect(tx - 0.5, vh - th, 1, th);
            }

            // 2. Morphing 3D ASCII Point-Cloud Sculpture (Octahedron -> Torus -> Cube -> Core)
            const cx = L.shapeX;
            const cy = L.shapeY;
            const rad = L.shapeR * (0.85 + 0.15 * u.boot);
            const cyc = ((u.morphPhase % 4) + 4) % 4;
            const iA = Math.floor(cyc);
            const iB = (iA + 1) % 4;
            const fr = cyc - iA;
            const s1 = Math.max(0, Math.min(1, (fr - 0.16) / 0.68));
            const blend = s1 * s1 * (3 - 2 * s1);

            const yaw = u.time * 0.48 + (u.mouseX || 0) * 0.85;
            const pitch = 0.34 + Math.sin(u.time * 0.52) * 0.18 - (u.mouseY || 0) * 0.58;
            const cyR = Math.cos(yaw), syR = Math.sin(yaw);
            const cxR = Math.cos(pitch), sxR = Math.sin(pitch);

            const sampleShape = (idx, uVal, vVal) => {
                const phi = uVal * Math.PI * 2;
                const th = vVal * Math.PI;
                const sx = Math.sin(th) * Math.cos(phi);
                const sy = Math.cos(th);
                const sz = Math.sin(th) * Math.sin(phi);
                if (idx === 0) {
                    // Octahedron
                    const l1 = Math.abs(sx) + Math.abs(sy) + Math.abs(sz) + 1e-5;
                    return [sx / l1 * 1.05, sy / l1 * 1.05, sz / l1 * 1.05];
                }
                if (idx === 1) {
                    // Torus facing Z
                    const uT = phi;
                    const vT = vVal * Math.PI * 2;
                    const R = 0.67, r = 0.255;
                    return [(R + r * Math.cos(vT)) * Math.cos(uT), (R + r * Math.cos(vT)) * Math.sin(uT), r * Math.sin(vT)];
                }
                if (idx === 2) {
                    // Cube
                    const linf = Math.max(Math.abs(sx), Math.abs(sy), Math.abs(sz)) + 1e-5;
                    return [sx / linf * 0.64, sy / linf * 0.64, sz / linf * 0.64];
                }
                // Harmonic sphere
                return [sx * 0.80, sy * 0.80, sz * 0.80];
            };

            const pts = [];
            const N = 160;
            const GOLDEN = 0.61803398875;
            for (let i = 0; i < N; i++) {
                const uV = (i * GOLDEN) % 1;
                const vV = (i + 0.5) / N;
                const pA = sampleShape(iA, uV, vV);
                const pB = sampleShape(iB, uV, vV);
                const ox = pA[0] + (pB[0] - pA[0]) * blend;
                const oy = pA[1] + (pB[1] - pA[1]) * blend;
                const oz = pA[2] + (pB[2] - pA[2]) * blend;
                const y1 = cxR * oy - sxR * oz;
                const z1 = sxR * oy + cxR * oz;
                const wx = cyR * ox + syR * z1;
                const wy = y1;
                const wz = -syR * ox + cyR * z1;
                pts.push({ wx, wy, wz });
            }
            pts.sort((a, b) => a.wz - b.wz);

            // Soft core glow behind ASCII sculpture
            const halo = ctx.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad * 1.45);
            halo.addColorStop(0, accentSoft);
            halo.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.globalAlpha = fade * 0.55 * u.boot;
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(cx, cy, rad * 1.45, 0, Math.PI * 2);
            ctx.fill();

            const ramp = ['.', ':', '-', '+', '=', 'x', 'o', '#', '*'];
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const fontPx = Math.max(10, Math.round(rad * 0.125));
            ctx.font = '600 ' + fontPx + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

            const camD = 3.45;
            for (let i = 0; i < pts.length; i++) {
                const pt = pts[i];
                const persp = (camD - 1.0) / Math.max(0.8, camD - pt.wz);
                const px = cx + pt.wx * rad * persp;
                const py = cy - pt.wy * rad * persp;
                const depth = Math.max(0, Math.min(1, (pt.wz + 1.0) * 0.5));
                const idx = Math.min(ramp.length - 1, Math.floor(depth * ramp.length));
                ctx.fillStyle = depth > 0.72 ? '#eef2f9' : accentHex;
                ctx.globalAlpha = fade * u.boot * (0.20 + 0.78 * depth);
                ctx.fillText(ramp[idx], px, py);
            }

            ctx.restore();
        }

class WebGLMorphAsciiLoader {
            constructor(options = {}) {
                this.target = options.target || document.body;
                this.accent = this._normalizeAccent(options.accent || 'silver');
                this.minDuration = Math.max(2000, Number(options.minDuration) || 2000);
                this.duration = Math.max(this.minDuration, Number(options.duration) || 3200);
                this.autoRun = options.autoRun !== undefined ? Boolean(options.autoRun) : true;
                this.autoDismiss = options.autoDismiss !== undefined ? Boolean(options.autoDismiss) : true;
                this.holdAfterDone = options.holdAfterDone !== undefined ? Math.max(280, Number(options.holdAfterDone)) : 560;
                this.maxDpr = typeof options.maxDpr === 'number' ? options.maxDpr : 1.75;
                this.onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
                this.onComplete = typeof options.onComplete === 'function' ? options.onComplete : null;
                this.phases = Array.isArray(options.phases) && options.phases.length > 0 ? options.phases : [
                    'INITIALIZING CORE',
                    'COMPILING GEOMETRY',
                    'SYNCING WORKSPACE',
                    'READY'
                ];
                this.shapeNames = ['OCTAHEDRON', 'TORUS', 'CHAMFER CUBE', 'HARMONIC CORE'];

                this.dpr = 1;
                this.layout = { vw: 800, vh: 600, shapeX: 400, shapeY: 300, shapeR: 132 };

                // Animation state
                this.active = false;
                this.phaseState = 'idle'; // 'idle' | 'loading' | 'finishing' | 'fading'
                this.time = 0;
                this.boot = 0;
                this.progress = 0;
                this.targetProgress = 0;
                this.manualProgress = 0;
                this.morphPhase = 0;
                this.doneT = 0;
                this.fade = 0;
                this.runStartMs = 0;
                this.finishStartMs = 0;
                this.fadeStartMs = 0;
                this.customLabel = null;
                this.finishRequested = false;

                // Damped pointer parallax
                this.mouseTargetX = 0;
                this.mouseTargetY = 0;
                this.mouseX = 0;
                this.mouseY = 0;

                // Reduced motion support
                this.mqlReduced = typeof window.matchMedia === 'function'
                    ? window.matchMedia('(prefers-reduced-motion: reduce)')
                    : null;
                this.reducedMotion = Boolean(this.mqlReduced && this.mqlReduced.matches);

                // Graphics handles
                this.gl = null;
                this.program = null;
                this.buffer = null;
                this.atlasTex = null;
                this.locs = null;
                this.ctx2d = null;
                this.useWebGL = false;
                this._onContextLost = null;

                this._rafId = null;
                this._lastFrame = 0;
                this._destroyed = false;

                this._injectScopedStyles();
                this._mountDOM();
                this._initRenderer();
                this._bindEvents();
                this._resize();

                if (this.autoRun) {
                    this.replay();
                }
            }

            _normalizeAccent(a) {
                if (a === 'sage' || a === 'crimson') return a;
                return 'silver';
            }

            _accentPalette(a) {
                if (a === 'sage') {
                    return {
                        base: [0.320, 0.700, 0.490],
                        light: [0.730, 0.920, 0.810],
                        css: '#62bd8a'
                    };
                }
                if (a === 'crimson') {
                    return {
                        base: [0.760, 0.310, 0.360],
                        light: [0.940, 0.670, 0.700],
                        css: '#cf5b68'
                    };
                }
                return {
                    base: [0.640, 0.680, 0.750],
                    light: [0.910, 0.930, 0.965],
                    css: '#c8d0dd'
                };
            }

            _injectScopedStyles() {
                if (document.getElementById('wma-loader-styles')) return;
                const style = document.createElement('style');
                style.id = 'wma-loader-styles';
                style.textContent = [
                    '.wma-overlay {',
                    '  position: fixed; inset: 0; z-index: 9999;',
                    '  display: none; pointer-events: none;',
                    '  overflow: hidden; user-select: none;',
                    '  font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif;',
                    '  -webkit-font-smoothing: antialiased;',
                    '}',
                    '.wma-overlay.wma-active { display: block; pointer-events: auto; }',
                    '.wma-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }',
                    '.wma-corner-tl {',
                    '  position: absolute; top: 24px; left: 26px; pointer-events: none;',
                    '  display: inline-flex; align-items: center; gap: 10px;',
                    '  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;',
                    '  transition: opacity 0.25s ease;',
                    '}',
                    '.wma-pip {',
                    '  width: 6px; height: 6px; border-radius: 999px; flex-shrink: 0;',
                    '  background: var(--wma-accent, #c8d0dd);',
                    '  box-shadow: 0 0 8px var(--wma-accent, #c8d0dd);',
                    '  animation: wmaPulse 1.6s ease-in-out infinite;',
                    '}',
                    '@keyframes wmaPulse {',
                    '  0%, 100% { transform: scale(0.84); opacity: 0.62; }',
                    '  50% { transform: scale(1.12); opacity: 1.0; }',
                    '}',
                    '.wma-overlay.wma-done .wma-pip {',
                    '  background: #62bd8a; box-shadow: 0 0 10px rgba(98,189,138,0.85);',
                    '  animation: none; transform: scale(1); opacity: 1;',
                    '}',
                    '.wma-phase {',
                    '  font-size: 10.5px; font-weight: 500; letter-spacing: 0.14em;',
                    '  text-transform: uppercase; color: rgba(220, 226, 236, 0.78);',
                    '  white-space: nowrap;',
                    '}',
                    '.wma-corner-tr {',
                    '  position: absolute; top: 24px; right: 26px; pointer-events: none;',
                    '  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;',
                    '  font-size: 10px; font-weight: 500; letter-spacing: 0.16em;',
                    '  text-transform: uppercase; color: rgba(176, 184, 200, 0.54);',
                    '  transition: opacity 0.25s ease;',
                    '}',
                    '.wma-vernier {',
                    '  position: absolute; bottom: 24px; left: 0; pointer-events: none;',
                    '  display: inline-flex; align-items: center; gap: 8px;',
                    '  padding: 5px 10px; border-radius: 999px;',
                    '  background: rgba(17, 19, 24, 0.76);',
                    '  border: 1px solid rgba(255, 255, 255, 0.10);',
                    '  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 8px 20px -10px rgba(0, 0, 0, 0.75);',
                    '  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;',
                    '  font-variant-numeric: tabular-nums;',
                    '  will-change: transform;',
                    '  transition: border-color 0.35s ease, opacity 0.25s ease;',
                    '}',
                    '.wma-overlay.wma-done .wma-vernier {',
                    '  border-color: rgba(98, 189, 138, 0.42);',
                    '}',
                    '.wma-pct {',
                    '  font-size: 12px; font-weight: 600; letter-spacing: 0.06em;',
                    '  color: rgba(238, 242, 248, 0.92);',
                    '}',
                    '.wma-pct-sym { font-size: 9.5px; color: rgba(180, 188, 204, 0.62); margin-left: 1px; }',
                    '.wma-badge-icon {',
                    '  position: relative; width: 13px; height: 13px;',
                    '  display: inline-flex; align-items: center; justify-content: center;',
                    '}',
                    '.wma-spinner {',
                    '  width: 10px; height: 10px; border-radius: 999px;',
                    '  border: 1.5px solid rgba(203,210,221,0.18);',
                    '  border-top-color: var(--wma-accent, #c8d0dd);',
                    '  animation: wmaSpin 1.15s linear infinite;',
                    '  transition: opacity 0.22s ease, transform 0.22s ease;',
                    '}',
                    '@keyframes wmaSpin { to { transform: rotate(360deg); } }',
                    '.wma-overlay.wma-done .wma-spinner { opacity: 0; transform: scale(0.5); }',
                    '.wma-check {',
                    '  position: absolute; width: 13px; height: 13px;',
                    '  stroke: #b9ebd0; stroke-width: 2.3; stroke-linecap: round; stroke-linejoin: round;',
                    '  fill: none;',
                    '}',
                    '.wma-check path {',
                    '  stroke-dasharray: 20; stroke-dashoffset: 20;',
                    '  transition: stroke-dashoffset 0.42s cubic-bezier(0.22, 1, 0.36, 1);',
                    '}',
                    '.wma-overlay.wma-done .wma-check path { stroke-dashoffset: 0; }',
                    '@media (prefers-reduced-motion: reduce) {',
                    '  .wma-pip, .wma-spinner { animation: none; }',
                    '}'
                ].join('\n');
                document.head.appendChild(style);
            }

            _mountDOM() {
                this.overlay = document.createElement('div');
                this.overlay.className = 'wma-overlay';
                this.overlay.setAttribute('role', 'status');
                this.overlay.setAttribute('aria-live', 'polite');
                this.overlay.setAttribute('aria-label', 'Loading application');

                this.canvas = document.createElement('canvas');
                this.canvas.className = 'wma-canvas';
                this.canvas.setAttribute('aria-hidden', 'true');
                this.overlay.appendChild(this.canvas);

                // Top-left minimal phase readout
                this.tlEl = document.createElement('div');
                this.tlEl.className = 'wma-corner-tl';
                const pip = document.createElement('span');
                pip.className = 'wma-pip';
                this.phaseEl = document.createElement('span');
                this.phaseEl.className = 'wma-phase';
                this.phaseEl.textContent = this.phases[0];
                this.tlEl.appendChild(pip);
                this.tlEl.appendChild(this.phaseEl);
                this.overlay.appendChild(this.tlEl);

                // Top-right active 3D form label
                this.trEl = document.createElement('div');
                this.trEl.className = 'wma-corner-tr';
                this.trEl.textContent = this.shapeNames[0];
                this.overlay.appendChild(this.trEl);

                // Bottom vernier badge riding cleanly alongside the fullscreen loading edge
                this.vernierEl = document.createElement('div');
                this.vernierEl.className = 'wma-vernier';

                const iconWrap = document.createElement('span');
                iconWrap.className = 'wma-badge-icon';
                const spinner = document.createElement('span');
                spinner.className = 'wma-spinner';
                iconWrap.appendChild(spinner);

                const checkSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                checkSvg.setAttribute('viewBox', '0 0 16 16');
                checkSvg.setAttribute('class', 'wma-check');
                checkSvg.setAttribute('aria-hidden', 'true');
                const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                path.setAttribute('d', 'M3.2 8.4L6.5 11.6L12.8 4.8');
                checkSvg.appendChild(path);
                iconWrap.appendChild(checkSvg);

                const pctSpan = document.createElement('span');
                this.pctEl = document.createElement('span');
                this.pctEl.className = 'wma-pct';
                this.pctEl.textContent = '00';
                const sym = document.createElement('span');
                sym.className = 'wma-pct-sym';
                sym.textContent = '%';
                pctSpan.appendChild(this.pctEl);
                pctSpan.appendChild(sym);

                this.vernierEl.appendChild(iconWrap);
                this.vernierEl.appendChild(pctSpan);
                this.overlay.appendChild(this.vernierEl);

                const pal = this._accentPalette(this.accent);
                this.overlay.style.setProperty('--wma-accent', pal.css);

                if (this.target === document.body) {
                    document.body.appendChild(this.overlay);
                } else {
                    this.overlay.style.position = 'absolute';
                    this.target.appendChild(this.overlay);
                }
            }

            _initRenderer() {
                if (this._initWebGL(this.canvas)) {
                    this.useWebGL = true;
                } else {
                    this._swapToCanvas2D();
                }
            }

            _compileShader(gl, type, src) {
                const sh = gl.createShader(type);
                if (!sh) return null;
                gl.shaderSource(sh, src);
                gl.compileShader(sh);
                if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
                    gl.deleteShader(sh);
                    return null;
                }
                return sh;
            }

            _initWebGL(canvas) {
                try {
                    const opts = {
                        alpha: true,
                        premultipliedAlpha: true,
                        antialias: false,
                        depth: false,
                        stencil: false,
                        preserveDrawingBuffer: false,
                        powerPreference: 'default'
                    };
                    let gl = null;
                    const names = ['webgl', 'webgl2', 'experimental-webgl'];
                    for (let i = 0; i < names.length && !gl; i++) {
                        try { gl = canvas.getContext(names[i], opts); } catch (_) { gl = null; }
                    }
                    if (!gl) {
                        try { gl = canvas.getContext('webgl'); } catch (_) { gl = null; }
                    }
                    if (!gl || (gl.isContextLost && gl.isContextLost())) return false;

                    const vs = this._compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
                    const fs = this._compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
                    if (!vs || !fs) return false;

                    const program = gl.createProgram();
                    if (!program) return false;
                    gl.attachShader(program, vs);
                    gl.attachShader(program, fs);
                    gl.linkProgram(program);
                    gl.deleteShader(vs);
                    gl.deleteShader(fs);
                    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
                        gl.deleteProgram(program);
                        return false;
                    }

                    const buffer = gl.createBuffer();
                    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
                    gl.bufferData(
                        gl.ARRAY_BUFFER,
                        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
                        gl.STATIC_DRAW
                    );

                    const aPos = gl.getAttribLocation(program, 'a_position');
                    if (aPos < 0) {
                        gl.deleteBuffer(buffer);
                        gl.deleteProgram(program);
                        return false;
                    }

                    const atlasCanvas = buildAsciiAtlasCanvas();
                    const atlasTex = gl.createTexture();
                    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
                    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
                    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
                    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
                    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
                    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);

                    gl.useProgram(program);
                    gl.enableVertexAttribArray(aPos);
                    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
                    gl.disable(gl.BLEND);
                    gl.clearColor(0, 0, 0, 0);

                    this.gl = gl;
                    this.program = program;
                    this.buffer = buffer;
                    this.atlasTex = atlasTex;
                    this.locs = {
                        u_atlas:      gl.getUniformLocation(program, 'u_atlas'),
                        u_vp:         gl.getUniformLocation(program, 'u_vp'),
                        u_dpr:        gl.getUniformLocation(program, 'u_dpr'),
                        u_time:       gl.getUniformLocation(program, 'u_time'),
                        u_boot:       gl.getUniformLocation(program, 'u_boot'),
                        u_progress:   gl.getUniformLocation(program, 'u_progress'),
                        u_morphPhase: gl.getUniformLocation(program, 'u_morphPhase'),
                        u_doneT:      gl.getUniformLocation(program, 'u_doneT'),
                        u_fade:       gl.getUniformLocation(program, 'u_fade'),
                        u_mouse:      gl.getUniformLocation(program, 'u_mouse'),
                        u_accent:     gl.getUniformLocation(program, 'u_accent'),
                        u_accentLt:   gl.getUniformLocation(program, 'u_accentLt'),
                        u_shapeGeo:   gl.getUniformLocation(program, 'u_shapeGeo'),
                        u_reduced:    gl.getUniformLocation(program, 'u_reduced')
                    };
                    gl.uniform1i(this.locs.u_atlas, 0);

                    this._onContextLost = (e) => {
                        e.preventDefault();
                        if (!this._destroyed) this._swapToCanvas2D();
                    };
                    canvas.addEventListener('webglcontextlost', this._onContextLost, false);
                    return true;
                } catch (_) {
                    return false;
                }
            }

            _swapToCanvas2D() {
                if (this._onContextLost && this.canvas) {
                    try { this.canvas.removeEventListener('webglcontextlost', this._onContextLost, false); } catch (_) { /* ignore */ }
                    this._onContextLost = null;
                }
                const oldCanvas = this.canvas;
                const fresh = document.createElement('canvas');
                fresh.className = 'wma-canvas';
                fresh.setAttribute('aria-hidden', 'true');
                if (oldCanvas && oldCanvas.parentNode) {
                    oldCanvas.parentNode.replaceChild(fresh, oldCanvas);
                } else {
                    this.overlay.insertBefore(fresh, this.overlay.firstChild);
                }
                this.canvas = fresh;
                this.ctx2d = fresh.getContext('2d');
                this.useWebGL = false;
                this.gl = null;
                this._resize();
            }

            _bindEvents() {
                this._onResize = () => this._resize();
                window.addEventListener('resize', this._onResize);

                if (typeof ResizeObserver !== 'undefined' && this.target !== document.body) {
                    this._ro = new ResizeObserver(this._onResize);
                    this._ro.observe(this.target);
                }

                this._onPointerMove = (e) => {
                    const rect = this.overlay.getBoundingClientRect();
                    if (rect.width <= 0 || rect.height <= 0) return;
                    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
                    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
                    this.mouseTargetX = Math.max(-1, Math.min(1, nx));
                    this.mouseTargetY = Math.max(-1, Math.min(1, ny));
                };
                window.addEventListener('pointermove', this._onPointerMove, { passive: true });

                this._onPointerLeave = () => {
                    this.mouseTargetX = 0;
                    this.mouseTargetY = 0;
                };
                document.addEventListener('mouseleave', this._onPointerLeave);

                if (this.mqlReduced) {
                    this._onReducedChange = (e) => { this.reducedMotion = Boolean(e.matches); };
                    if (typeof this.mqlReduced.addEventListener === 'function') {
                        this.mqlReduced.addEventListener('change', this._onReducedChange);
                    }
                }
            }

            _computeLayout(vw, vh) {
                const shapeR = Math.round(Math.max(88, Math.min(176, Math.min(vw * 0.28, vh * 0.265))));
                const shapeX = vw * 0.5;
                const shapeY = vh * 0.5;
                return { vw, vh, shapeX, shapeY, shapeR };
            }

            _resize() {
                let vw = window.innerWidth;
                let vh = window.innerHeight;
                if (this.target !== document.body) {
                    const rect = this.target.getBoundingClientRect();
                    vw = Math.max(160, rect.width || vw);
                    vh = Math.max(160, rect.height || vh);
                }
                const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
                const w = Math.max(64, Math.round(vw * dpr));
                const h = Math.max(64, Math.round(vh * dpr));
                this.dpr = dpr;
                this.layout = this._computeLayout(vw, vh);

                if (this.canvas.width !== w || this.canvas.height !== h) {
                    this.canvas.width = w;
                    this.canvas.height = h;
                    if (this.useWebGL && this.gl) {
                        this.gl.viewport(0, 0, w, h);
                    }
                }

                if (this.active) {
                    this._updateHud();
                    this._renderFrame();
                }
            }

            _updateHud() {
                const pctInt = Math.max(0, Math.min(100, Math.round(this.progress * 100)));
                this.pctEl.textContent = pctInt < 10 ? ('0' + pctInt) : String(pctInt);

                let text = this.customLabel;
                if (!text) {
                    if (this.phaseState === 'finishing' || this.phaseState === 'fading') {
                        text = this.phases[this.phases.length - 1] || 'READY';
                    } else {
                        const maxIdx = Math.max(0, this.phases.length - 2);
                        const idx = Math.min(maxIdx, Math.floor(this.progress * (maxIdx + 1)));
                        text = this.phases[idx] || 'LOADING';
                    }
                }
                this.phaseEl.textContent = text;

                const shapeIdx = Math.round(((this.morphPhase % 4) + 4) % 4) % 4;
                this.trEl.textContent = this.shapeNames[shapeIdx] || 'CORE';

                // Keep vernier badge locked smoothly to the advancing fullscreen bar edge
                const vw = this.layout.vw || window.innerWidth;
                const badgeW = 76;
                const edgeX = this.progress * vw;
                const clampedX = Math.max(22, Math.min(vw - badgeW - 22, edgeX - badgeW * 0.5));
                this.vernierEl.style.transform = 'translate3d(' + clampedX.toFixed(1) + 'px, 0, 0)';

                const hudOpacity = String(Math.max(0, Math.min(1, this.fade * this.boot)));
                this.tlEl.style.opacity = hudOpacity;
                this.trEl.style.opacity = hudOpacity;
                this.vernierEl.style.opacity = hudOpacity;
            }

            setProgress(value, label) {
                const clamped = Math.max(0, Math.min(1, Number(value) || 0));
                this.manualProgress = clamped;
                if (typeof label === 'string') this.customLabel = label;
                if (this.onProgress) this.onProgress(clamped);
            }

            finish() {
                this.manualProgress = 1.0;
                this.finishRequested = true;
            }

            replay(options = {}) {
                if (this._destroyed) return;
                if (options.accent) {
                    this.accent = this._normalizeAccent(options.accent);
                    this.overlay.style.setProperty('--wma-accent', this._accentPalette(this.accent).css);
                }
                if (options.minDuration !== undefined) {
                    this.minDuration = Math.max(2000, Number(options.minDuration) || 2000);
                }
                if (options.duration !== undefined) {
                    this.duration = Math.max(this.minDuration, Number(options.duration) || 3200);
                } else {
                    this.duration = Math.max(this.minDuration, this.duration);
                }
                if (options.autoRun !== undefined) this.autoRun = Boolean(options.autoRun);
                if (typeof options.label === 'string') this.customLabel = options.label;
                else this.customLabel = null;

                this.active = true;
                this.phaseState = 'loading';
                this.time = 0;
                this.boot = this.reducedMotion ? 1.0 : 0.0;
                this.progress = 0;
                this.targetProgress = 0;
                this.manualProgress = 0;
                this.morphPhase = 0;
                this.doneT = 0;
                this.fade = this.reducedMotion ? 1.0 : 0.0;
                this.finishRequested = false;
                this.runStartMs = performance.now();
                this.finishStartMs = 0;
                this.fadeStartMs = 0;

                this.overlay.classList.remove('wma-done');
                this.overlay.classList.add('wma-active');
                this._resize();
                this._updateHud();
                this.start();
            }

            dismiss() {
                if (!this.active || this.phaseState === 'fading') return;
                this.phaseState = 'fading';
                this.fadeStartMs = performance.now();
                this.start();
            }

            start() {
                if (this._destroyed || this._rafId !== null) return;
                this._lastFrame = performance.now();
                this._rafId = requestAnimationFrame((now) => this._tick(now));
            }

            stop() {
                if (this._rafId !== null) {
                    cancelAnimationFrame(this._rafId);
                    this._rafId = null;
                }
            }

            _tick(now) {
                this._rafId = null;
                if (this._destroyed || !this.active) return;

                const dt = Math.min(0.05, Math.max(0.001, (now - this._lastFrame) / 1000));
                this._lastFrame = now;
                this.time += dt;

                // Smoothly damp pointer parallax
                const mLerp = Math.min(1, dt * 6.5);
                this.mouseX += (this.mouseTargetX - this.mouseX) * mLerp;
                this.mouseY += (this.mouseTargetY - this.mouseY) * mLerp;

                const elapsedMs = now - this.runStartMs;

                if (this.phaseState === 'loading') {
                    this.boot = this.reducedMotion ? 1.0 : Math.min(1.0, elapsedMs / 440);
                    this.fade = this.reducedMotion ? 1.0 : Math.min(1.0, elapsedMs / 240);

                    if (this.autoRun) {
                        const rawT = Math.min(1.0, elapsedMs / this.duration);
                        const eased = 1.0 - Math.pow(1.0 - rawT, 1.55);
                        this.targetProgress = Math.max(this.manualProgress, eased);
                    } else {
                        this.targetProgress = this.manualProgress;
                    }

                    const pLerp = Math.min(1, dt * 7.5);
                    this.progress += (this.targetProgress - this.progress) * pLerp;

                    // Drive 3D morph across all 4 architectural forms smoothly (0 -> 3.0)
                    if (this.reducedMotion) {
                        this.morphPhase = 3.0;
                    } else if (this.autoRun) {
                        this.morphPhase = this.progress * 3.0;
                    } else {
                        this.morphPhase = Math.max(this.progress * 3.0, this.time * 0.85);
                    }

                    const minMet = elapsedMs >= this.minDuration;
                    const readyToFinish = (this.autoRun && elapsedMs >= this.duration && minMet)
                        || (!this.autoRun && this.finishRequested && minMet);

                    if (readyToFinish) {
                        this.progress = 1.0;
                        this.phaseState = 'finishing';
                        this.finishStartMs = now;
                        this.overlay.classList.add('wma-done');
                        if (this.onProgress) this.onProgress(1.0);
                    }
                } else if (this.phaseState === 'finishing') {
                    this.boot = 1.0;
                    this.progress = 1.0;
                    this.fade = 1.0;
                    // Gracefully settle onto the Harmonic Core (phase 3.0)
                    const nearestCore = Math.round((this.morphPhase - 3.0) / 4.0) * 4.0 + 3.0;
                    this.morphPhase += (nearestCore - this.morphPhase) * Math.min(1, dt * 7.0);
                    const fElapsed = now - this.finishStartMs;
                    this.doneT = Math.min(1.0, fElapsed / 480);
                    if (this.autoDismiss && fElapsed >= this.holdAfterDone) {
                        this.phaseState = 'fading';
                        this.fadeStartMs = now;
                    }
                } else if (this.phaseState === 'fading') {
                    const fadeDur = this.reducedMotion ? 220 : 380;
                    const k = Math.min(1.0, (now - this.fadeStartMs) / fadeDur);
                    this.fade = 1.0 - (k * k * (3.0 - 2.0 * k));
                    if (k >= 1.0) {
                        this.fade = 0.0;
                        this.active = false;
                        this.phaseState = 'idle';
                        this.overlay.classList.remove('wma-active');
                        this.overlay.classList.remove('wma-done');
                        this._updateHud();
                        if (this.onComplete) this.onComplete();
                        return;
                    }
                }

                this._updateHud();
                this._renderFrame();
                this._rafId = requestAnimationFrame((t) => this._tick(t));
            }

            _renderFrame() {
                const { shapeX, shapeY, shapeR } = this.layout;
                if (this.useWebGL && this.gl) {
                    const gl = this.gl;
                    const L = this.locs;
                    const pal = this._accentPalette(this.accent);
                    gl.clear(gl.COLOR_BUFFER_BIT);
                    gl.uniform2f(L.u_vp, this.canvas.width, this.canvas.height);
                    gl.uniform1f(L.u_dpr, this.dpr);
                    gl.uniform1f(L.u_time, this.time);
                    gl.uniform1f(L.u_boot, this.boot);
                    gl.uniform1f(L.u_progress, this.progress);
                    gl.uniform1f(L.u_morphPhase, this.morphPhase);
                    gl.uniform1f(L.u_doneT, this.doneT);
                    gl.uniform1f(L.u_fade, this.fade);
                    gl.uniform2f(L.u_mouse, this.mouseX, this.mouseY);
                    gl.uniform3f(L.u_accent, pal.base[0], pal.base[1], pal.base[2]);
                    gl.uniform3f(L.u_accentLt, pal.light[0], pal.light[1], pal.light[2]);
                    gl.uniform3f(L.u_shapeGeo, shapeX, shapeY, shapeR);
                    gl.uniform1f(L.u_reduced, this.reducedMotion ? 1.0 : 0.0);
                    gl.drawArrays(gl.TRIANGLES, 0, 6);
                } else if (this.ctx2d) {
                    renderMorphAsciiLoaderCanvas2D(this.ctx2d, this.canvas.width, this.canvas.height, {
                        dpr: this.dpr,
                        time: this.time,
                        boot: this.boot,
                        progress: this.progress,
                        morphPhase: this.morphPhase,
                        doneT: this.doneT,
                        fade: this.fade,
                        mouseX: this.mouseX,
                        mouseY: this.mouseY,
                        accent: this.accent,
                        layout: this.layout
                    });
                }
            }

            destroy() {
                this._destroyed = true;
                this.active = false;
                this.stop();
                window.removeEventListener('resize', this._onResize);
                window.removeEventListener('pointermove', this._onPointerMove);
                document.removeEventListener('mouseleave', this._onPointerLeave);
                if (this._ro) this._ro.disconnect();
                if (this.mqlReduced && this._onReducedChange && typeof this.mqlReduced.removeEventListener === 'function') {
                    this.mqlReduced.removeEventListener('change', this._onReducedChange);
                }
                if (this._onContextLost && this.canvas) {
                    try { this.canvas.removeEventListener('webglcontextlost', this._onContextLost, false); } catch (_) { /* ignore */ }
                }
                if (this.gl) {
                    try {
                        if (this.atlasTex) this.gl.deleteTexture(this.atlasTex);
                        if (this.buffer) this.gl.deleteBuffer(this.buffer);
                        if (this.program) this.gl.deleteProgram(this.program);
                    } catch (_) { /* ignore */ }
                    this.gl = null;
                }
                if (this.overlay && this.overlay.parentNode) {
                    this.overlay.parentNode.removeChild(this.overlay);
                }
            }
        }

if (typeof window !== "undefined") window.WebGLMorphAsciiLoader = WebGLMorphAsciiLoader;
})();
