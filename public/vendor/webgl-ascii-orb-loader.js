/* AGwargon scope wrapper */
(function(){
/**
 * WebGLAsciiOrbLoader — Complete Standalone Fullscreen 3D Loading Cutscene
 * Sculpted Graphite Direct-WebGL smoked-glass 3D orb using seamless O(1)
 * Spherical Fibonacci ASCII shells (zero seams, zero divisions), optical
 * far-hemisphere refraction, ray-integrated volumetric inner core, curved
 * studio softbox reflections, and a sculpted continuous silk loading bar.
 * Strictly enforces >= 2000ms duration. Zero external libraries/assets.
 *
 * Usage (Auto-run boot splash):
 *   const loader = new WebGLAsciiOrbLoader({
 *     accent: "silver", // "silver" | "sage" | "crimson"
 *     duration: 2400,
 *     minDuration: 2000,
 *     onComplete: () => console.log("App ready")
 *   });
 *
 * Usage (Async manual progress, still enforces >= 2000ms):
 *   const loader = new WebGLAsciiOrbLoader({ autoRun: false });
 *   loader.setProgress(0.45, "LOADING WORKSPACE");
 *   loader.finish();
 */

const ASCII_ATLAS_GLYPHS = [" ",".",":","-","~","_","=","+","|","/","\\","<",">","[","]","#","*","x","o","0","1","^","\"",";","!","?","%","$","@","&","A","X"];

const VERTEX_SHADER_SOURCE = "attribute vec2 a_position;\nvoid main() {\n    gl_Position = vec4(a_position, 0.0, 1.0);\n}";

const FRAGMENT_SHADER_SOURCE = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n\nuniform sampler2D u_atlas;     // Procedural 32-glyph ASCII atlas (1024x64)\nuniform vec2  u_vp;            // Physical canvas size (px)\nuniform float u_dpr;           // Device pixel ratio\nuniform float u_time;          // Continuous animation clock (seconds)\nuniform float u_boot;          // 0..1 intro awaken curve\nuniform float u_progress;      // 0..1 loading bar progress\nuniform float u_doneT;         // 0..1 completion sage/glow wave\nuniform float u_fade;          // 0..1 premultiplied overlay opacity\nuniform vec2  u_mouse;         // -1..1 damped pointer parallax\nuniform vec3  u_accent;        // Primary accent tint (silver / sage / crimson)\nuniform vec3  u_accentLt;      // Specular accent highlight\nuniform vec3  u_orbGeo;        // x: orbCenterX, y: orbCenterY, z: orbRadius (CSS px)\nuniform vec4  u_barGeo;        // x: barCenterX, y: barCenterY, z: halfW, w: halfH (CSS px)\nuniform float u_reduced;       // 1.0 calm strobe-free mode for reduced motion\n\nconst float PI  = 3.14159265359;\nconst float TAU = 6.28318530718;\n\n// Calm anodized slate-graphite palette\nconst vec3 COL_SHADOW   = vec3(0.014, 0.017, 0.024);\nconst vec3 COL_WELL     = vec3(0.068, 0.075, 0.092);\nconst vec3 COL_BG_LO    = vec3(0.045, 0.050, 0.063);\nconst vec3 COL_BG_HI    = vec3(0.098, 0.110, 0.135);\nconst vec3 COL_BODY_LO  = vec3(0.115, 0.127, 0.150);\nconst vec3 COL_BODY_HI  = vec3(0.190, 0.206, 0.236);\nconst vec3 COL_STEEL    = vec3(0.470, 0.502, 0.557);\nconst vec3 COL_SILVER   = vec3(0.770, 0.800, 0.850);\nconst vec3 COL_SPEC     = vec3(0.950, 0.962, 0.985);\nconst vec3 COL_SAGE     = vec3(0.320, 0.700, 0.490);\nconst vec3 COL_SAGE_LT  = vec3(0.730, 0.920, 0.810);\n\nmat2 rot2(float a) {\n    float c = cos(a);\n    float s = sin(a);\n    return mat2(c, -s, s, c);\n}\n\n// Premultiplied Porter-Duff source-over composite\nvoid over(inout vec4 dst, vec3 col, float alpha) {\n    float a = clamp(alpha, 0.0, 1.0);\n    dst.rgb = clamp(col, 0.0, 1.0) * a + dst.rgb * (1.0 - a);\n    dst.a   = a + dst.a * (1.0 - a);\n}\n\n// Safe bounded deterministic hash\nfloat hash21(vec2 p) {\n    vec3 p3 = fract(vec3(p.xyx) * 0.1031);\n    p3 += dot(p3, p3.yzx + 33.33);\n    return fract((p3.x + p3.y) * p3.z);\n}\n\n// Smooth polynomial min for sculpted smin chassis lobes\nfloat smin(float a, float b, float k) {\n    float h = clamp(0.5 + 0.5 * (b - a) / max(k, 0.0001), 0.0, 1.0);\n    return mix(b, a, h) - k * h * (1.0 - h);\n}\n\n// O(1) Spherical Fibonacci nearest-point lookup (Keinert et al. 2015)\n// Zero cube seams, zero face divisions, zero polar pinching.\nvec4 inverseSF(vec3 p, float n) {\n    const float PHI = 1.61803398875;\n    const float INV_PHI = 0.61803398875;\n    float phi = (dot(p.xy, p.xy) < 1e-8) ? 0.0 : atan(p.y, p.x);\n    if (phi < 0.0) phi += TAU;\n    float u = phi / TAU;\n    float omz2 = max(1.0 - p.z * p.z, 1e-5);\n    float kLog = log(n * PI * 2.2360679775 * omz2) / 0.9624236501;\n    float k = clamp(floor(kLog), 2.0, 9.0);\n    float Fk = pow(PHI, k) * 0.4472135955;\n    float F0 = floor(Fk + 0.5);\n    float F1 = floor(Fk * PHI + 0.5);\n    float sgn = (mod(k, 2.0) < 0.5) ? -1.0 : 1.0;\n\n    vec2 b0 = vec2( sgn * pow(PHI, -k),         -2.0 * F0 / n);\n    vec2 b1 = vec2(-sgn * pow(PHI, -(k + 1.0)), -2.0 * F1 / n);\n    float det = b0.x * b1.y - b1.x * b0.y;\n    float invDet = (abs(det) > 1e-7) ? (1.0 / det) : 0.0;\n\n    vec2 rhs = vec2(u, p.z - (1.0 - 1.0 / n));\n    vec2 c = floor(invDet * vec2(\n         b1.y * rhs.x - b1.x * rhs.y,\n        -b0.y * rhs.x + b0.x * rhs.y\n    ));\n\n    // Seed with nearest pole so extreme polar caps are exact\n    float bestIdx = (p.z >= 0.0) ? 0.0 : (n - 1.0);\n    float bZ = 1.0 - (2.0 * bestIdx + 1.0) / n;\n    float bR = sqrt(max(1.0 - bZ * bZ, 0.0));\n    float bA = TAU * fract(bestIdx * INV_PHI);\n    vec3 bestQ = vec3(cos(bA) * bR, sin(bA) * bR, bZ);\n    vec3 dInit = p - bestQ;\n    float bestD2 = dot(dInit, dInit);\n\n    for (int s = 0; s < 4; s++) {\n        float fs = float(s);\n        float ox = mod(fs, 2.0);\n        float oy = floor(fs * 0.5);\n        float idx = floor(dot(vec2(F0, F1), c + vec2(ox, oy)) + 0.5);\n        if (idx >= 0.0 && idx < n) {\n            float cz = 1.0 - (2.0 * idx + 1.0) / n;\n            float cr = sqrt(max(1.0 - cz * cz, 0.0));\n            float ca = TAU * fract(idx * INV_PHI);\n            vec3 q = vec3(cos(ca) * cr, sin(ca) * cr, cz);\n            vec3 d = p - q;\n            float d2 = dot(d, d);\n            if (d2 < bestD2) {\n                bestD2 = d2;\n                bestQ = q;\n                bestIdx = idx;\n            }\n        }\n    }\n    return vec4(bestQ, bestIdx);\n}\n\n// Ordered luminance glyph lookup (calm geometric ASCII ramp)\nfloat asciiRampIdx(float lum, bool sparse) {\n    if (sparse) {\n        if (lum >= 0.80) return 7.0;  // +\n        if (lum >= 0.62) return 3.0;  // -\n        if (lum >= 0.44) return 2.0;  // :\n        if (lum >= 0.28) return 1.0;  // .\n        return 0.0;\n    }\n    if (lum >= 0.90) return 16.0; // *\n    if (lum >= 0.80) return 18.0; // o\n    if (lum >= 0.70) return 17.0; // x\n    if (lum >= 0.60) return 6.0;  // =\n    if (lum >= 0.50) return 7.0;  // +\n    if (lum >= 0.40) return 3.0;  // -\n    if (lum >= 0.30) return 2.0;  // :\n    if (lum >= 0.19) return 1.0;  // .\n    return 0.0;\n}\n\n// Rounded box SDF (CSS pixel units)\nfloat sdRoundBox(vec2 p, vec2 b, float r) {\n    vec2 q = abs(p) - b + vec2(r);\n    return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;\n}\n\n// Unified smin loading bar chassis SDF with protruding corner pods\nfloat sdBarChassis(vec2 bp, float hw, float hh, float podR) {\n    float dBox = sdRoundBox(bp, vec2(hw, hh), hh);\n    float dL = length(bp - vec2(-hw, 0.0)) - podR;\n    float dR = length(bp - vec2( hw, 0.0)) - podR;\n    float k = hh * 0.85;\n    return smin(smin(dBox, dL, k), dR, k);\n}\n\n// Guarded glyph atlas sampler (1024x64 -> 32 cells of 32x64 px)\nfloat sampleGlyph(float idx, vec2 uv) {\n    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;\n    float ci = clamp(floor(idx + 0.5), 0.0, 31.0);\n    float u = (ci + clamp(uv.x, 0.02, 0.98)) / 32.0;\n    float v = clamp(uv.y, 0.02, 0.98);\n    return texture2D(u_atlas, vec2(u, v)).a;\n}\n\nvoid main() {\n    vec2 vpSafe = max(u_vp, vec2(1.0));\n    float dpr = max(u_dpr, 0.5);\n    vec2 vpCss = vpSafe / dpr;\n    // CSS pixel coordinates with Y downward to align seamlessly with DOM overlay\n    vec2 p = vec2(gl_FragCoord.x, vpSafe.y - gl_FragCoord.y) / dpr;\n    float aa = 1.0 / dpr;\n\n    float t = u_time;\n    float boot = clamp(u_boot, 0.0, 1.0);\n    float prog = clamp(u_progress, 0.0, 1.0);\n    float doneT = clamp(u_doneT, 0.0, 1.0);\n    float fade = clamp(u_fade, 0.0, 1.0);\n    float reduced = u_reduced;\n\n    // Smooth transition toward muted sage when cutscene completes\n    float sageMix = smoothstep(0.05, 0.65, doneT);\n    vec3 activeCol = mix(u_accent, COL_SAGE, sageMix);\n    vec3 activeLt  = mix(u_accentLt, COL_SAGE_LT, sageMix);\n\n    float orbRadPx = max(u_orbGeo.z, 1.0);\n    // Y-up normalized screen coordinate centered on the 3D orb\n    vec2 sp = vec2((p.x - u_orbGeo.x) / orbRadPx, -(p.y - u_orbGeo.y) / orbRadPx);\n    float rScreen = length(sp);\n    float breathe = (reduced > 0.5) ? 1.0 : (0.94 + 0.06 * sin(t * 2.1));\n    float emitStrength = boot * (0.76 + 0.24 * prog + 0.20 * sin(doneT * PI)) * breathe;\n\n    // -----------------------------------------------------------------\n    // 1. CALM ANODIZED SLATE BACKDROP + SOFT FLOOR LIGHT POOL\n    // -----------------------------------------------------------------\n    vec2 uvN = p / max(vpCss, vec2(1.0));\n    vec2 keyDelta = (uvN - vec2(0.32, 0.22)) * vec2(1.15, 1.35);\n    float keyDome = exp(-dot(keyDelta, keyDelta) * 2.2);\n    vec3 bgCol = mix(COL_BG_LO, COL_BG_HI, clamp(keyDome * 0.85, 0.0, 1.0));\n\n    // Ambient optical spill cast outward by the glowing 3D orb\n    float orbWash = exp(-rScreen * rScreen * 0.26) * 0.14 * emitStrength;\n    bgCol += mix(activeCol, activeLt, 0.25) * orbWash;\n\n    // Gentle corner vignette & subtle anodized micro-grain (breaks 8-bit banding)\n    vec2 vigD = (uvN - vec2(0.5)) * vec2(1.25, 1.25);\n    bgCol *= 1.0 - clamp(dot(vigD, vigD) * 0.34, 0.0, 0.38);\n    bgCol += (hash21(gl_FragCoord.xy + fract(t) * 19.0) - 0.5) * 0.010;\n\n    vec4 outCol = vec4(clamp(bgCol, 0.0, 1.0), 1.0);\n\n    // Single soft floor light pool directly below the orb (no rings)\n    vec2 fDelta = vec2((p.x - u_orbGeo.x) / (orbRadPx * 1.45), (p.y - (u_orbGeo.y + orbRadPx * 1.22)) / (orbRadPx * 0.16));\n    float fDist2 = dot(fDelta, fDelta);\n    if (fDist2 < 2.2) {\n        float fPool = exp(-fDist2 * 1.85) * 0.18 * emitStrength;\n        over(outCol, mix(activeCol, activeLt, 0.42), fPool);\n    }\n\n    // Grounded 3D ambient contact shadow beneath the suspended orb\n    vec2 shDelta = vec2((p.x - u_orbGeo.x) / (orbRadPx * 0.82), (p.y - (u_orbGeo.y + orbRadPx * 1.20)) / (orbRadPx * 0.11));\n    float shDist2 = dot(shDelta, shDelta);\n    if (shDist2 < 2.6) {\n        over(outCol, COL_SHADOW, exp(-shDist2 * 2.2) * 0.48 * boot);\n    }\n\n    // -----------------------------------------------------------------\n    // 2. SOFT OPTICAL CORONA AROUND THE 3D ORB\n    // -----------------------------------------------------------------\n    float omBoot   = clamp(1.0 - boot, 0.0, 1.0);\n    float orbScale = mix(0.84, 1.00, 1.0 - omBoot * omBoot * omBoot) + sin(doneT * PI) * 0.025;\n    if (rScreen > 0.78 && rScreen < 2.10) {\n        float dOut = max(rScreen - orbScale, 0.0);\n        float coronaTight = exp(-(dOut * dOut) * 24.0) * 0.24;\n        float coronaSoft  = exp(-dOut * 3.15) * 0.15;\n        over(outCol, mix(activeCol, activeLt, 0.52), (coronaTight + coronaSoft) * emitStrength);\n    }\n\n    // -----------------------------------------------------------------\n    // 3. TRUE 3D SMOKED-GLASS ORB + SPHERICAL FIBONACCI ASCII SHELLS\n    //    (Dual-hemisphere refraction + volumetric core + softbox light)\n    // -----------------------------------------------------------------\n    float camDist = 3.55;\n    float tanHalf = 0.2935785; // 1.0 / sqrt(3.55^2 - 1.0) for strong 3D perspective\n    vec3 ro = vec3(0.0, 0.0, camDist);\n    vec3 rd = normalize(vec3(sp * tanHalf, -1.0));\n\n    float bDot = dot(ro, rd);\n    float cVal = dot(ro, ro) - orbScale * orbScale;\n    float disc = bDot * bDot - cVal;\n    float hitSphere = (disc > 0.0) ? 1.0 : 0.0;\n    float tSphere = (disc > 0.0) ? (-bDot - sqrt(max(disc, 0.0))) : 999.0;\n\n    vec3 closest = ro - rd * bDot;\n    float closestLen = max(length(closest), 0.0001);\n    float edgeDist = closestLen - orbScale;\n    float edgeAA = (tanHalf * camDist) / orbRadPx * max(0.95 * aa, 0.5);\n    float sphereMask = (1.0 - smoothstep(-edgeAA, edgeAA, edgeDist)) * boot;\n\n    if (sphereMask > 0.002) {\n        vec3 hitW = (hitSphere > 0.5) ? (ro + rd * tSphere) : ((closest / closestLen) * orbScale);\n        vec3 nW = normalize(hitW);\n        vec3 viewDir = normalize(-rd);\n        float NdotV = max(dot(nW, viewDir), 0.0);\n        float invScale = 1.0 / max(orbScale, 0.001);\n\n        // Continuous 3D yaw + gentle nod + damped cursor tilt parallax\n        float orbYaw   = (reduced > 0.5) ? 0.35 : (t * (0.38 + 0.14 * prog) + u_mouse.x * 0.85);\n        float orbPitch = (reduced > 0.5) ? 0.22 : (0.24 + sin(t * 0.42) * 0.13 - u_mouse.y * 0.58);\n        float cy = cos(orbYaw), sy = sin(orbYaw);\n        float cx = cos(orbPitch), sx = sin(orbPitch);\n        // Exact orthogonal rotation matrices: world = Ry(yaw) * Rx(pitch) * obj\n        mat3 mObjToWorld = mat3(\n            cy,       0.0,  -sy,\n            sy * sx,  cx,    cy * sx,\n            sy * cx, -sx,    cy * cx\n        );\n        mat3 mWorldToObj = mat3(\n            cy,       sy * sx,  sy * cx,\n            0.0,      cx,      -sx,\n           -sy,       cy * sx,  cy * cx\n        );\n\n        // Studio three-point lighting with strong sphere form modeling\n        vec3 Lkey = normalize(vec3(-0.46, 0.58, 0.67));\n        vec3 Lrim = normalize(vec3( 0.68, -0.48, -0.55));\n        float diff = max(dot(nW, Lkey), 0.0);\n        float rimL = max(dot(nW, Lrim), 0.0);\n        float omv  = clamp(1.0 - NdotV, 0.0, 1.0);\n        float fres = omv * omv * omv;\n\n        // Deep smoked-obsidian glass base (dark core shadow on lower-right)\n        vec3 orbCol = mix(COL_SHADOW, vec3(0.115, 0.128, 0.155), diff * diff * 0.82 + diff * 0.18);\n        orbCol += mix(COL_STEEL, activeCol, 0.48) * rimL * 0.18;\n\n        // Refracted ray entering the glass sphere (true optical lens distortion)\n        vec3 rdBack = normalize(refract(rd, nW, 1.0 / 1.15) + vec3(0.0, 0.0, -1e-5));\n        float tBack = max(0.0, -2.0 * dot(hitW, rdBack));\n        vec3 backW = hitW + rdBack * tBack;\n        vec3 backUnit = normalize(backW + vec3(0.0, 0.0, -1e-5));\n\n        // 1) Ray-integrated glowing 3D volumetric inner core along chord\n        float volAcc = 0.0;\n        float coreShift = 0.0;\n        for (int i = 0; i < 6; i++) {\n            float frac = (float(i) + 0.5) / 6.0;\n            vec3 sN = (hitW + rdBack * (tBack * frac)) * invScale;\n            float r2 = dot(sN, sN);\n            float shell = exp(-r2 * 4.4);\n            vec3 sObj = mWorldToObj * sN;\n            float p1 = sin(sObj.x * 3.6 + sObj.y * 2.4 - t * 1.10) * 0.5 + 0.5;\n            float p2 = cos(sObj.z * 3.2 - sObj.x * 2.1 + t * 0.82) * 0.5 + 0.5;\n            volAcc += shell * (0.42 + 0.58 * p1 * p2);\n            coreShift += shell * p1;\n        }\n        float chordNorm = clamp(tBack * invScale * 0.5, 0.0, 1.0);\n        float volNorm = (volAcc / 6.0) * (0.65 + 0.65 * chordNorm);\n        vec3 coreCol = mix(activeCol, activeLt, clamp(coreShift * 0.25 + 0.20, 0.0, 1.0));\n        orbCol += coreCol * volNorm * (0.58 + 0.34 * prog + 0.22 * sin(doneT * PI)) * emitStrength;\n\n        // Seamless Fibonacci sphere density (zero divisions, zero polar pinching)\n        float fibN = (orbRadPx < 95.0) ? 104.0 : 148.0;\n        float gWorldR = (orbRadPx < 95.0) ? 0.122 : 0.098;\n\n        // 2) Far-hemisphere ASCII shell seen through smoked glass (opposite parallax)\n        if (backUnit.z < -0.02 && hitSphere > 0.5) {\n            vec3 backObj = mWorldToObj * backUnit;\n            vec4 fb = inverseSF(backObj, fibN);\n            vec3 qBackW = mObjToWorld * fb.xyz;\n            if (qBackW.z < -0.02) {\n                vec2 localB = (backUnit.xy - qBackW.xy) / gWorldR;\n                if (abs(localB.x) < 1.0 && abs(localB.y) < 1.0) {\n                    float bHash = hash21(vec2(fb.w, 3.7));\n                    float bw = sin(fb.x * 2.3 + fb.y * 1.9 + fb.z * 1.4 - t * 1.05) * 0.5 + 0.5;\n                    float bDrift = (reduced > 0.5) ? 0.0 : sin(t * 1.3 + bHash * TAU) * 0.08;\n                    float bLum = clamp(bw * 0.68 + prog * 0.14 + 0.16 + bDrift, 0.0, 1.0);\n                    float bIdx = asciiRampIdx(bLum, true);\n                    vec2 uvB = vec2(localB.x * 0.5 + 0.5, 0.5 - localB.y * 0.25);\n                    // Soft 3-tap defocus so back glyphs feel deep behind thick glass\n                    float gB = sampleGlyph(bIdx, uvB) * 0.52\n                             + sampleGlyph(bIdx, uvB + vec2(0.045, 0.0)) * 0.24\n                             + sampleGlyph(bIdx, uvB - vec2(0.045, 0.0)) * 0.24;\n                    float bFade = smoothstep(-0.02, -0.42, qBackW.z) * boot;\n                    vec3 bCol = mix(COL_STEEL, activeCol, 0.52 + 0.30 * bLum);\n                    orbCol += bCol * gB * bFade * 0.28 * (0.65 + 0.35 * prog);\n                }\n            }\n        }\n\n        // 3) Front-hemisphere ASCII shell hugging the curved 3D glass surface\n        vec3 nObj = mWorldToObj * nW;\n        vec4 ff = inverseSF(nObj, fibN);\n        vec3 qFrontW = mObjToWorld * ff.xyz;\n        if (qFrontW.z > 0.02) {\n            // Natural 3D perspective + tangent foreshortening via world-space XY offset\n            vec2 localF = (nW.xy - qFrontW.xy) / gWorldR;\n            if (abs(localF.x) < 1.0 && abs(localF.y) < 1.0) {\n                float fHash = hash21(vec2(ff.w, 9.1));\n                float wA = sin(ff.x * 2.4 + ff.y * 2.1 + ff.z * 1.6 - t * 1.05) * 0.5 + 0.5;\n                float wB = cos(ff.z * 2.8 - ff.x * 1.9 + t * 0.85) * 0.5 + 0.5;\n                float sweepBase = max(0.0, cos(ff.y * 2.2 - t * 1.25));\n                float sw2 = sweepBase * sweepBase;\n                float sweep = sw2 * sw2 * sweepBase;\n                float fDiff = max(dot(qFrontW, Lkey), 0.0);\n                float fRim  = max(dot(qFrontW, Lrim), 0.0);\n                float fDrift = (reduced > 0.5) ? 0.0 : sin(t * 1.45 + fHash * TAU) * 0.06;\n                float fLum = clamp(wA * 0.38 + wB * 0.24 + fDiff * 0.28 + sweep * 0.24 + fRim * 0.12 + prog * 0.10 - 0.08 + fDrift, 0.0, 1.0);\n\n                float fIdx = asciiRampIdx(fLum, false);\n                vec2 uvF = vec2(localF.x * 0.5 + 0.5, 0.5 - localF.y * 0.25);\n                float gF = sampleGlyph(fIdx, uvF);\n\n                // Smooth reveal from front center outward during boot\n                float rev = smoothstep(1.0 - qFrontW.z - 0.16, 1.0 - qFrontW.z + 0.14, boot * 1.18);\n                float limbFade = smoothstep(0.02, 0.30, qFrontW.z);\n                float hot = smoothstep(0.58, 0.94, fLum);\n\n                vec3 fCol = mix(COL_STEEL, activeLt, 0.30 + hot * 0.56);\n                fCol = mix(fCol, COL_SPEC, hot * 0.44 + fDiff * 0.12);\n\n                // Subtle glass drop glow behind hot foreground glyphs only\n                float gHalo = exp(-dot(localF, localF) * 2.8) * hot * limbFade * rev * 0.16;\n                orbCol += activeCol * gHalo;\n                orbCol += fCol * gF * rev * limbFade * (0.34 + 0.66 * fLum) * (0.58 + 0.42 * qFrontW.z);\n            }\n        }\n\n        // 4) Curved physical studio softbox reflections (unmistakable glass 3D form)\n        vec3 reflW = reflect(rd, nW);\n        float dBox = sdRoundBox(reflW.xy - vec2(-0.34, 0.48), vec2(0.28, 0.13), 0.09);\n        float softbox = (1.0 - smoothstep(-0.04, 0.16, dBox)) * smoothstep(-0.2, 0.45, reflW.z);\n        float dBoxCrisp = sdRoundBox(reflW.xy - vec2(-0.35, 0.50), vec2(0.16, 0.055), 0.045);\n        float specCrisp = (1.0 - smoothstep(-0.02, 0.08, dBoxCrisp)) * smoothstep(0.0, 0.55, reflW.z);\n        // Secondary curved rim reflection along lower-right horizon\n        float rimBounce = smoothstep(0.45, 0.96, dot(reflW, normalize(vec3(0.72, -0.50, -0.18)))) * omv;\n        orbCol += COL_SPEC * (softbox * 0.14 + specCrisp * 0.24);\n        orbCol += mix(COL_SILVER, activeLt, 0.45) * rimBounce * 0.20;\n\n        // Luminous Fresnel glass rim + razor-thin beveled edge\n        orbCol += mix(activeCol, activeLt, 0.60) * fres * (0.54 + 0.18 * prog + 0.16 * sin(doneT * PI)) * boot;\n        float rimHair = 1.0 - smoothstep(-edgeAA * 0.4, edgeAA * 0.9, abs(edgeDist + edgeAA * 0.6));\n        orbCol += mix(COL_SILVER, activeLt, 0.64) * rimHair * (0.28 + 0.22 * emitStrength);\n\n        over(outCol, clamp(orbCol, 0.0, 1.0), sphereMask);\n    }\n\n    // -----------------------------------------------------------------\n    // 4. CALM SCULPTED GRAPHITE LOADING BAR (SMIN + SILK FILL RAIL)\n    // -----------------------------------------------------------------\n    vec2 bp = p - u_barGeo.xy;\n    float barHW = max(u_barGeo.z, 60.0);\n    float barHH = max(u_barGeo.w, 10.0);\n    float podR = barHH * 1.48;\n    float dBar = sdBarChassis(bp, barHW, barHH, podR);\n\n    if (dBar < 34.0) {\n        // Grounded directional drop shadow beneath the sculpted bar\n        float dBarSh = sdBarChassis(bp - vec2(0.0, 10.0), barHW, barHH, podR);\n        float shAlpha = (1.0 - smoothstep(-4.0, 26.0, dBarSh)) * 0.46 * boot;\n        over(outCol, COL_SHADOW, shAlpha);\n\n        // Ambient bounce under the chassis when the orb completes\n        if (doneT > 0.01) {\n            float dGlow = exp(-max(dBar, 0.0) * 0.07) * sin(doneT * PI) * 0.20;\n            over(outCol, COL_SAGE, dGlow);\n        }\n\n        float barMask = (1.0 - smoothstep(-0.75, 0.75, dBar)) * boot;\n        if (barMask > 0.002) {\n            // Smooth vertical anodized graphite body gradient\n            float gyN = clamp((bp.y + podR) / max(podR * 2.0, 1.0), 0.0, 1.0);\n            vec3 bodyCol = mix(COL_BODY_HI, COL_BODY_LO, gyN);\n            bodyCol += (hash21(gl_FragCoord.xy * 0.9) - 0.5) * 0.008;\n\n            // Subtle overhead specular sheen sweeping across the machined face\n            float sweepX = (reduced > 0.5) ? 0.0 : (fract(t * 0.24) * 2.8 - 1.4) * barHW;\n            float dxS = (bp.x + bp.y * 0.8 - sweepX) / max(barHW * 0.45, 1.0);\n            float faceSheen = exp(-(dxS * dxS)) * (0.045 + 0.045 * sin(doneT * PI));\n            bodyCol += mix(COL_SILVER, activeLt, 0.45) * faceSheen;\n\n            over(outCol, bodyCol, barMask);\n\n            // Exact analytical 1px outer bevel catch-light via central difference\n            vec2 eps = vec2(0.85, 0.0);\n            float gx = sdBarChassis(bp + eps.xy, barHW, barHH, podR) - sdBarChassis(bp - eps.xy, barHW, barHH, podR);\n            float gy = sdBarChassis(bp + eps.yx, barHW, barHH, podR) - sdBarChassis(bp - eps.yx, barHW, barHH, podR);\n            vec2 bn = normalize(vec2(gx, gy) + vec2(1e-5, 0.0));\n            float rimLight = clamp(dot(bn, normalize(vec2(-0.46, -0.88))) * 0.5 + 0.5, 0.0, 1.0);\n            float bevelMask = (1.0 - smoothstep(-0.35, 1.15, abs(dBar + 0.65))) * barMask;\n            vec3 bevelCol = mix(COL_STEEL * 0.65, mix(COL_SPEC, activeLt, 0.45), rimLight);\n            over(outCol, bevelCol, bevelMask * (0.34 + 0.30 * rimLight + 0.22 * sageMix));\n\n            // Recessed circular socket wells inside left & right protruding pods\n            float sockR = podR * 0.72;\n            float dWellL = length(bp - vec2(-barHW, 0.0)) - sockR;\n            float dWellR = length(bp - vec2( barHW, 0.0)) - sockR;\n            float wellMaskL = (1.0 - smoothstep(-0.7, 0.7, dWellL)) * barMask;\n            float wellMaskR = (1.0 - smoothstep(-0.7, 0.7, dWellR)) * barMask;\n            over(outCol, COL_WELL, wellMaskL);\n            over(outCol, mix(COL_WELL, COL_SAGE * 0.22, sageMix * 0.90), wellMaskR);\n\n            // Crisp inner socket rim highlights\n            float sRimL = (1.0 - smoothstep(-0.3, 0.9, abs(dWellL))) * barMask;\n            float sRimR = (1.0 - smoothstep(-0.3, 0.9, abs(dWellR))) * barMask;\n            over(outCol, mix(COL_STEEL, activeLt, 0.35), sRimL * 0.28);\n            over(outCol, mix(COL_STEEL, COL_SAGE_LT, sageMix), sRimR * (0.28 + 0.42 * sageMix));\n\n            // Continuous milled silk progress rail between left and right sockets\n            float railPad = podR * 1.15 + 6.0;\n            float railL = -barHW + railPad;\n            float railR =  barHW - railPad;\n            float railHW = max((railR - railL) * 0.5, 10.0);\n            float railHH = max(barHH * 0.30, 3.2);\n            float dTrack = sdRoundBox(bp, vec2(railHW, railHH), railHH);\n            float trackMask = (1.0 - smoothstep(-0.6, 0.6, dTrack)) * barMask;\n            over(outCol, COL_WELL, trackMask * 0.98);\n\n            // Hairline inner bottom lip under rail slot\n            float dTrackLip = abs(sdRoundBox(bp - vec2(0.0, 0.8), vec2(railHW, railHH), railHH)) - 0.55;\n            over(outCol, COL_STEEL, (1.0 - smoothstep(-0.4, 0.8, dTrackLip)) * smoothstep(-1.0, railHH, bp.y) * barMask * 0.16);\n\n            // Smooth silk progress fill bar with leading-edge caustic spark\n            if (prog > 0.004 && trackMask > 0.002) {\n                float fillEndX = mix(railL, railR, prog);\n                float fillLen = max((fillEndX - railL) * 0.5, 0.5);\n                float fillCx = railL + fillLen;\n                float fillHH = max(railHH - 0.8, 2.0);\n                float dFill = sdRoundBox(bp - vec2(fillCx, 0.0), vec2(fillLen, fillHH), fillHH);\n                float fillMask = (1.0 - smoothstep(-0.6, 0.6, dFill)) * trackMask;\n                float progT = clamp((bp.x - railL) / max(fillEndX - railL, 1.0), 0.0, 1.0);\n                vec3 fillCol = mix(activeCol * 0.72, activeLt, progT * 0.70 + 0.12);\n                over(outCol, fillCol, fillMask);\n\n                // Soft luminous head gliding at the leading edge of the fill\n                float headDx = (bp.x - fillEndX) / 14.0;\n                float headGlow = exp(-(headDx * headDx)) * (1.0 - sageMix * 0.55);\n                over(outCol, mix(activeLt, COL_SPEC, 0.55), headGlow * fillMask * 0.68);\n            }\n        }\n    }\n\n    // Premultiplied fade output for crisp composite over live app DOM\n    gl_FragColor = vec4(clamp(outCol.rgb, 0.0, 1.0) * fade, outCol.a * fade);\n}";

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

function renderAsciiOrbLoaderCanvas2D(ctx, w, h, u) {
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
            const orbX = L.orbX;
            const orbY = L.orbY;
            const orbR = L.orbR;
            const sageMix = Math.max(0, Math.min(1, (u.doneT - 0.05) / 0.6));

            let accentHex = '#c8d0dd';
            let accentSoft = 'rgba(200,208,221,0.28)';
            if (u.accent === 'sage' || sageMix > 0.45) {
                accentHex = '#62bd8a';
                accentSoft = 'rgba(98,189,138,0.28)';
            } else if (u.accent === 'crimson') {
                accentHex = '#c95c68';
                accentSoft = 'rgba(201,92,104,0.28)';
            }

            // Anodized slate backdrop
            ctx.globalAlpha = fade;
            const bg = ctx.createRadialGradient(vw * 0.34, vh * 0.24, 16, vw * 0.5, vh * 0.5, Math.max(vw, vh) * 0.85);
            bg.addColorStop(0, '#191c23');
            bg.addColorStop(1, '#0b0d10');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, vw, vh);

            // Soft optical corona behind the orb
            const corona = ctx.createRadialGradient(orbX, orbY, orbR * 0.65, orbX, orbY, orbR * 1.95);
            corona.addColorStop(0, accentSoft);
            corona.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.globalAlpha = fade * (0.45 + 0.35 * u.progress) * u.boot;
            ctx.fillStyle = corona;
            ctx.beginPath();
            ctx.arc(orbX, orbY, orbR * 1.95, 0, Math.PI * 2);
            ctx.fill();

            // Smooth smoked-obsidian 3D sphere body
            ctx.globalAlpha = fade * u.boot;
            const sR = orbR * (0.85 + 0.15 * u.boot);
            const sp = ctx.createRadialGradient(orbX - sR * 0.34, orbY - sR * 0.36, sR * 0.08, orbX, orbY, sR);
            sp.addColorStop(0, '#2c323d');
            sp.addColorStop(0.6, '#12151c');
            sp.addColorStop(1, '#07090d');
            ctx.fillStyle = sp;
            ctx.beginPath();
            ctx.arc(orbX, orbY, sR, 0, Math.PI * 2);
            ctx.fill();

            // True 3D rotating Spherical Fibonacci ASCII orb (back shell -> inner core -> front shell)
            ctx.save();
            ctx.beginPath();
            ctx.arc(orbX, orbY, sR * 0.98, 0, Math.PI * 2);
            ctx.clip();

            const mx = u.mouseX || 0;
            const my = u.mouseY || 0;
            const yaw = u.time * (0.38 + 0.14 * u.progress) + mx * 0.85;
            const pitch = 0.24 + Math.sin(u.time * 0.42) * 0.13 - my * 0.58;
            const cyR = Math.cos(yaw), syR = Math.sin(yaw);
            const cxR = Math.cos(pitch), sxR = Math.sin(pitch);
            const camD = 3.55;
            const N = orbR < 95 ? 104 : 148;
            const GOLDEN = Math.PI * (3 - Math.sqrt(5));
            const frontRamp = ['.', ':', '-', '+', '=', 'x', 'o', '*'];
            const backRamp = ['.', ':', '-', '+'];

            const pts = [];
            for (let i = 0; i < N; i++) {
                const oy = 1 - ((2 * i + 1) / N);
                const rr = Math.sqrt(Math.max(0, 1 - oy * oy));
                const th = i * GOLDEN;
                const ox = Math.cos(th) * rr;
                const oz = Math.sin(th) * rr;
                // Rotate Rx(pitch) then Ry(yaw)
                const y1 = cxR * oy - sxR * oz;
                const z1 = sxR * oy + cxR * oz;
                const wx = cyR * ox + syR * z1;
                const wy = y1;
                const wz = -syR * ox + cyR * z1;
                pts.push({ ox, oy, oz, wx, wy, wz });
            }
            pts.sort((a, b) => a.wz - b.wz);

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const baseFont = Math.max(9, Math.round(sR * 0.135));
            ctx.font = '600 ' + baseFont + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

            const drawShell = (isFront) => {
                for (let i = 0; i < pts.length; i++) {
                    const pt = pts[i];
                    if (isFront ? pt.wz <= 0.02 : pt.wz >= -0.02) continue;
                    const persp = (camD - 1.0) / Math.max(0.8, camD - pt.wz);
                    const px = orbX + pt.wx * sR * persp;
                    const py = orbY - pt.wy * sR * persp;
                    const wave = (Math.sin(pt.ox * 2.4 + pt.oy * 2.1 + pt.oz * 1.6 - u.time * 1.05) * 0.5 + 0.5);
                    const diff = Math.max(0, -pt.wx * 0.46 + pt.wy * 0.58 + pt.wz * 0.67);
                    const lum = Math.max(0, Math.min(1, wave * 0.56 + diff * 0.30 + u.progress * 0.10));
                    ctx.save();
                    ctx.translate(px, py);
                    // Foreshorten glyph along local surface curvature toward the horizon
                    const sx = (0.28 + 0.72 * Math.sqrt(Math.max(0, 1 - pt.wx * pt.wx))) * persp;
                    const sy = (0.28 + 0.72 * Math.sqrt(Math.max(0, 1 - pt.wy * pt.wy))) * persp;
                    ctx.scale(sx, sy);
                    ctx.fillStyle = accentHex;
                    if (isFront) {
                        const idx = Math.min(frontRamp.length - 1, Math.floor(lum * frontRamp.length));
                        ctx.globalAlpha = fade * u.boot * (0.26 + 0.70 * lum) * (0.40 + 0.60 * pt.wz);
                        ctx.fillText(frontRamp[idx], 0, 0);
                    } else {
                        const idx = Math.min(backRamp.length - 1, Math.floor(lum * backRamp.length));
                        ctx.globalAlpha = fade * u.boot * 0.20 * (-pt.wz);
                        ctx.fillText(backRamp[idx], 0, 0);
                    }
                    ctx.restore();
                }
            };

            drawShell(false);

            // Soft glowing 3D inner core seated between back & front shells
            const coreG = ctx.createRadialGradient(orbX, orbY, sR * 0.05, orbX, orbY, sR * 0.62);
            coreG.addColorStop(0, accentSoft);
            coreG.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.globalAlpha = fade * (0.65 + 0.35 * u.progress) * u.boot;
            ctx.fillStyle = coreG;
            ctx.beginPath();
            ctx.arc(orbX, orbY, sR * 0.62, 0, Math.PI * 2);
            ctx.fill();

            drawShell(true);
            ctx.restore();

            // Soft curved studio softbox reflection + rim highlight
            const sheen = ctx.createRadialGradient(orbX - sR * 0.34, orbY - sR * 0.42, 2, orbX - sR * 0.34, orbY - sR * 0.42, sR * 0.52);
            sheen.addColorStop(0, 'rgba(242,245,250,0.28)');
            sheen.addColorStop(1, 'rgba(242,245,250,0)');
            ctx.globalAlpha = fade;
            ctx.fillStyle = sheen;
            ctx.beginPath();
            ctx.arc(orbX, orbY, sR, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = accentSoft;
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.arc(orbX, orbY, sR, 0, Math.PI * 2);
            ctx.stroke();

            // Grounded contact shadow below orb
            ctx.save();
            ctx.translate(orbX, orbY + orbR * 1.20);
            ctx.scale(0.82, 0.11);
            const shG = ctx.createRadialGradient(0, 0, 2, 0, 0, orbR);
            shG.addColorStop(0, 'rgba(0,0,0,0.45)');
            shG.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = shG;
            ctx.beginPath();
            ctx.arc(0, 0, orbR, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // Sculpted Graphite loading bar with protruding left/right pods
            const { barX, barY, barHW, barHH } = L;
            const podR = barHH * 1.48;
            ctx.globalAlpha = fade * u.boot;

            const fillRoundRect = (cx, cy, hw, hh, r, color) => {
                ctx.fillStyle = color;
                const x = cx - hw, y = cy - hh, rw = hw * 2, rh = hh * 2;
                const rr = Math.min(r, rw * 0.5, rh * 0.5);
                ctx.beginPath();
                ctx.moveTo(x + rr, y);
                ctx.arcTo(x + rw, y, x + rw, y + rh, rr);
                ctx.arcTo(x + rw, y + rh, x, y + rh, rr);
                ctx.arcTo(x, y + rh, x, y, rr);
                ctx.arcTo(x, y, x + rw, y, rr);
                ctx.closePath();
                ctx.fill();
            };

            const bodyGrad = ctx.createLinearGradient(0, barY - podR, 0, barY + podR);
            bodyGrad.addColorStop(0, '#30343c');
            bodyGrad.addColorStop(1, '#1d2026');
            fillRoundRect(barX, barY, barHW, barHH, barHH, bodyGrad);
            ctx.fillStyle = bodyGrad;
            ctx.beginPath();
            ctx.arc(barX - barHW, barY, podR, 0, Math.PI * 2);
            ctx.arc(barX + barHW, barY, podR, 0, Math.PI * 2);
            ctx.fill();

            // Recessed pod sockets
            ctx.fillStyle = '#111318';
            ctx.beginPath();
            ctx.arc(barX - barHW, barY, podR * 0.72, 0, Math.PI * 2);
            ctx.arc(barX + barHW, barY, podR * 0.72, 0, Math.PI * 2);
            ctx.fill();

            // Silk progress rail
            const railPad = podR * 1.15 + 6;
            const railL = barX - barHW + railPad;
            const railR = barX + barHW - railPad;
            const railHH = Math.max(barHH * 0.30, 3.2);
            fillRoundRect(barX, barY, Math.max(10, (railR - railL) * 0.5), railHH, railHH, '#111318');
            if (u.progress > 0.004) {
                const fillEndX = railL + (railR - railL) * u.progress;
                const fillHW = Math.max(0.5, (fillEndX - railL) * 0.5);
                fillRoundRect(railL + fillHW, barY, fillHW, Math.max(2, railHH - 0.8), Math.max(2, railHH - 0.8), accentHex);
            }

            ctx.restore();
        }

class WebGLAsciiOrbLoader {
            constructor(options = {}) {
                this.target = options.target || document.body;
                this.accent = this._normalizeAccent(options.accent || 'silver');
                this.minDuration = Math.max(2000, Number(options.minDuration) || 2000);
                this.duration = Math.max(this.minDuration, Number(options.duration) || 2400);
                this.autoRun = options.autoRun !== undefined ? Boolean(options.autoRun) : true;
                this.autoDismiss = options.autoDismiss !== undefined ? Boolean(options.autoDismiss) : true;
                this.holdAfterDone = options.holdAfterDone !== undefined ? Math.max(240, Number(options.holdAfterDone)) : 520;
                this.maxDpr = typeof options.maxDpr === 'number' ? options.maxDpr : 1.75;
                this.onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
                this.onComplete = typeof options.onComplete === 'function' ? options.onComplete : null;
                this.phases = Array.isArray(options.phases) && options.phases.length > 0 ? options.phases : [
                    'INITIALIZING CORE',
                    'SYNCING SHADERS',
                    'CALIBRATING OPTICS',
                    'READY'
                ];

                this.dpr = 1;
                this.layout = { vw: 800, vh: 600, orbX: 400, orbY: 249, orbR: 112, barX: 400, barY: 452, barHW: 170, barHH: 15 };

                // Animation state
                this.active = false;
                this.phaseState = 'idle'; // 'idle' | 'loading' | 'finishing' | 'fading'
                this.time = 0;
                this.boot = 0;
                this.progress = 0;
                this.targetProgress = 0;
                this.manualProgress = 0;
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
                if (document.getElementById('wao-loader-styles')) return;
                const style = document.createElement('style');
                style.id = 'wao-loader-styles';
                style.textContent = [
                    '.wao-overlay {',
                    '  position: fixed; inset: 0; z-index: 9999;',
                    '  display: none; pointer-events: none;',
                    '  overflow: hidden; user-select: none;',
                    '  font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif;',
                    '  -webkit-font-smoothing: antialiased;',
                    '}',
                    '.wao-overlay.wao-active { display: block; pointer-events: auto; }',
                    '.wao-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }',
                    '.wao-hud {',
                    '  position: absolute; pointer-events: none;',
                    '  display: flex; align-items: baseline; justify-content: space-between; gap: 12px;',
                    '  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;',
                    '  color: #cbd2dd; transition: opacity 0.25s ease;',
                    '}',
                    '.wao-phase {',
                    '  font-size: 10.5px; font-weight: 500; letter-spacing: 0.14em;',
                    '  text-transform: uppercase; color: rgba(214, 220, 232, 0.72);',
                    '  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;',
                    '}',
                    '.wao-pct-wrap {',
                    '  display: inline-flex; align-items: baseline; gap: 1px;',
                    '  font-variant-numeric: tabular-nums; flex-shrink: 0;',
                    '}',
                    '.wao-pct {',
                    '  font-size: 12px; font-weight: 600; letter-spacing: 0.04em;',
                    '  color: rgba(238, 242, 248, 0.90);',
                    '}',
                    '.wao-pct-sym { font-size: 9.5px; color: rgba(180, 188, 204, 0.62); }',
                    '.wao-pod-left, .wao-pod-right {',
                    '  position: absolute; pointer-events: none;',
                    '  display: flex; align-items: center; justify-content: center;',
                    '  transform: translate(-50%, -50%);',
                    '  transition: opacity 0.2s ease;',
                    '}',
                    '.wao-pip {',
                    '  width: 6px; height: 6px; border-radius: 999px;',
                    '  background: var(--wao-accent, #c8d0dd);',
                    '  box-shadow: 0 0 8px var(--wao-accent, #c8d0dd);',
                    '  animation: waoPulse 1.6s ease-in-out infinite;',
                    '}',
                    '@keyframes waoPulse {',
                    '  0%, 100% { transform: scale(0.86); opacity: 0.65; }',
                    '  50% { transform: scale(1.12); opacity: 1.0; }',
                    '}',
                    '.wao-overlay.wao-done .wao-pip {',
                    '  background: #62bd8a; box-shadow: 0 0 10px rgba(98,189,138,0.85);',
                    '  animation: none; transform: scale(1); opacity: 1;',
                    '}',
                    '.wao-spinner {',
                    '  width: 11px; height: 11px; border-radius: 999px;',
                    '  border: 1.5px solid rgba(203,210,221,0.18);',
                    '  border-top-color: var(--wao-accent, #c8d0dd);',
                    '  animation: waoSpin 1.15s linear infinite;',
                    '  transition: opacity 0.22s ease, transform 0.22s ease;',
                    '}',
                    '@keyframes waoSpin { to { transform: rotate(360deg); } }',
                    '.wao-overlay.wao-done .wao-spinner { opacity: 0; transform: scale(0.5); }',
                    '.wao-check {',
                    '  position: absolute; width: 13px; height: 13px;',
                    '  stroke: #b9ebd0; stroke-width: 2.3; stroke-linecap: round; stroke-linejoin: round;',
                    '  fill: none;',
                    '}',
                    '.wao-check path {',
                    '  stroke-dasharray: 20; stroke-dashoffset: 20;',
                    '  transition: stroke-dashoffset 0.42s cubic-bezier(0.22, 1, 0.36, 1);',
                    '}',
                    '.wao-overlay.wao-done .wao-check path { stroke-dashoffset: 0; }',
                    '@media (prefers-reduced-motion: reduce) {',
                    '  .wao-pip, .wao-spinner { animation: none; }',
                    '}'
                ].join('\n');
                document.head.appendChild(style);
            }

            _mountDOM() {
                this.overlay = document.createElement('div');
                this.overlay.className = 'wao-overlay';
                this.overlay.setAttribute('role', 'status');
                this.overlay.setAttribute('aria-live', 'polite');
                this.overlay.setAttribute('aria-label', 'Loading application');

                this.canvas = document.createElement('canvas');
                this.canvas.className = 'wao-canvas';
                this.canvas.setAttribute('aria-hidden', 'true');
                this.overlay.appendChild(this.canvas);

                this.hudEl = document.createElement('div');
                this.hudEl.className = 'wao-hud';
                this.phaseEl = document.createElement('span');
                this.phaseEl.className = 'wao-phase';
                this.phaseEl.textContent = this.phases[0];

                const pctWrap = document.createElement('span');
                pctWrap.className = 'wao-pct-wrap';
                this.pctEl = document.createElement('span');
                this.pctEl.className = 'wao-pct';
                this.pctEl.textContent = '00';
                const pctSym = document.createElement('span');
                pctSym.className = 'wao-pct-sym';
                pctSym.textContent = '%';
                pctWrap.appendChild(this.pctEl);
                pctWrap.appendChild(pctSym);

                this.hudEl.appendChild(this.phaseEl);
                this.hudEl.appendChild(pctWrap);
                this.overlay.appendChild(this.hudEl);

                // Left protruding status pip pod
                this.podLeftEl = document.createElement('div');
                this.podLeftEl.className = 'wao-pod-left';
                const pip = document.createElement('span');
                pip.className = 'wao-pip';
                this.podLeftEl.appendChild(pip);
                this.overlay.appendChild(this.podLeftEl);

                // Right protruding spinner -> draw-on sage checkmark pod
                this.podRightEl = document.createElement('div');
                this.podRightEl.className = 'wao-pod-right';
                const spinner = document.createElement('span');
                spinner.className = 'wao-spinner';
                this.podRightEl.appendChild(spinner);

                const checkSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                checkSvg.setAttribute('viewBox', '0 0 16 16');
                checkSvg.setAttribute('class', 'wao-check');
                checkSvg.setAttribute('aria-hidden', 'true');
                const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                path.setAttribute('d', 'M3.2 8.4L6.5 11.6L12.8 4.8');
                checkSvg.appendChild(path);
                this.podRightEl.appendChild(checkSvg);
                this.overlay.appendChild(this.podRightEl);

                const pal = this._accentPalette(this.accent);
                this.overlay.style.setProperty('--wao-accent', pal.css);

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
                        u_atlas:    gl.getUniformLocation(program, 'u_atlas'),
                        u_vp:       gl.getUniformLocation(program, 'u_vp'),
                        u_dpr:      gl.getUniformLocation(program, 'u_dpr'),
                        u_time:     gl.getUniformLocation(program, 'u_time'),
                        u_boot:     gl.getUniformLocation(program, 'u_boot'),
                        u_progress: gl.getUniformLocation(program, 'u_progress'),
                        u_doneT:    gl.getUniformLocation(program, 'u_doneT'),
                        u_fade:     gl.getUniformLocation(program, 'u_fade'),
                        u_mouse:    gl.getUniformLocation(program, 'u_mouse'),
                        u_accent:   gl.getUniformLocation(program, 'u_accent'),
                        u_accentLt: gl.getUniformLocation(program, 'u_accentLt'),
                        u_orbGeo:   gl.getUniformLocation(program, 'u_orbGeo'),
                        u_barGeo:   gl.getUniformLocation(program, 'u_barGeo'),
                        u_reduced:  gl.getUniformLocation(program, 'u_reduced')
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
                fresh.className = 'wao-canvas';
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
                const orbR = Math.round(Math.max(72, Math.min(136, Math.min(vw * 0.24, vh * 0.215))));
                const orbX = vw * 0.5;
                const orbY = Math.round(Math.max(orbR + 28, vh * 0.415));
                const barHW = Math.round(Math.max(116, Math.min(206, vw * 0.34)));
                const barHH = Math.round(Math.max(13, Math.min(17, vh * 0.023)));
                const barX = vw * 0.5;
                const barY = Math.round(Math.min(vh - 64, orbY + orbR * 1.48 + 38));
                return { vw, vh, orbX, orbY, orbR, barX, barY, barHW, barHH };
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

                // Keep DOM pods & HUD locked precisely to shader geometry
                const { barX, barY, barHW, barHH } = this.layout;
                const podR = barHH * 1.48;
                const podSize = Math.round(podR * 2);

                this.podLeftEl.style.left = (barX - barHW) + 'px';
                this.podLeftEl.style.top = barY + 'px';
                this.podLeftEl.style.width = podSize + 'px';
                this.podLeftEl.style.height = podSize + 'px';

                this.podRightEl.style.left = (barX + barHW) + 'px';
                this.podRightEl.style.top = barY + 'px';
                this.podRightEl.style.width = podSize + 'px';
                this.podRightEl.style.height = podSize + 'px';

                this.hudEl.style.left = (barX - barHW + 4) + 'px';
                this.hudEl.style.width = Math.max(120, barHW * 2 - 8) + 'px';
                this.hudEl.style.top = Math.round(barY - podR - 24) + 'px';

                if (this.active) this._renderFrame();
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

                const hudOpacity = String(Math.max(0, Math.min(1, this.fade * this.boot)));
                this.hudEl.style.opacity = hudOpacity;
                this.podLeftEl.style.opacity = hudOpacity;
                this.podRightEl.style.opacity = hudOpacity;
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
                    this.overlay.style.setProperty('--wao-accent', this._accentPalette(this.accent).css);
                }
                if (options.minDuration !== undefined) {
                    this.minDuration = Math.max(2000, Number(options.minDuration) || 2000);
                }
                if (options.duration !== undefined) {
                    this.duration = Math.max(this.minDuration, Number(options.duration) || 2400);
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
                this.doneT = 0;
                this.fade = this.reducedMotion ? 1.0 : 0.0;
                this.finishRequested = false;
                this.runStartMs = performance.now();
                this.finishStartMs = 0;
                this.fadeStartMs = 0;

                this.overlay.classList.remove('wao-done');
                this.overlay.classList.add('wao-active');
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
                    // Rapid, calm intro awaken
                    this.boot = this.reducedMotion ? 1.0 : Math.min(1.0, elapsedMs / 460);
                    this.fade = this.reducedMotion ? 1.0 : Math.min(1.0, elapsedMs / 240);

                    if (this.autoRun) {
                        const rawT = Math.min(1.0, elapsedMs / this.duration);
                        // Gentle ease-out progression that feels organic, never twitchy
                        const eased = 1.0 - Math.pow(1.0 - rawT, 1.85);
                        this.targetProgress = Math.max(this.manualProgress, eased);
                    } else {
                        this.targetProgress = this.manualProgress;
                    }

                    const pLerp = Math.min(1, dt * 8.0);
                    this.progress += (this.targetProgress - this.progress) * pLerp;

                    // Lock completion strictly until BOTH progress ~ 1 AND >= minDuration (2000ms)
                    const minMet = elapsedMs >= this.minDuration;
                    const readyToFinish = (this.autoRun && elapsedMs >= this.duration && minMet)
                        || (!this.autoRun && this.finishRequested && minMet);

                    if (readyToFinish && this.progress >= 0.96) {
                        this.progress = 1.0;
                        this.phaseState = 'finishing';
                        this.finishStartMs = now;
                        this.overlay.classList.add('wao-done');
                        if (this.onProgress) this.onProgress(1.0);
                    } else if (this.autoRun && minMet && elapsedMs >= this.duration) {
                        this.targetProgress = 1.0;
                        this.progress = 1.0;
                        this.phaseState = 'finishing';
                        this.finishStartMs = now;
                        this.overlay.classList.add('wao-done');
                        if (this.onProgress) this.onProgress(1.0);
                    }
                } else if (this.phaseState === 'finishing') {
                    this.boot = 1.0;
                    this.progress = 1.0;
                    this.fade = 1.0;
                    const fElapsed = now - this.finishStartMs;
                    this.doneT = Math.min(1.0, fElapsed / 460);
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
                        this.overlay.classList.remove('wao-active');
                        this.overlay.classList.remove('wao-done');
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
                const { orbX, orbY, orbR, barX, barY, barHW, barHH } = this.layout;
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
                    gl.uniform1f(L.u_doneT, this.doneT);
                    gl.uniform1f(L.u_fade, this.fade);
                    gl.uniform2f(L.u_mouse, this.mouseX, this.mouseY);
                    gl.uniform3f(L.u_accent, pal.base[0], pal.base[1], pal.base[2]);
                    gl.uniform3f(L.u_accentLt, pal.light[0], pal.light[1], pal.light[2]);
                    gl.uniform3f(L.u_orbGeo, orbX, orbY, orbR);
                    gl.uniform4f(L.u_barGeo, barX, barY, barHW, barHH);
                    gl.uniform1f(L.u_reduced, this.reducedMotion ? 1.0 : 0.0);
                    gl.drawArrays(gl.TRIANGLES, 0, 6);
                } else if (this.ctx2d) {
                    renderAsciiOrbLoaderCanvas2D(this.ctx2d, this.canvas.width, this.canvas.height, {
                        dpr: this.dpr,
                        time: this.time,
                        boot: this.boot,
                        progress: this.progress,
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

if (typeof window !== "undefined") window.WebGLAsciiOrbLoader = WebGLAsciiOrbLoader;
})();
