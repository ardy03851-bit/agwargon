/* AGwargon scope wrapper */
(function(){
/**
 * WebGLAsciiTransition — Complete Standalone Fullscreen Effect
 * Sculpted Graphite Direct-WebGL + 7-bit ASCII fullscreen transition
 * engine with 3 sweep modes (diagonal | aperture | shutter), anodized
 * debossed topographic contour background w/ aligned micro-dot lattice,
 * procedural 32-glyph 1024x64 ASCII halftone atlas, macro parallax layer,
 * 1px analytical bevel seam, optional hold telemetry label, async
 * cover()/reveal() hooks, reduced-motion fade, and Canvas 2D fallback.
 * Zero external assets or studio dependencies.
 *
 * Usage:
 *   const transition = new WebGLAsciiTransition({
 *     mode: "diagonal",          // "diagonal" | "aperture" | "shutter"
 *     accent: "silver",          // "silver" | "sage" | "crimson"
 *     inDuration: 920,
 *     holdDuration: 380,
 *     outDuration: 880,
 *     cellSize: 16,
 *     label: "SYNCING VIEW",     // pass "" to hide hold HUD readout
 *     onCover: () => swapView(), // runs at 100% opaque coverage
 *     onComplete: () => {}
 *   });
 *
 *   // One-shot trigger (optionally from a click point):
 *   transition.play({ mode: "aperture", originX: e.clientX, originY: e.clientY });
 *
 *   // Or manual two-step async route/data swap:
 *   await transition.cover({ label: "LOADING" });
 *   await loadRoute();
 *   await transition.reveal();
 */

const VERTEX_SHADER_SOURCE = "attribute vec2 a_position;\nvoid main() {\n    gl_Position = vec4(a_position, 0.0, 1.0);\n}";

const FRAGMENT_SHADER_SOURCE = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n\nuniform sampler2D u_atlas;      // Procedural 32-glyph ASCII atlas (1024x64)\nuniform vec2  u_vp;             // Physical canvas size (px)\nuniform float u_dpr;            // Device pixel ratio\nuniform float u_time;           // Continuous clock (seconds)\nuniform float u_progress;       // Coverage: 0.0 clear -> 1.0 solid opaque\nuniform float u_dir;            // +1.0 covering IN, -1.0 revealing OUT\nuniform float u_mode;           // 0 diagonal, 1 aperture, 2 shutter\nuniform vec2  u_origin;         // Normalized origin (0..1, +Y down)\nuniform vec3  u_accent;         // Primary accent tint (silver / sage / crimson)\nuniform vec3  u_accentLt;       // Specular accent highlight\nuniform float u_holdPulse;      // 0..1 calm telemetry drift while covered\nuniform float u_cellSize;       // ASCII cell height in CSS px\nuniform float u_reduced;        // 1.0 calm strobe-free fade for reduced motion\n\nconst float PI = 3.14159265359;\n\n// Sculpted anodized slate-graphite palette\nconst vec3 COL_SHADOW   = vec3(0.012, 0.015, 0.022);\nconst vec3 COL_SLATE_LO = vec3(0.056, 0.064, 0.080);\nconst vec3 COL_SLATE_HI = vec3(0.140, 0.156, 0.188);\nconst vec3 COL_STEEL    = vec3(0.455, 0.486, 0.537);\nconst vec3 COL_SILVER   = vec3(0.770, 0.800, 0.850);\nconst vec3 COL_SPEC     = vec3(0.950, 0.962, 0.985);\n\n// Premultiplied Porter-Duff source-over composite\nvoid over(inout vec4 dst, vec3 col, float alpha) {\n    float a = clamp(alpha, 0.0, 1.0);\n    dst.rgb = clamp(col, 0.0, 1.0) * a + dst.rgb * (1.0 - a);\n    dst.a   = a + dst.a * (1.0 - a);\n}\n\n// Safe bounded 1D & 2D deterministic hashes (precision-safe)\nfloat hash11(float p) {\n    p = fract(p * 0.1031);\n    p *= p + 33.33;\n    p *= p + p;\n    return fract(p);\n}\n\nfloat hash21(vec2 p) {\n    vec3 p3 = fract(vec3(p.xyx) * 0.1031);\n    p3 += dot(p3, p3.yzx + 33.33);\n    return fract((p3.x + p3.y) * p3.z);\n}\n\n// Sample glyph 0..31 from the 1024x64 atlas (zero edge-clamp smearing)\nfloat sampleGlyph(float glyphIdx, vec2 localUV) {\n    if (localUV.x < 0.0 || localUV.x > 1.0 || localUV.y < 0.0 || localUV.y > 1.0) {\n        return 0.0;\n    }\n    vec2 safeUV = clamp(localUV, vec2(0.03, 0.02), vec2(0.97, 0.98));\n    float idx = floor(clamp(glyphIdx, 0.0, 31.0) + 0.001);\n    float u = (idx + safeUV.x) / 32.0;\n    return texture2D(u_atlas, vec2(u, safeUV.y)).a;\n}\n\n// Smooth sculptural topographic heightfield for debossed 1px contours\nfloat topoField(vec2 p, vec2 sz, float t) {\n    vec2 q = (p - 0.5 * sz) / max(min(sz.x, sz.y), 240.0);\n    float f = 0.0;\n    f += sin(q.x * 2.15 + q.y * 1.10 + t * 0.08) * 0.58;\n    f += cos(q.x * 1.25 - q.y * 2.05 - t * 0.06) * 0.48;\n    f += sin((q.x * 1.60 - q.y * 1.40) * 1.35 + sin(q.x * 2.30 + t * 0.05) * 0.65) * 0.34;\n    f += cos(length(q - vec2(-0.32, -0.22)) * 3.10 - t * 0.07) * 0.24;\n    return f;\n}\n\n// Compute signed wavefront distance in CSS px (d < 0 covered, d > 0 clear)\nfloat computeWaveField(vec2 p, vec2 sz, float cellW, out float edgeRowNoise) {\n    float prog = clamp(u_progress, 0.0, 1.0);\n    float env  = sin(prog * PI);\n    float rev  = 1.0 - prog;\n    float diagLen = max(length(sz), 1.0);\n    edgeRowNoise = 0.0;\n\n    if (u_mode < 0.5) {\n        // MODE 0: Monumental curved diagonal monolith with architectural slab steps\n        vec2 dirV = normalize(vec2(0.84, 0.54));\n        float maxProj = abs(sz.x * dirV.x) + abs(sz.y * dirV.y);\n        float proj = dot(p, dirV);\n        float perp = dot(p - 0.5 * sz, vec2(-dirV.y, dirV.x)) / diagLen;\n        float curve = (perp * perp) * 86.0 + sin(perp * 8.5 + u_time * 1.15) * 9.0 * env;\n        float slabIdx = floor(perp * 15.0);\n        float slabOff = (hash11(slabIdx + 3.17) - 0.5) * 46.0 * env;\n        edgeRowNoise = hash11(floor(dot(p, vec2(-dirV.y, dirV.x)) / max(cellW * 1.4, 14.0)) + 11.3);\n        float margin = 410.0;\n        if (u_dir >= 0.0) {\n            float front = mix(-margin, maxProj + margin, prog);\n            return (proj + curve + slabOff) - front;\n        } else {\n            float front = mix(-margin, maxProj + margin, rev);\n            return front - (proj - curve + slabOff);\n        }\n    } else if (u_mode < 1.5) {\n        // MODE 1: Colossal sculpted aperture portal expanding from origin\n        vec2 origPx = clamp(u_origin, vec2(0.0), vec2(1.0)) * sz;\n        float m0 = length(origPx);\n        float m1 = length(origPx - vec2(sz.x, 0.0));\n        float m2 = length(origPx - vec2(0.0, sz.y));\n        float m3 = length(origPx - sz);\n        float maxR = max(max(m0, m1), max(m2, m3));\n        vec2 dp = p - origPx;\n        float rLen = length(dp);\n        // Guard atan(0, 0) for strict GLSL ES 1.00 drivers\n        float ang = (rLen > 0.001) ? atan(dp.y, dp.x) : 0.0;\n        float lobe = (cos(ang * 4.0 + u_time * 0.45) * 14.0 + sin(ang * 8.0 - u_time * 0.8) * 5.0) * env;\n        float sector = floor(((ang + PI) / (2.0 * PI)) * 48.0);\n        edgeRowNoise = hash11(sector + 7.9);\n        float rad = rLen + lobe;\n        float margin = 370.0;\n        if (u_dir >= 0.0) {\n            float front = mix(-margin, maxR + margin, prog);\n            return rad - front;\n        } else {\n            float front = mix(-margin, maxR + margin, rev);\n            return front - rad;\n        }\n    } else {\n        // MODE 2: Twin machined horizontal shutters locking along central seam\n        float shear = (p.x - sz.x * 0.5) * 0.065;\n        float ySym  = abs((p.y + shear) - sz.y * 0.5);\n        float halfMax = sz.y * 0.5 + abs(sz.x * 0.035) + 32.0;\n        float colIdx = floor(p.x / max(cellW * 2.2, 22.0));\n        float tooth = (hash11(colIdx * 1.73 + 5.1) - 0.5) * 58.0 * env;\n        edgeRowNoise = hash11(colIdx + 19.4);\n        float margin = 370.0;\n        if (u_dir >= 0.0) {\n            float front = mix(halfMax + margin, -margin, prog);\n            return front - (ySym + tooth);\n        } else {\n            float front = mix(-margin, halfMax + margin, rev);\n            return front - (ySym - tooth);\n        }\n    }\n}\n\nvoid main() {\n    float prog = clamp(u_progress, 0.0, 1.0);\n    if (prog <= 0.0001) {\n        gl_FragColor = vec4(0.0);\n        return;\n    }\n\n    vec2  vpSafe = max(u_vp, vec2(1.0));\n    float dpr    = max(u_dpr, 1.0);\n    vec2  sz     = vpSafe / dpr;\n    vec2  p      = vec2(gl_FragCoord.x, vpSafe.y - gl_FragCoord.y) / dpr;\n    vec2  uv     = p / max(sz, vec2(1.0));\n    float aa     = 1.0 / dpr;\n    float t      = u_time;\n    float reduced = step(0.5, u_reduced);\n\n    float cellH = clamp(u_cellSize, 10.0, 28.0);\n    float cellW = cellH * 0.68;\n    vec2  cellSz = vec2(cellW, cellH);\n    float rowNoise = 0.0;\n    float d = (reduced > 0.5) ? -1000.0 : computeWaveField(p, sz, cellW, rowNoise);\n\n    vec4  outCol = vec4(0.0);\n    float dither = (hash21(gl_FragCoord.xy) - 0.5) / 255.0;\n    float activeEnv = sin(prog * PI);\n    float waveGate  = (reduced > 0.5) ? 0.0 : clamp(activeEnv * 1.45, 0.0, 1.0);\n\n    // -----------------------------------------------------------------\n    // 1. CAST DEPTH SHADOW & VEIL AHEAD OF WAVEFRONT (reads on any app)\n    // -----------------------------------------------------------------\n    if (waveGate > 0.01 && d > -2.0 && d < 320.0) {\n        float shadow = (1.0 - smoothstep(-1.0, 96.0, d)) * 0.44 * step(-1.0, d);\n        float preVeil = (1.0 - smoothstep(0.0, 260.0, d)) * 0.62 * waveGate;\n        over(outCol, COL_SHADOW, max(shadow, preVeil));\n    }\n\n    // -----------------------------------------------------------------\n    // 2. ANODIZED SLATE-GRAPHITE BACKGROUND + DEBOSSED CONTOUR RELIEF\n    // -----------------------------------------------------------------\n    float solidMask = (reduced > 0.5)\n        ? prog\n        : (1.0 - smoothstep(-aa * 0.75, aa * 0.85, d));\n    if (solidMask > 0.002) {\n        // Three-point architectural lighting rig + gentle edge vignette\n        float keyDist = length((uv - vec2(0.22, 0.14)) * vec2(1.0, 1.32));\n        float rimDist = length((uv - vec2(0.84, 0.88)) * vec2(0.95, 1.25));\n        float vig     = length((uv - vec2(0.50, 0.48)) * vec2(1.05, 1.28));\n        float keyLift = exp(-(keyDist * keyDist) * 1.65);\n        float rimLift = exp(-(rimDist * rimDist) * 2.15);\n\n        vec3 plateCol = mix(COL_SLATE_LO, COL_SLATE_HI, clamp(keyLift * 0.92 + (1.0 - uv.y) * 0.22, 0.0, 1.0));\n        plateCol += mix(COL_STEEL, u_accent, 0.72) * rimLift * (0.095 + 0.035 * u_holdPulse);\n        // Whisper-soft diagonal satin light shaft across upper-center slate\n        float shaft = (uv.x * 0.68 + uv.y * 0.32 - 0.42) * 3.1;\n        plateCol += mix(COL_SILVER, u_accentLt, 0.18) * exp(-(shaft * shaft)) * 0.028;\n        // Gentle corner vignette for composed cinematic depth\n        plateCol *= mix(1.0, 0.76, smoothstep(0.45, 1.18, vig));\n\n        // Shared plate coordinate so contours, dots & ticks move as one sheet\n        vec2 bgP = p - vec2(0.0, (1.0 - prog) * 16.0 * u_dir * (1.0 - reduced));\n        float bgTime = (reduced > 0.5) ? (t * 0.25) : t;\n\n        // Calm diagonal optical wash gliding across plates while covered\n        float scanBand = 0.0;\n        if (u_holdPulse > 0.005) {\n            float sPos = fract(bgTime * 0.20) * 1.5 - 0.25;\n            float sDist = ((uv.y * 0.80 + uv.x * 0.20) - sPos) * 5.8;\n            scanBand = exp(-(sDist * sDist)) * u_holdPulse;\n            plateCol += mix(COL_SILVER, u_accent, 0.45) * scanBand * 0.042;\n        }\n\n        // Smooth machined topographic iso-lines (constant 1px width)\n        float e0 = topoField(bgP, sz, bgTime);\n        float ex = topoField(bgP + vec2(2.0, 0.0), sz, bgTime);\n        float ey = topoField(bgP + vec2(0.0, 2.0), sz, bgTime);\n        vec2 g = vec2(ex - e0, ey - e0) * 0.5;\n        float gLen = max(length(g), 0.0001);\n        float cFreq = 5.4;\n        float distContour = abs(fract(e0 * cFreq + 0.5) - 0.5) / (cFreq * gLen);\n        float eCatch = e0 + dot(g, vec2(-1.1, -1.1));\n        float distCatch = abs(fract(eCatch * cFreq + 0.5) - 0.5) / (cFreq * gLen);\n        float cGroove = 1.0 - smoothstep(0.42, 1.35, distContour);\n        float cCatch  = 1.0 - smoothstep(0.42, 1.35, distCatch);\n        float waveLight = (reduced > 0.5) ? 0.0 : smoothstep(-260.0, 0.0, d) * waveGate;\n\n        plateCol -= vec3(0.024) * cGroove;\n        plateCol += mix(COL_SILVER, u_accentLt, 0.30) * cCatch * (0.095 + scanBand * 0.085 + waveLight * 0.14);\n\n        // Aligned 40px satin micro-dot lattice + 200px datum crosshairs\n        float dotPitch = 40.0;\n        vec2 dpCell = mod(bgP + dotPitch * 0.5, dotPitch) - dotPitch * 0.5;\n        float microDot = 1.0 - smoothstep(0.65, 1.35, length(dpCell));\n        float dotAlpha = 0.095 + scanBand * 0.09 + waveLight * 0.15 + keyLift * 0.04;\n        plateCol = mix(plateCol, mix(COL_SILVER, u_accentLt, 0.35), microDot * dotAlpha);\n\n        float majPitch = 200.0;\n        vec2 mpCell = mod(bgP + majPitch * 0.5, majPitch) - majPitch * 0.5;\n        float armH = step(abs(mpCell.x), 5.5) * (1.0 - smoothstep(0.42, 1.05, abs(mpCell.y)));\n        float armV = step(abs(mpCell.y), 5.5) * (1.0 - smoothstep(0.42, 1.05, abs(mpCell.x)));\n        float crossTick = max(armH, armV);\n        plateCol = mix(plateCol, mix(COL_STEEL, u_accentLt, 0.45), crossTick * (0.24 + u_holdPulse * 0.10 + waveLight * 0.16));\n\n        // Subtle recessed corner L-bracket framing (viewport registration)\n        float cInset = clamp(min(sz.x, sz.y) * 0.045, 18.0, 36.0);\n        vec2 cp = min(p, sz - p) - vec2(cInset);\n        float bArm = 18.0;\n        float bH = step(-0.5, cp.x) * step(cp.x, bArm) * (1.0 - smoothstep(0.42, 1.15, abs(cp.y)));\n        float bV = step(-0.5, cp.y) * step(cp.y, bArm) * (1.0 - smoothstep(0.42, 1.15, abs(cp.x)));\n        float cornerMark = max(bH, bV);\n        plateCol = mix(plateCol, mix(COL_SILVER, u_accentLt, 0.42), cornerMark * (0.24 + 0.16 * u_holdPulse));\n\n        // Ultra-fine anodized grain + anti-banding dither\n        float grain = (hash21(p * 0.73 + vec2(3.7, 9.1)) - 0.5) * 0.012;\n        plateCol += vec3(grain + dither);\n\n        // Inner shadow bevel right behind the sweeping edge\n        float edgeRim = smoothstep(-28.0, 0.0, d) * (1.0 - reduced);\n        plateCol += mix(COL_SILVER, u_accentLt, 0.35) * (edgeRim * edgeRim) * 0.075;\n\n        over(outCol, clamp(plateCol, 0.0, 1.0), solidMask);\n    }\n\n    // -----------------------------------------------------------------\n    // 3. MACRO PARALLAX ASCII LAYER (HUGE SCALE DEPTH BEHIND WAVEFRONT)\n    // -----------------------------------------------------------------\n    if (waveGate > 0.01 && d < 40.0 && d > -320.0) {\n        float mBand = smoothstep(-320.0, -55.0, d) * (1.0 - smoothstep(-10.0, 40.0, d));\n        vec2 bigSz = cellSz * 2.65;\n        vec2 bigId = floor(p / bigSz);\n        vec2 bigUV = fract(p / bigSz);\n        float bStep = floor(t * 10.0);\n        float bRnd = hash21(bigId + vec2(bStep * 0.43, bStep * 0.91));\n        float bGate = step(0.42, hash21(bigId * 1.71 + 4.3));\n        if (mBand * bGate > 0.02) {\n            float bIdx = floor(8.0 + bRnd * 22.0);\n            float bMask = sampleGlyph(bIdx, (bigUV - 0.5) * 1.12 + 0.5);\n            vec3 bCol = mix(COL_STEEL, u_accent, 0.30);\n            over(outCol, bCol, bMask * mBand * bGate * 0.18 * waveGate);\n        }\n    }\n\n    // -----------------------------------------------------------------\n    // 4. PRIMARY HIGH-DPI 7-BIT ASCII WAVEFRONT & HALFTONE DISSOLVE\n    // -----------------------------------------------------------------\n    float streakReach = 215.0 + rowNoise * 95.0;\n    if (reduced < 0.5 && ((d > -275.0 && d < streakReach && waveGate > 0.01) || u_holdPulse > 0.02)) {\n        vec2  cellId = floor(p / cellSz);\n        vec2  cellUV = fract(p / cellSz);\n        float stepT  = floor(t * 21.0);\n        float rndA   = hash21(cellId + vec2(stepT * 0.67, stepT * 1.29));\n        float rndB   = hash21(cellId * 1.37 + 9.41);\n        float rndC   = hash21(cellId * 0.53 + vec2(2.1, 14.7));\n\n        // Subtle per-cell wavefront jitter so glyphs cascade organically\n        float dCell = d + (rndB - 0.5) * 44.0;\n        float gIdx = 0.0;\n        float gAlpha = 0.0;\n        float accentMix = 0.0;\n\n        if (dCell > 0.0 && dCell < streakReach && waveGate > 0.01) {\n            // Ahead of seam: crisp sparse wireframe telemetry building up\n            float norm = 1.0 - smoothstep(0.0, streakReach, dCell);\n            float density = mix(0.24, 0.94, norm * norm);\n            if (rndC < density) {\n                if (norm < 0.28) {\n                    gIdx = (rndA > 0.55) ? 1.0 : ((rndA > 0.22) ? 2.0 : 3.0); // . : -\n                } else if (norm < 0.62) {\n                    gIdx = floor(4.0 + rndA * 10.5); // _ ~ = + | / \\ < > [ ]\n                } else {\n                    gIdx = floor(12.0 + rndA * 14.0); // > [ ] ^ * x o 0 1 7 2 4 8 %\n                }\n                gAlpha = mix(0.26, 0.96, norm) * waveGate;\n                accentMix = smoothstep(0.45, 0.98, norm);\n            }\n        } else if (dCell <= 0.0 && dCell > -270.0 && waveGate > 0.01) {\n            // Behind seam: dense halftone dissolving calmly into anodized relief\n            float norm = 1.0 - smoothstep(0.0, 270.0, -dCell);\n            float density = mix(0.08, 0.98, norm);\n            if (rndC < density) {\n                if (norm > 0.72) {\n                    gIdx = floor(23.0 + rndA * 8.9); // 4 8 % # & X H M @\n                } else if (norm > 0.38) {\n                    gIdx = floor(12.0 + rndA * 13.0); // brackets / numerals\n                } else {\n                    gIdx = (rndA > 0.62) ? 7.0 : ((rndA > 0.32) ? 3.0 : ((rndA > 0.14) ? 2.0 : 1.0));\n                }\n                gAlpha = (norm * norm) * 0.88 * waveGate;\n                accentMix = smoothstep(0.58, 0.98, norm) * 0.78;\n            }\n        }\n\n        // Subtle drifting ASCII telemetry across covered plates during hold\n        if (u_holdPulse > 0.02 && solidMask > 0.9) {\n            float hBand = sin(cellId.y * 0.35 - t * 3.2) * cos(cellId.x * 0.16 + t * 1.4);\n            if (hBand > 0.78 && rndB > 0.48) {\n                float hIdx = (rndA > 0.5) ? 19.0 : ((rndA > 0.25) ? 20.0 : 7.0); // 0 1 +\n                float hMask = sampleGlyph(hIdx, (cellUV - 0.5) * 1.12 + 0.5);\n                over(outCol, mix(COL_STEEL, u_accentLt, 0.45), hMask * u_holdPulse * 0.14);\n            }\n        }\n\n        if (gAlpha > 0.01 && gIdx >= 1.0) {\n            vec2 gUV = (cellUV - 0.5) * 1.08 + 0.5;\n            float gMask = sampleGlyph(gIdx, gUV);\n            // Bright crest boost right along the razor seam\n            float seamBoost = exp(-(d * d) / 1400.0);\n            vec3 gCol = mix(COL_STEEL, COL_SILVER, clamp(gAlpha * 0.75 + 0.2, 0.0, 1.0));\n            gCol = mix(gCol, u_accentLt, clamp(accentMix * 0.55 + seamBoost * 0.48, 0.0, 1.0));\n            gCol = mix(gCol, COL_SPEC, seamBoost * 0.52);\n            over(outCol, gCol, gMask * gAlpha);\n        }\n    }\n\n    // -----------------------------------------------------------------\n    // 5. ANALYTICAL 1PX MACHINED BEVEL SEAM & OPTICAL BLUEPRINT LINES\n    // -----------------------------------------------------------------\n    if (waveGate > 0.01 && abs(d) < 42.0) {\n        float seamMask = 1.0 - smoothstep(aa * 0.55, aa * 1.85, abs(d));\n        float subAhead = 1.0 - smoothstep(aa * 0.45, aa * 1.15, abs(d - 18.0));\n        float subBack  = 1.0 - smoothstep(aa * 0.45, aa * 1.15, abs(d + 24.0));\n        float seamGlow = exp(-(d * d) / 360.0);\n        vec3 seamCol = mix(u_accent, COL_SPEC, 0.58);\n\n        over(outCol, u_accent, seamGlow * 0.20 * waveGate);\n        over(outCol, mix(COL_SILVER, u_accentLt, 0.35), subAhead * 0.26 * waveGate);\n        over(outCol, COL_STEEL, subBack * 0.20 * waveGate);\n        over(outCol, seamCol, seamMask * 0.94 * waveGate);\n    }\n\n    gl_FragColor = outCol;\n}";

function renderAsciiTransitionCanvas2D(ctx, w, h, u) {
            ctx.save();
            ctx.clearRect(0, 0, w, h);
            const prog = Math.max(0, Math.min(1, u.progress));
            if (prog <= 0.001) {
                ctx.restore();
                return;
            }

            const dpr = Math.max(u.dpr || 1, 1);
            const cw = w / dpr;
            const ch = h / dpr;
            ctx.scale(dpr, dpr);

            const accentHex = u.accent === 'sage' ? '#7cd0a1'
                : (u.accent === 'crimson' ? '#ea939b' : '#d6dce6');
            const accentGlow = u.accent === 'sage' ? 'rgba(82,180,125,0.12)'
                : (u.accent === 'crimson' ? 'rgba(199,79,89,0.12)' : 'rgba(196,204,217,0.09)');

            if (u.reduced) {
                ctx.globalAlpha = prog;
                ctx.beginPath();
                ctx.rect(0, 0, cw, ch);
            } else {
                // Cover geometry matching the three modes
                ctx.beginPath();
                if (u.mode === 'aperture') {
                    const ox = u.originX * cw;
                    const oy = u.originY * ch;
                    const maxR = Math.hypot(Math.max(ox, cw - ox), Math.max(oy, ch - oy)) + 40;
                    if (u.dir >= 0) {
                        ctx.arc(ox, oy, maxR * prog, 0, Math.PI * 2);
                    } else {
                        const hole = maxR * (1 - prog);
                        ctx.rect(0, 0, cw, ch);
                        ctx.arc(ox, oy, hole, 0, Math.PI * 2, true);
                    }
                } else if (u.mode === 'shutter') {
                    if (u.dir >= 0) {
                        const hh = ch * 0.5 * prog + (prog > 0.99 ? 2 : 0);
                        ctx.rect(0, 0, cw, hh);
                        ctx.rect(0, ch - hh, cw, hh);
                    } else {
                        const gap = ch * 0.5 * (1 - prog);
                        const edgeH = Math.max(0, ch * 0.5 - gap);
                        ctx.rect(0, 0, cw, edgeH);
                        ctx.rect(0, ch * 0.5 + gap, cw, edgeH);
                    }
                } else {
                    const span = (cw + ch) * 1.15;
                    const edge = u.dir >= 0 ? -ch + span * prog : -ch + span * (1 - prog);
                    if (u.dir >= 0) {
                        ctx.moveTo(0, 0);
                        ctx.lineTo(edge + ch * 0.65, 0);
                        ctx.lineTo(edge - ch * 0.1, ch);
                        ctx.lineTo(0, ch);
                    } else {
                        ctx.moveTo(edge + ch * 0.65, 0);
                        ctx.lineTo(cw, 0);
                        ctx.lineTo(cw, ch);
                        ctx.lineTo(edge - ch * 0.1, ch);
                    }
                    ctx.closePath();
                }
            }

            // Sculpted anodized slate base + subtle lower-right accent bounce
            const grad = ctx.createRadialGradient(cw * 0.22, ch * 0.14, 10, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.95);
            grad.addColorStop(0, '#262c36');
            grad.addColorStop(0.55, '#151920');
            grad.addColorStop(1, '#0e1015');
            ctx.fillStyle = grad;
            ctx.fill('evenodd');

            ctx.save();
            ctx.clip('evenodd');
            const rimGrad = ctx.createRadialGradient(cw * 0.85, ch * 0.88, 10, cw * 0.85, ch * 0.88, Math.max(cw, ch) * 0.65);
            rimGrad.addColorStop(0, accentGlow);
            rimGrad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = rimGrad;
            ctx.fillRect(0, 0, cw, ch);

            // Subtle sweeping contour curves matching WebGL debossed relief
            ctx.strokeStyle = 'rgba(210, 218, 232, 0.08)';
            ctx.lineWidth = 1;
            for (let i = 0; i < 7; i++) {
                const baseY = (i / 6) * ch * 1.1 - ch * 0.05;
                ctx.beginPath();
                for (let x = 0; x <= cw; x += 28) {
                    const wave = Math.sin(x * 0.0045 + i * 0.9 + u.time * 0.12) * 34;
                    if (x === 0) ctx.moveTo(x, baseY + wave);
                    else ctx.lineTo(x, baseY + wave);
                }
                ctx.stroke();
            }

            // Subtle aligned 40px dot lattice
            ctx.fillStyle = 'rgba(196, 204, 217, 0.11)';
            for (let y = 20; y < ch; y += 40) {
                for (let x = 20; x < cw; x += 40) {
                    ctx.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
                }
            }

            // Recessed corner L-brackets
            const inset = Math.max(18, Math.min(36, Math.min(cw, ch) * 0.045));
            const arm = 18;
            ctx.strokeStyle = 'rgba(210, 218, 232, 0.28)';
            ctx.beginPath();
            ctx.moveTo(inset, inset + arm); ctx.lineTo(inset, inset); ctx.lineTo(inset + arm, inset);
            ctx.moveTo(cw - inset - arm, inset); ctx.lineTo(cw - inset, inset); ctx.lineTo(cw - inset, inset + arm);
            ctx.moveTo(inset, ch - inset - arm); ctx.lineTo(inset, ch - inset); ctx.lineTo(inset + arm, ch - inset);
            ctx.moveTo(cw - inset - arm, ch - inset); ctx.lineTo(cw - inset, ch - inset); ctx.lineTo(cw - inset, ch - inset - arm);
            ctx.stroke();

            // Subtle ASCII sweep shimmer band (skipped for reduced motion)
            const env = Math.sin(prog * Math.PI);
            if (!u.reduced && env > 0.04) {
                const chars = '.:-=+|/\\01#%@';
                ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
                ctx.fillStyle = accentHex;
                ctx.globalAlpha = 0.55 * env;
                const cols = Math.min(48, Math.ceil(cw / 28));
                const rows = Math.min(30, Math.ceil(ch / 30));
                const phase = Math.floor(u.time * 18);
                for (let r = 0; r < rows; r++) {
                    for (let c = 0; c < cols; c++) {
                        if (((r * 13 + c * 7 + phase) % 5) !== 0) continue;
                        const chIdx = (r * 3 + c * 5 + phase) % chars.length;
                        ctx.fillText(chars[chIdx], c * (cw / cols) + 6, r * (ch / rows) + 18);
                    }
                }
            }

            ctx.restore();
            ctx.restore();
        }

class WebGLAsciiTransition {
            constructor(options = {}) {
                this.target = options.target
                    ? (typeof options.target === 'string' ? document.querySelector(options.target) : options.target)
                    : null;

                this.mode = this._normalizeMode(options.mode || 'diagonal');
                this.accent = this._normalizeAccent(options.accent || 'silver');
                this.inDuration = typeof options.inDuration === 'number' ? Math.max(180, options.inDuration) : 920;
                this.holdDuration = typeof options.holdDuration === 'number' ? Math.max(0, options.holdDuration) : 380;
                this.outDuration = typeof options.outDuration === 'number' ? Math.max(180, options.outDuration) : 880;
                this.cellSize = typeof options.cellSize === 'number' ? Math.max(10, Math.min(28, options.cellSize)) : 16;
                this.label = options.label !== undefined ? String(options.label) : '';
                this.maxDpr = typeof options.maxDpr === 'number' ? options.maxDpr : 1.5;
                this.zIndex = typeof options.zIndex === 'number' ? options.zIndex : 9999;

                this.onCover = typeof options.onCover === 'function' ? options.onCover : null;
                this.onComplete = typeof options.onComplete === 'function' ? options.onComplete : null;

                // Internal animation state
                this.state = 'idle'; // 'idle' | 'covering' | 'hold' | 'revealing'
                this.stateClock = 0;
                this.time = 0;
                this.progress = 0;
                this.dir = 1;
                this.holdPulse = 0;
                this.originX = 0.5;
                this.originY = 0.5;
                this.autoRevealAfterHold = false;
                this.pendingOnCover = null;
                this.pendingOnComplete = null;
                this._coverResolve = null;
                this._revealResolve = null;
                this._revealFrom = 1;
                this._activeLabel = this.label;

                this.dpr = 1;
                this.gl = null;
                this.program = null;
                this.buffer = null;
                this.atlasTex = null;
                this.shaders = [];
                this.locs = null;
                this.ctx2d = null;
                this.useWebGL = false;

                this._ro = null;
                this._rafId = null;
                this._lastTime = 0;
                this._destroyed = false;
                this._reducedMotion = false;
                this._motionQuery = null;
                this._onMotionChange = null;
                if (typeof window !== 'undefined' && window.matchMedia) {
                    this._motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
                    this._reducedMotion = this._motionQuery.matches;
                    this._onMotionChange = (e) => { this._reducedMotion = Boolean(e.matches); };
                    if (typeof this._motionQuery.addEventListener === 'function') {
                        this._motionQuery.addEventListener('change', this._onMotionChange);
                    }
                }

                this._injectScopedStyles();
                this._mountDOM();
                this._initRenderer();
                this._bindEvents();
                this._resize();
            }

            _normalizeMode(m) {
                return (m === 'aperture' || m === 'shutter') ? m : 'diagonal';
            }

            _normalizeAccent(a) {
                return (a === 'sage' || a === 'crimson') ? a : 'silver';
            }

            _modeIndex(m) {
                return m === 'aperture' ? 1.0 : (m === 'shutter' ? 2.0 : 0.0);
            }

            _accentColors(a) {
                if (a === 'sage') {
                    return {
                        main: [0.320, 0.700, 0.490],
                        lt: [0.730, 0.920, 0.810],
                        css: '#7cd0a1'
                    };
                }
                if (a === 'crimson') {
                    return {
                        main: [0.780, 0.310, 0.350],
                        lt: [0.950, 0.700, 0.720],
                        css: '#ea939b'
                    };
                }
                return {
                    main: [0.770, 0.800, 0.850],
                    lt: [0.950, 0.962, 0.985],
                    css: '#e2e7ef'
                };
            }

            _injectScopedStyles() {
                if (typeof document === 'undefined') return;
                if (document.getElementById('wat-scoped-styles')) return;
                const style = document.createElement('style');
                style.id = 'wat-scoped-styles';
                style.textContent = [
                    '.wat-overlay{inset:0;width:100%;height:100%;pointer-events:none;visibility:hidden;overflow:hidden;background:transparent;contain:layout style paint;}',
                    '.wat-overlay.is-fullscreen{position:fixed;width:100vw;height:100vh;}',
                    '.wat-overlay.is-scoped{position:absolute;}',
                    '.wat-overlay.is-active{visibility:visible;pointer-events:auto;}',
                    '.wat-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;background:transparent;}',
                    '.wat-hud{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) scale(0.98);z-index:2;display:flex;flex-direction:column;align-items:center;gap:11px;opacity:0;pointer-events:none;transition:opacity 0.24s ease,transform 0.3s cubic-bezier(0.22,1,0.36,1);font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;}',
                    '.wat-hud.is-visible{opacity:1;transform:translate(-50%,-50%) scale(1);}',
                    '.wat-hud-row{display:inline-flex;align-items:center;gap:9px;}',
                    '.wat-hud-dot{width:5px;height:5px;border-radius:999px;background:var(--wat-accent,#e2e7ef);opacity:0.85;box-shadow:0 0 8px var(--wat-accent,#e2e7ef);}',
                    '.wat-hud-label{font-size:11px;font-weight:600;letter-spacing:0.22em;text-transform:uppercase;color:#edf0f4;white-space:nowrap;font-variant-numeric:tabular-nums;text-shadow:0 1px 12px rgba(0,0,0,0.65);}',
                    '.wat-hud-track{width:156px;height:1px;background:rgba(196,204,217,0.18);overflow:hidden;border-radius:999px;}',
                    '.wat-hud-fill{width:100%;height:100%;background:var(--wat-accent,#e2e7ef);transform-origin:left center;transform:scaleX(0);}'
                ].join('');
                document.head.appendChild(style);
            }

            _mountDOM() {
                this.overlay = document.createElement('div');
                this.overlay.className = 'wat-overlay ' + (this.target ? 'is-scoped' : 'is-fullscreen');
                this.overlay.style.zIndex = String(this.zIndex);
                this.overlay.setAttribute('aria-hidden', 'true');

                this.hudEl = document.createElement('div');
                this.hudEl.className = 'wat-hud';
                this.hudEl.setAttribute('aria-hidden', 'true');

                const row = document.createElement('div');
                row.className = 'wat-hud-row';
                const dot = document.createElement('span');
                dot.className = 'wat-hud-dot';
                this.hudLabel = document.createElement('div');
                this.hudLabel.className = 'wat-hud-label';
                this.hudLabel.textContent = '';
                row.appendChild(dot);
                row.appendChild(this.hudLabel);

                const track = document.createElement('div');
                track.className = 'wat-hud-track';
                this.hudFill = document.createElement('div');
                this.hudFill.className = 'wat-hud-fill';
                track.appendChild(this.hudFill);

                this.hudEl.appendChild(row);
                this.hudEl.appendChild(track);
                this.overlay.appendChild(this.hudEl);

                const mountParent = this.target || document.body;
                mountParent.appendChild(this.overlay);
            }

            _createStyledCanvas() {
                const c = document.createElement('canvas');
                c.className = 'wat-canvas';
                c.setAttribute('aria-hidden', 'true');
                return c;
            }

            _initRenderer() {
                this.canvas = this._createStyledCanvas();
                this.overlay.insertBefore(this.canvas, this.overlay.firstChild);
                if (this._initWebGL(this.canvas)) {
                    this.useWebGL = true;
                } else {
                    this._swapToCanvas2D();
                }
            }

            _swapToCanvas2D() {
                if (this.canvas) {
                    if (this._onContextLost) {
                        this.canvas.removeEventListener('webglcontextlost', this._onContextLost, false);
                    }
                    if (this.canvas.parentNode) {
                        this.canvas.parentNode.removeChild(this.canvas);
                    }
                }
                this.canvas = this._createStyledCanvas();
                this.overlay.insertBefore(this.canvas, this.overlay.firstChild);
                this.ctx2d = this.canvas.getContext('2d');
                this.useWebGL = false;
                this._resize();
            }

            // Procedural 32-glyph power-of-two (1024x64) 7-bit ASCII halftone atlas
            _buildGlyphAtlas(gl) {
                const cw = 32;
                const ch = 64;
                const atlas = document.createElement('canvas');
                atlas.width = cw * 32;
                atlas.height = ch;
                const ctx = atlas.getContext('2d');
                if (!ctx) return null;

                ctx.clearRect(0, 0, atlas.width, atlas.height);
                ctx.fillStyle = '#ffffff';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.font = '700 36px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

                const glyphs = [
                    '',  '.', ':', '-', '_', '~', '=', '+',
                    '|', '/', '\\', '<', '>', '[', ']', '^',
                    '*', 'x', 'o', '0', '1', '7', '2', '4',
                    '8', '%', '#', '&', 'X', 'H', 'M', '@'
                ];

                for (let i = 1; i < glyphs.length; i++) {
                    const cx = i * cw + cw * 0.5;
                    const cy = ch * 0.5;
                    // Razor-sharp geometric fills for structural ASCII symbols
                    if (i === 1) {
                        ctx.fillRect(cx - 2.6, cy + 5.5, 5.2, 5.2);
                    } else if (i === 2) {
                        ctx.fillRect(cx - 2.5, cy - 10.5, 5.0, 5.0);
                        ctx.fillRect(cx - 2.5, cy + 5.0, 5.0, 5.0);
                    } else if (i === 3) {
                        ctx.fillRect(cx - 9.5, cy - 2.0, 19.0, 4.0);
                    } else if (i === 4) {
                        ctx.fillRect(cx - 10.5, cy + 12.0, 21.0, 4.0);
                    } else if (i === 6) {
                        ctx.fillRect(cx - 9.5, cy - 6.0, 19.0, 3.6);
                        ctx.fillRect(cx - 9.5, cy + 2.4, 19.0, 3.6);
                    } else if (i === 7) {
                        ctx.fillRect(cx - 9.5, cy - 2.0, 19.0, 4.0);
                        ctx.fillRect(cx - 2.0, cy - 10.5, 4.0, 21.0);
                    } else if (i === 8) {
                        ctx.fillRect(cx - 2.0, cy - 18.0, 4.0, 36.0);
                    } else {
                        ctx.fillText(glyphs[i], cx, cy + 1.5);
                    }
                }

                const tex = gl.createTexture();
                if (!tex) return null;
                gl.activeTexture(gl.TEXTURE0);
                gl.bindTexture(gl.TEXTURE_2D, tex);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
                return tex;
            }

            _compileShader(gl, type, src) {
                const shader = gl.createShader(type);
                if (!shader) return null;
                gl.shaderSource(shader, src);
                gl.compileShader(shader);
                if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                    gl.deleteShader(shader);
                    return null;
                }
                return shader;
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
                    if (!vs || !fs) {
                        if (vs) gl.deleteShader(vs);
                        if (fs) gl.deleteShader(fs);
                        return false;
                    }

                    const program = gl.createProgram();
                    if (!program) {
                        gl.deleteShader(vs);
                        gl.deleteShader(fs);
                        return false;
                    }
                    gl.attachShader(program, vs);
                    gl.attachShader(program, fs);
                    gl.linkProgram(program);
                    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
                        gl.deleteProgram(program);
                        gl.deleteShader(vs);
                        gl.deleteShader(fs);
                        return false;
                    }

                    const atlasTex = this._buildGlyphAtlas(gl);
                    if (!atlasTex) {
                        gl.deleteProgram(program);
                        gl.deleteShader(vs);
                        gl.deleteShader(fs);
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
                        gl.deleteTexture(atlasTex);
                        gl.deleteProgram(program);
                        gl.deleteShader(vs);
                        gl.deleteShader(fs);
                        return false;
                    }

                    gl.useProgram(program);
                    gl.enableVertexAttribArray(aPos);
                    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
                    gl.disable(gl.BLEND);
                    gl.clearColor(0, 0, 0, 0);

                    const uAtlas = gl.getUniformLocation(program, 'u_atlas');
                    if (uAtlas) gl.uniform1i(uAtlas, 0);

                    this.gl = gl;
                    this.program = program;
                    this.buffer = buffer;
                    this.atlasTex = atlasTex;
                    this.shaders = [vs, fs];
                    this.locs = {
                        u_vp:        gl.getUniformLocation(program, 'u_vp'),
                        u_dpr:       gl.getUniformLocation(program, 'u_dpr'),
                        u_time:      gl.getUniformLocation(program, 'u_time'),
                        u_progress:  gl.getUniformLocation(program, 'u_progress'),
                        u_dir:       gl.getUniformLocation(program, 'u_dir'),
                        u_mode:      gl.getUniformLocation(program, 'u_mode'),
                        u_origin:    gl.getUniformLocation(program, 'u_origin'),
                        u_accent:    gl.getUniformLocation(program, 'u_accent'),
                        u_accentLt:  gl.getUniformLocation(program, 'u_accentLt'),
                        u_holdPulse: gl.getUniformLocation(program, 'u_holdPulse'),
                        u_cellSize:  gl.getUniformLocation(program, 'u_cellSize'),
                        u_reduced:   gl.getUniformLocation(program, 'u_reduced')
                    };

                    this._onContextLost = (e) => {
                        e.preventDefault();
                        if (!this._destroyed) {
                            this.gl = null;
                            this.atlasTex = null;
                            this._swapToCanvas2D();
                        }
                    };
                    canvas.addEventListener('webglcontextlost', this._onContextLost, false);
                    return true;
                } catch (_) {
                    return false;
                }
            }

            _bindEvents() {
                this._onResize = () => this._resize();
                this._onKeyDown = (e) => {
                    if (e.key === 'Escape' && this.state === 'hold' && !this.autoRevealAfterHold) {
                        this.reveal();
                    }
                };
                window.addEventListener('resize', this._onResize);
                document.addEventListener('keydown', this._onKeyDown);
                if (this.target && typeof ResizeObserver !== 'undefined') {
                    this._ro = new ResizeObserver(this._onResize);
                    this._ro.observe(this.target);
                }
            }

            // Keep backing canvas pixels, DPR scale, and WebGL viewport synced to target/screen
            _resize() {
                if (this._destroyed || !this.canvas) return;
                const rect = this.target
                    ? this.target.getBoundingClientRect()
                    : { width: window.innerWidth, height: window.innerHeight };
                const cssW = Math.max(1, rect.width || (this.overlay ? this.overlay.clientWidth : 1) || 1);
                const cssH = Math.max(1, rect.height || (this.overlay ? this.overlay.clientHeight : 1) || 1);
                this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
                const w = Math.max(1, Math.round(cssW * this.dpr));
                const h = Math.max(1, Math.round(cssH * this.dpr));
                if (this.canvas.width !== w || this.canvas.height !== h) {
                    this.canvas.width = w;
                    this.canvas.height = h;
                    if (this.useWebGL && this.gl) {
                        this.gl.viewport(0, 0, w, h);
                    }
                    if (this.state !== 'idle') {
                        this._renderFrame();
                    }
                } else if (this.useWebGL && this.gl) {
                    this.gl.viewport(0, 0, w, h);
                }
            }

            _applyOptions(opts) {
                if (!opts) return;
                if (opts.mode !== undefined) this.mode = this._normalizeMode(opts.mode);
                if (opts.accent !== undefined) this.accent = this._normalizeAccent(opts.accent);
                if (typeof opts.inDuration === 'number') this.inDuration = Math.max(180, opts.inDuration);
                if (typeof opts.holdDuration === 'number') this.holdDuration = Math.max(0, opts.holdDuration);
                if (typeof opts.outDuration === 'number') this.outDuration = Math.max(180, opts.outDuration);
                if (typeof opts.cellSize === 'number') this.cellSize = Math.max(10, Math.min(28, opts.cellSize));
                this._activeLabel = opts.label !== undefined ? String(opts.label) : this.label;

                if (typeof opts.originX === 'number' && typeof opts.originY === 'number') {
                    const rect = this.target
                        ? this.target.getBoundingClientRect()
                        : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
                    const nx = (opts.originX - rect.left) / Math.max(1, rect.width);
                    const ny = (opts.originY - rect.top) / Math.max(1, rect.height);
                    this.originX = Math.max(0, Math.min(1, nx));
                    this.originY = Math.max(0, Math.min(1, ny));
                } else {
                    this.originX = 0.5;
                    this.originY = 0.5;
                }
            }

            _easeInOutCubic(t) {
                const c = Math.max(0, Math.min(1, t));
                return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
            }

            _updateHud(visible, ratio, decodedText) {
                if (!this.hudEl) return;
                const colors = this._accentColors(this.accent);
                const show = Boolean(visible && this._activeLabel);
                this.overlay.style.setProperty('--wat-accent', colors.css);
                this.hudEl.classList.toggle('is-visible', show);
                this.hudEl.setAttribute('aria-hidden', show ? 'false' : 'true');
                if (show) {
                    this.hudLabel.textContent = decodedText || this._activeLabel;
                    this.hudFill.style.transform = 'scaleX(' + Math.max(0, Math.min(1, ratio)).toFixed(3) + ')';
                }
            }

            // Safely settle any interrupted promise handles so callers never hang
            _resolvePending(resolveCover, resolveReveal) {
                if (resolveCover && this._coverResolve) {
                    const res = this._coverResolve;
                    this._coverResolve = null;
                    res();
                }
                if (resolveReveal && this._revealResolve) {
                    const res = this._revealResolve;
                    this._revealResolve = null;
                    res();
                }
            }

            _decodeLabel(text, p) {
                const pool = '.:-=+/_01x#';
                const len = text.length;
                const step = Math.floor(this.time * 24);
                let out = '';
                for (let i = 0; i < len; i++) {
                    const ch = text[i];
                    if (ch === ' ') {
                        out += ' ';
                        continue;
                    }
                    const lockAt = (i + 1) / Math.max(1, len);
                    if (p >= lockAt * 0.72) {
                        out += ch;
                    } else {
                        out += pool[(i * 7 + step * 3) % pool.length];
                    }
                }
                return out;
            }

            // Full one-shot fullscreen transition: cover -> optional hold -> onCover -> reveal
            play(opts = {}) {
                if (this._destroyed) return Promise.resolve();
                this._resolvePending(true, true);
                this._applyOptions(opts);
                this.pendingOnCover = typeof opts.onCover === 'function' ? opts.onCover : this.onCover;
                this.pendingOnComplete = typeof opts.onComplete === 'function' ? opts.onComplete : this.onComplete;
                this.autoRevealAfterHold = true;
                this.state = 'covering';
                this.stateClock = 0;
                this.progress = 0;
                this._revealFrom = 1;
                this.dir = 1;
                this.holdPulse = 0;
                if (this.hudFill) this.hudFill.style.transform = 'scaleX(0)';
                this._resize();
                this.overlay.classList.add('is-active');
                this._startLoop();

                return new Promise((resolve) => {
                    this._revealResolve = resolve;
                });
            }

            // Manual async step 1: sweeps to 100% opaque coverage and holds until reveal() is called
            cover(opts = {}) {
                if (this._destroyed) return Promise.resolve();
                this._resolvePending(true, true);
                this._applyOptions(opts);
                this.pendingOnCover = typeof opts.onCover === 'function' ? opts.onCover : this.onCover;
                this.pendingOnComplete = null;
                this.autoRevealAfterHold = false;
                this.state = 'covering';
                this.stateClock = 0;
                this.progress = 0;
                this._revealFrom = 1;
                this.dir = 1;
                this.holdPulse = 0;
                if (this.hudFill) this.hudFill.style.transform = 'scaleX(0)';
                this._resize();
                this.overlay.classList.add('is-active');
                this._startLoop();

                return new Promise((resolve) => {
                    this._coverResolve = resolve;
                });
            }

            // Manual async step 2: sweeps cleanly away from current coverage (no mid-cover flash)
            reveal(opts = {}) {
                if (this._destroyed || this.state === 'idle') return Promise.resolve();
                this._resolvePending(true, true);
                if (opts.mode !== undefined) this.mode = this._normalizeMode(opts.mode);
                if (opts.accent !== undefined) this.accent = this._normalizeAccent(opts.accent);
                if (typeof opts.onComplete === 'function') this.pendingOnComplete = opts.onComplete;
                this._revealFrom = Math.max(0.001, Math.min(1, this.progress));
                this.state = 'revealing';
                this.stateClock = 0;
                this.dir = -1;
                this._startLoop();

                return new Promise((resolve) => {
                    this._revealResolve = resolve;
                });
            }

            setMode(mode) {
                this.mode = this._normalizeMode(mode);
            }

            setAccent(accent) {
                this.accent = this._normalizeAccent(accent);
            }

            _startLoop() {
                if (this._destroyed || this._rafId !== null) return;
                this._lastTime = performance.now();
                this._rafId = requestAnimationFrame((now) => this._tick(now));
            }

            _stopLoop() {
                if (this._rafId !== null) {
                    cancelAnimationFrame(this._rafId);
                    this._rafId = null;
                }
            }

            _renderFrame() {
                if (this.useWebGL && this.gl) {
                    const gl = this.gl;
                    const L = this.locs;
                    const c = this._accentColors(this.accent);
                    gl.activeTexture(gl.TEXTURE0);
                    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
                    gl.clear(gl.COLOR_BUFFER_BIT);
                    gl.uniform2f(L.u_vp, this.canvas.width, this.canvas.height);
                    gl.uniform1f(L.u_dpr, this.dpr);
                    gl.uniform1f(L.u_time, this.time);
                    gl.uniform1f(L.u_progress, this.progress);
                    gl.uniform1f(L.u_dir, this.dir);
                    gl.uniform1f(L.u_mode, this._modeIndex(this.mode));
                    gl.uniform2f(L.u_origin, this.originX, this.originY);
                    gl.uniform3f(L.u_accent, c.main[0], c.main[1], c.main[2]);
                    gl.uniform3f(L.u_accentLt, c.lt[0], c.lt[1], c.lt[2]);
                    gl.uniform1f(L.u_holdPulse, this.holdPulse);
                    gl.uniform1f(L.u_cellSize, this.cellSize);
                    gl.uniform1f(L.u_reduced, this._reducedMotion ? 1.0 : 0.0);
                    gl.drawArrays(gl.TRIANGLES, 0, 6);
                } else if (this.ctx2d) {
                    renderAsciiTransitionCanvas2D(this.ctx2d, this.canvas.width, this.canvas.height, {
                        dpr: this.dpr,
                        time: this.time,
                        progress: this.progress,
                        dir: this.dir,
                        mode: this.mode,
                        accent: this.accent,
                        originX: this.originX,
                        originY: this.originY,
                        reduced: this._reducedMotion
                    });
                }
            }

            _tick(now) {
                this._rafId = null;
                if (this._destroyed || this.state === 'idle') return;

                const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTime) / 1000));
                this._lastTime = now;
                this.time += dt;
                this.stateClock += dt * 1000;

                // Reduced motion uses a calm, strobe-free anodized fade
                const speedMul = this._reducedMotion ? 0.62 : 1.0;

                if (this.state === 'covering') {
                    const dur = Math.max(180, this.inDuration * speedMul);
                    const raw = Math.min(1, this.stateClock / dur);
                    this.progress = this._easeInOutCubic(raw);
                    this.dir = 1;
                    this.holdPulse = Math.max(0, (raw - 0.72) / 0.28);
                    this._updateHud(false, 0);

                    if (raw >= 1) {
                        this.progress = 1;
                        this._revealFrom = 1;
                        this.holdPulse = 1;
                        this.state = 'hold';
                        this.stateClock = 0;
                        // Fire cover callback strictly while 100% opaque
                        if (this.pendingOnCover) {
                            const cb = this.pendingOnCover;
                            this.pendingOnCover = null;
                            try { cb(this); } catch (_) { /* keep transition alive */ }
                        }
                        this._resolvePending(true, false);
                        if (this.autoRevealAfterHold && this.holdDuration <= 0) {
                            this.state = 'revealing';
                            this.stateClock = 0;
                            this.dir = -1;
                        }
                    }
                } else if (this.state === 'hold') {
                    this.progress = 1;
                    this.holdPulse = 1;
                    const dur = Math.max(1, this.holdDuration * speedMul);
                    const ratio = this.autoRevealAfterHold
                        ? Math.min(1, this.stateClock / dur)
                        : (0.5 + 0.35 * Math.sin(this.time * 2.1));
                    const decodeP = this._reducedMotion
                        ? 1
                        : Math.min(1, this.stateClock / Math.min(dur, 320));
                    this._updateHud(true, ratio, this._decodeLabel(this._activeLabel, decodeP));

                    if (this.autoRevealAfterHold && this.stateClock >= dur) {
                        this._revealFrom = 1;
                        this.state = 'revealing';
                        this.stateClock = 0;
                        this.dir = -1;
                    }
                } else if (this.state === 'revealing') {
                    const partialScale = Math.max(0.45, this._revealFrom);
                    const dur = Math.max(180, this.outDuration * speedMul * partialScale);
                    const raw = Math.min(1, this.stateClock / dur);
                    this.progress = this._revealFrom * (1 - this._easeInOutCubic(raw));
                    this.dir = -1;
                    this.holdPulse = Math.max(0, 1 - raw * 3.2);
                    this._updateHud(false, 1);

                    if (raw >= 1) {
                        this.progress = 0;
                        this.holdPulse = 0;
                        this._revealFrom = 1;
                        this.time = 0; // Reset clock while hidden to preserve float precision
                        this.state = 'idle';
                        this._renderFrame();
                        this.overlay.classList.remove('is-active');
                        if (this.pendingOnComplete) {
                            const cb = this.pendingOnComplete;
                            this.pendingOnComplete = null;
                            try { cb(this); } catch (_) { /* ignore */ }
                        }
                        this._resolvePending(false, true);
                        return;
                    }
                }

                this._renderFrame();
                this._rafId = requestAnimationFrame((t) => this._tick(t));
            }

            destroy() {
                this._destroyed = true;
                this._stopLoop();
                this._resolvePending(true, true);
                if (this._ro) {
                    this._ro.disconnect();
                    this._ro = null;
                }
                if (this._motionQuery && this._onMotionChange && typeof this._motionQuery.removeEventListener === 'function') {
                    this._motionQuery.removeEventListener('change', this._onMotionChange);
                }
                window.removeEventListener('resize', this._onResize);
                document.removeEventListener('keydown', this._onKeyDown);
                if (this.canvas && this._onContextLost) {
                    this.canvas.removeEventListener('webglcontextlost', this._onContextLost, false);
                }
                if (this.gl) {
                    try {
                        if (this.buffer) this.gl.deleteBuffer(this.buffer);
                        if (this.atlasTex) this.gl.deleteTexture(this.atlasTex);
                        if (this.program) this.gl.deleteProgram(this.program);
                        for (let i = 0; i < this.shaders.length; i++) {
                            if (this.shaders[i]) this.gl.deleteShader(this.shaders[i]);
                        }
                    } catch (_) { /* ignore cleanup errors */ }
                    this.gl = null;
                }
                if (this.overlay && this.overlay.parentNode) {
                    this.overlay.parentNode.removeChild(this.overlay);
                }
            }
        }

if (typeof window !== "undefined") window.WebGLAsciiTransition = WebGLAsciiTransition;
})();
