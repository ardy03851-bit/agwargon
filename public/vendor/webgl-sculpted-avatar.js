/* AGwargon scope wrapper */
(function(){
/**
 * WebGLSculptedAvatar — Complete Standalone Effect (Transparent Canvas)
 * Sculpted Graphite AI Agent profile picture with organic smooth-min
 * chassis reshaping (idle / loading / streaming / done / error),
 * DeepSeek whale, Core prism & Orbit presets, monochrome 7-bit ASCII
 * construction sweep, analytical 1px bevel, and Canvas 2D fallback.
 * Zero external assets or studio dependencies.
 *
 * Usage:
 *   const avatar = new WebGLSculptedAvatar("#myAvatar", {
 *     size: 48,               // Works cleanly from 36px chat size to 220px+
 *     preset: "deepseek",     // "deepseek" | "core" | "orbit"
 *     state: "loading",       // "idle" | "loading" | "streaming" | "done" | "error"
 *     cycleOnClick: true,
 *     onStateChange: (state) => {},
 *     onPresetChange: (preset) => {}
 *   });
 *   avatar.setState("streaming");
 *   avatar.setState("done");
 *   avatar.setPreset("core");
 *   avatar.destroy();
 */

const VERTEX_SHADER_SOURCE = "attribute vec2 a_position;\nvoid main() {\n    gl_Position = vec4(a_position, 0.0, 1.0);\n}";

const FRAGMENT_SHADER_SOURCE = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n\nuniform sampler2D u_atlas;    // Procedural 16-glyph ASCII atlas (512x64)\nuniform vec2  u_vp;           // Physical canvas size (px)\nuniform vec2  u_origin;       // Avatar center in canvas CSS px (+Y down)\nuniform float u_unit;         // Avatar base radius in CSS px (size * 0.5)\nuniform float u_dpr;          // Device pixel ratio\nuniform float u_time;         // Continuous clock (seconds)\nuniform float u_phase;        // Continuously integrated caustic phase\nuniform float u_hover;        // Smooth hover intensity (0..1)\nuniform vec2  u_mouse;        // Pointer in normalized avatar space\nuniform vec4  u_podGeom;      // x: cx, y: cy, z: innerHalfW, w: innerHalfH\nuniform vec4  u_podMeta;      // x: innerR, y: openAmt, z: bossPad, w: wellPad\nuniform vec4  u_stateW;       // x: loading, y: streaming, z: done, w: error\nuniform float u_doneT;        // Sage confirmation trace (0..1, -1 idle)\nuniform float u_errT;         // Crimson sigh clock (0..1, -1 idle)\nuniform float u_sweepT;       // ASCII preset construction sweep (0..1, -1 idle)\n\nconst float PI  = 3.14159265359;\nconst float TAU = 6.28318530718;\n\n// Machined architectural Sculpted Graphite palette\nconst vec3 COL_SHADOW  = vec3(0.015, 0.018, 0.024);\nconst vec3 COL_WELL    = vec3(0.082, 0.090, 0.108); // #15171c\nconst vec3 COL_BODY_HI = vec3(0.180, 0.196, 0.224); // #2e3239\nconst vec3 COL_BODY_LO = vec3(0.125, 0.137, 0.161); // #202329\nconst vec3 COL_STEEL   = vec3(0.47, 0.50, 0.55);\nconst vec3 COL_SILVER  = vec3(0.77, 0.80, 0.85);\nconst vec3 COL_SPEC    = vec3(0.95, 0.96, 0.98);\nconst vec3 COL_SAGE    = vec3(0.32, 0.70, 0.49);    // Done / streaming / live\nconst vec3 COL_SAGE_LT = vec3(0.73, 0.92, 0.81);\nconst vec3 COL_CRIMSON = vec3(0.78, 0.31, 0.35);    // Error\nconst vec3 COL_CRIM_LT = vec3(0.95, 0.70, 0.72);\n\nconst float MAIN_R = 0.94;\nconst float WELL_R = 0.74;\nconst float SMIN_K = 0.24;\n\n// Premultiplied Porter-Duff source-over composite\nvoid over(inout vec4 dst, vec3 col, float alpha) {\n    float a = clamp(alpha, 0.0, 1.0);\n    dst.rgb = col * a + dst.rgb * (1.0 - a);\n    dst.a   = a + dst.a * (1.0 - a);\n}\n\n// Fast deterministic 2D hash for anti-banding & ASCII jitter\nfloat hash21(vec2 p) {\n    p = fract(p * vec2(123.34, 456.21));\n    p += dot(p, p + 45.32);\n    return fract(p.x * p.y);\n}\n\n// Polynomial smooth-min uniting medallion and reshaping corner pod\nfloat smin(float a, float b, float k) {\n    float h = clamp(0.5 + 0.5 * (b - a) / max(k, 0.0001), 0.0, 1.0);\n    return mix(b, a, h) - k * h * (1.0 - h);\n}\n\n// Exact SDF for a rounded rectangle (morphs circle <-> capsule cleanly)\nfloat sdRoundBox(vec2 p, vec2 b, float r) {\n    vec2 q = abs(p) - b + vec2(r);\n    return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;\n}\n\n// Sculpted continuous avatar silhouette in normalized radius units\nfloat sdAvatarChassis(vec2 p, float breathe) {\n    float dMain = length(p) - (MAIN_R + breathe);\n    float bp = u_podMeta.z;\n    vec2 podHalf = u_podGeom.zw + vec2(bp);\n    float podR = u_podMeta.x + bp;\n    float dPod = sdRoundBox(p - u_podGeom.xy, podHalf, podR);\n    return smin(dMain, dPod, SMIN_K);\n}\n\n// Smooth central-difference unit normal across curves and concave smin fillets\nvec2 sdChassisNormal(vec2 p, float breathe) {\n    float e = 0.006;\n    float dx = sdAvatarChassis(p + vec2(e, 0.0), breathe) - sdAvatarChassis(p - vec2(e, 0.0), breathe);\n    float dy = sdAvatarChassis(p + vec2(0.0, e), breathe) - sdAvatarChassis(p - vec2(0.0, e), breathe);\n    return normalize(vec2(dx, dy) + vec2(0.0, -0.00001));\n}\n\n// Seamless shortest signed wrap delta on [0, 1)\nfloat wrapDelta(float u, float head) {\n    return fract(u - head + 0.5) - 0.5;\n}\n\n// Feather-tapered optical caustic arc (GLSL ES 1.00 safe)\nfloat causticArc(float u, float head, float tailLen, float tipLen) {\n    float d = wrapDelta(u, head);\n    if (d > 0.0) {\n        float n = clamp(1.0 - d / max(tipLen, 0.001), 0.0, 1.0);\n        return n * n * (3.0 - 2.0 * n);\n    }\n    float t = clamp(1.0 + d / max(tailLen, 0.001), 0.0, 1.0);\n    float s = t * t * (3.0 - 2.0 * t);\n    return (s <= 0.0) ? 0.0 : pow(s, 1.45);\n}\n\n// Crisp pixel-scaled hairline stroke mask\nfloat hairline(float d, float offset, float halfW, float aa) {\n    return 1.0 - smoothstep(halfW - aa * 0.55, halfW + aa * 0.85, abs(d - offset));\n}\n\n// Sample glyph from procedural 16-cell 7-bit ASCII atlas\nfloat sampleGlyph(float glyphIdx, vec2 localUV) {\n    vec2 safeUV = clamp(localUV, vec2(0.02), vec2(0.98));\n    float u = (floor(clamp(glyphIdx, 0.0, 15.0)) + safeUV.x) / 16.0;\n    return texture2D(u_atlas, vec2(u, safeUV.y)).a;\n}\n\nvoid main() {\n    vec2  vpSafe = max(u_vp, vec2(1.0));\n    float dpr    = max(u_dpr, 1.0);\n    float unit   = max(u_unit, 12.0);\n    vec2  cssPos = vec2(gl_FragCoord.x, vpSafe.y - gl_FragCoord.y) / dpr;\n    vec2  p      = (cssPos - u_origin) / unit;\n    float aa     = 1.0 / (dpr * unit); // Exact 1 physical px in normalized space\n\n    vec4  outCol = vec4(0.0);\n    float t      = u_time;\n    float dither = (hash21(gl_FragCoord.xy) - 0.5) / 255.0;\n\n    float wLoad   = u_stateW.x;\n    float wStream = u_stateW.y;\n    float wDone   = u_stateW.z;\n    float wErr    = u_stateW.w;\n    float podOpen = clamp(u_podMeta.y, 0.0, 1.0);\n\n    // Subtle living chassis breath during loading & streaming\n    float breathe = 0.011 * sin(t * 2.1) * (wLoad + wStream * 0.8);\n    // Overhead key light (+Y down -> top faces (0, -1))\n    vec2  keyDir  = normalize(vec2(-0.22 + 0.08 * sin(t * 0.21), -0.97));\n    // Scale detail gracefully so 40px chat avatars stay razor-clean\n    float detailFade = smoothstep(26.0, 56.0, unit);\n\n    float d = sdAvatarChassis(p, breathe);\n    float dWell = length(p) - WELL_R;\n\n    if (d <= 0.52) {\n        // 1. Soft grounded directional drop shadow following sculpted contour\n        float dShWide  = sdAvatarChassis(p - vec2(0.0, 0.14), breathe);\n        float dShTight = sdAvatarChassis(p - vec2(0.0, 0.045), breathe);\n        float shWide   = (1.0 - smoothstep(-0.10, 0.34, dShWide)) * 0.44;\n        float shTight  = (1.0 - smoothstep(-0.02, 0.11, dShTight)) * 0.30;\n        over(outCol, COL_SHADOW, max(shWide, shTight));\n\n        // 2. Solid matte machined-graphite sculpted chassis body\n        float bodyMask = 1.0 - smoothstep(-aa * 0.65, aa * 0.75, d);\n        if (bodyMask > 0.002) {\n            float gY = clamp((p.y + 1.0) * 0.5, 0.0, 1.0);\n            vec3 baseFill = mix(COL_BODY_HI, COL_BODY_LO, gY);\n            baseFill += vec3(0.015, 0.017, 0.020) * (u_hover * 0.75 + wLoad * 0.28);\n\n            // Gentle machined inner lip & lower grounding shade\n            float innerTop = smoothstep(-0.08, -0.006, d) * smoothstep(0.35, -0.85, p.y);\n            float innerBot = smoothstep(-0.09, -0.004, d) * smoothstep(-0.25, 0.90, p.y);\n            baseFill += vec3(0.052) * innerTop;\n            baseFill -= vec3(0.032) * innerBot;\n            baseFill += vec3(dither);\n            over(outCol, baseFill, bodyMask);\n\n            // 3. Recessed circular main socket well cradling emblem\n            float wellMask = 1.0 - smoothstep(-aa * 0.6, aa * 0.75, dWell);\n            if (wellMask > 0.002) {\n                float rWell = length(p) / WELL_R;\n                // Subtle milled radial depth + overhead shadow inside socket\n                vec3 wellCol = mix(COL_WELL + vec3(0.026, 0.029, 0.035), COL_WELL * 0.88, rWell * rWell);\n                float topOcc = smoothstep(0.25, 0.98, rWell) * smoothstep(0.2, -0.9, p.y);\n                wellCol -= vec3(0.024) * topOcc;\n\n                // Subtle calm ambient tint deep inside socket by agent state\n                float centerGlow = exp(-rWell * rWell * 2.5);\n                if (wLoad > 0.01) {\n                    float breath = 0.65 + 0.35 * sin(t * 2.3);\n                    wellCol += mix(COL_SILVER, COL_SAGE, 0.22) * centerGlow * 0.052 * breath * wLoad;\n                }\n                if (wStream > 0.01) {\n                    float stPulse = 0.65 + 0.35 * sin(t * 4.2);\n                    wellCol += COL_SAGE * centerGlow * 0.068 * stPulse * wStream;\n                }\n                if (u_doneT >= 0.0 && u_doneT < 1.0) {\n                    float dt = u_doneT;\n                    float ease = 1.0 - pow(max(1.0 - dt, 0.0001), 2.5);\n                    float dRipple = abs(rWell - ease * 1.15);\n                    float rip = exp(-(dRipple * dRipple) * 28.0) * (1.0 - dt);\n                    wellCol += mix(COL_SAGE, COL_SAGE_LT, 0.3) * (rip * 0.14 + centerGlow * (1.0 - dt) * 0.08);\n                }\n                if (u_errT >= 0.0 && u_errT < 1.0) {\n                    float sigh = sin(clamp(u_errT, 0.0, 1.0) * PI);\n                    wellCol += COL_CRIMSON * centerGlow * (sigh * sigh) * 0.12;\n                }\n                wellCol += vec3(dither);\n                over(outCol, wellCol, wellMask);\n\n                // Faint architectural compass reticle ticks (fades cleanly on tiny chat sizes)\n                if (detailFade > 0.02) {\n                    float rAbs = length(p);\n                    float innerRing = hairline(rAbs, WELL_R * 0.85, aa * 0.52, aa);\n                    float ang = atan(p.x, -p.y);\n                    float uW = fract(ang / TAU);\n                    float tickHit = step(0.955, abs(cos(ang * 2.0)));\n                    float tickBand = smoothstep(WELL_R * 0.96, WELL_R * 0.93, rAbs) * smoothstep(WELL_R * 0.81, WELL_R * 0.84, rAbs);\n                    over(outCol, COL_STEEL, innerRing * 0.095 * detailFade);\n                    over(outCol, COL_SILVER, tickHit * tickBand * 0.12 * detailFade);\n\n                    // Subtle orbital loading/streaming calibration arc inside socket bevel\n                    float arcLoad = wLoad + wStream;\n                    if (arcLoad > 0.01) {\n                        float spd = mix(u_phase * 2.4, u_phase * 3.4, wStream);\n                        float a1 = causticArc(uW, fract(spd), 0.28, 0.07);\n                        float a2 = causticArc(uW, fract(spd + 0.5), 0.18, 0.06) * 0.42;\n                        float oMask = hairline(rAbs, WELL_R - 0.048, aa * (0.85 + 0.55 * a1), aa);\n                        vec3 oCol = mix(COL_SILVER, COL_SAGE_LT, wStream * 0.55);\n                        over(outCol, oCol, oMask * clamp(a1 + a2, 0.0, 1.0) * 0.58 * arcLoad * detailFade);\n                    }\n\n                    // Very faint sparse ASCII telemetry ticks orbiting outer socket during loading\n                    if (wLoad > 0.05 && detailFade > 0.35) {\n                        float slot = floor(uW * 24.0);\n                        float aCell = (slot + 0.5) / 24.0;\n                        vec2 dirC = vec2(sin(aCell * TAU), -cos(aCell * TAU));\n                        vec2 tangC = vec2(dirC.y, -dirC.x);\n                        vec2 dpC = p - dirC * (WELL_R - 0.115);\n                        float cellSz = 0.078;\n                        vec2 gUV = vec2(dot(dpC, tangC), dot(dpC, dirC)) / cellSz + 0.5;\n                        if (gUV.x > 0.0 && gUV.x < 1.0 && gUV.y > 0.0 && gUV.y < 1.0) {\n                            float wave = causticArc(aCell, fract(u_phase * 2.4), 0.22, 0.06);\n                            float stepT = floor(t * 9.0);\n                            float rnd = hash21(vec2(slot, stepT * 0.71));\n                            float keep = step(0.42, wave) * step(0.35, hash21(vec2(slot, 4.1)));\n                            if (keep > 0.5) {\n                                float gIdx = (rnd > 0.68) ? 2.0 : ((rnd > 0.35) ? 1.0 : 3.0);\n                                float gm = sampleGlyph(gIdx, gUV);\n                                over(outCol, COL_SILVER, gm * wave * 0.34 * wLoad * detailFade);\n                            }\n                        }\n                    }\n                }\n\n                // Razor-thin inner chamfer rim framing the main recessed well\n                float wRim = hairline(dWell, 0.006, aa * 0.60, aa);\n                float wTop = clamp(dot(normalize(p + vec2(0.0, -0.0001)), -keyDir) * 0.5 + 0.5, 0.0, 1.0);\n                over(outCol, mix(COL_STEEL, COL_SILVER, wTop), wRim * mix(0.08, 0.24, wTop));\n            }\n\n            // 4. Recessed socket well inside the protruding corner/side pod\n            if (podOpen > 0.08) {\n                float wp = u_podMeta.w;\n                float dPodWell = sdRoundBox(p - u_podGeom.xy, u_podGeom.zw + vec2(wp), u_podMeta.x + wp);\n                float podVis = smoothstep(0.18, 0.72, podOpen);\n                float podWellMask = (1.0 - smoothstep(-aa * 0.6, aa * 0.75, dPodWell)) * podVis;\n                vec3 pWellCol = COL_WELL;\n                // Subtle semantic backing inside pod for Done (sage) & Error (crimson)\n                pWellCol = mix(pWellCol, vec3(0.12, 0.26, 0.18), wDone * 0.85);\n                pWellCol = mix(pWellCol, vec3(0.30, 0.12, 0.14), wErr * 0.85);\n                over(outCol, pWellCol, podWellMask * 0.94);\n\n                float pRim = hairline(dPodWell, 0.005, aa * 0.55, aa) * podVis;\n                vec3 pRimCol = mix(COL_SILVER, COL_SAGE_LT, wDone * 0.62);\n                pRimCol = mix(pRimCol, COL_CRIM_LT, wErr * 0.62);\n                over(outCol, pRimCol, pRim * (0.14 + 0.14 * u_hover + 0.16 * (wDone + wErr)));\n            }\n        }\n\n        // 5. Exact analytical 1px machined bevel & optical lighting around sculpted silhouette\n        if (d >= -0.06 && d <= 0.24) {\n            vec2  n          = sdChassisNormal(p, breathe);\n            float u          = fract(atan(p.x, -p.y) / TAU);\n            float topCatch   = clamp(dot(n, keyDir) * 0.5 + 0.5, 0.0, 1.0);\n            float cornerLift = pow(clamp(abs(n.x * n.y) * 2.0, 0.0, 1.0), 0.85);\n            float activeAmt  = clamp(u_hover * 0.45 + wLoad * 0.58 + wStream * 0.65, 0.0, 1.0);\n\n            // Base anodized steel/silver hairline rim\n            float rimMask = hairline(d, 0.0, aa * 0.72, aa);\n            float rimLit  = mix(0.14, 0.36, topCatch * topCatch) + 0.06 * cornerLift;\n            rimLit *= mix(0.92, 1.18, activeAmt);\n            over(outCol, mix(COL_STEEL, COL_SILVER, topCatch), rimMask * rimLit);\n\n            // Single slow feather-tapered silver caustic flowing around curves & concave fillets\n            float spanA = mix(0.24, 0.30, wLoad);\n            float headA = fract(u_phase);\n            float headB = fract(u_phase + 0.5);\n            float cA    = causticArc(u, headA, spanA, 0.068);\n            float cB    = causticArc(u, headB, spanA * 0.62, 0.056) * mix(0.18, 0.40, wLoad + wStream);\n            float cst   = clamp(cA + cB, 0.0, 1.0);\n            float cMask = hairline(d, 0.0, aa * (0.68 + 0.45 * cst), aa);\n            vec3  cCol  = mix(COL_SILVER, COL_SPEC, smoothstep(0.35, 0.95, cA));\n            cCol = mix(cCol, COL_SAGE_LT, wStream * 0.36);\n            float sheen = exp(-max(d, 0.0) * 14.0) * smoothstep(-0.02, 0.015, d);\n            over(outCol, mix(COL_SILVER, COL_SAGE, wStream * 0.30), sheen * cst * mix(0.036, 0.095, activeAmt));\n            over(outCol, cCol, cMask * cst * mix(0.32, 0.72, activeAmt));\n\n            // Cursor-angled subtle bevel specular reflection\n            if (u_hover > 0.005) {\n                vec2  toM = u_mouse - p;\n                float mDist = length(toM);\n                float mProx = exp(-(mDist * mDist) / 2.25);\n                vec2  mDir = toM / max(mDist, 0.001);\n                float mGrz = smoothstep(-0.22, 0.85, dot(n, mDir) * 0.55 + 0.45);\n                float mSpc = mProx * mGrz * u_hover;\n                over(outCol, COL_SPEC, hairline(d, 0.0, aa * 0.85, aa) * mSpc * 0.48);\n                over(outCol, COL_SILVER, exp(-max(d, 0.0) * 12.0) * mSpc * 0.06);\n            }\n\n            // GREEN ACTION: calm sage perimeter trace originating at Done corner pod (u = 0.375)\n            if (u_doneT >= 0.0 && u_doneT < 1.0) {\n                float st    = u_doneT;\n                float sweep = 1.0 - pow(max(1.0 - clamp(st * 1.32, 0.0, 1.0), 0.0001), 2.6);\n                float fade  = smoothstep(0.0, 0.14, st) * (1.0 - smoothstep(0.45, 1.0, st));\n                float distB = abs(wrapDelta(u, 0.375)) * 2.0;\n                float rev   = 1.0 - smoothstep(sweep - 0.30, sweep + 0.09, distB);\n                float ld    = (distB - sweep) * 6.2;\n                float lead  = exp(-(ld * ld)) * (1.0 - smoothstep(0.55, 0.94, sweep));\n                float sMask = hairline(d, 0.0, aa * (0.90 + 0.42 * lead), aa);\n                over(outCol, COL_SAGE, exp(-max(d, 0.0) * 10.5) * rev * fade * 0.14);\n                over(outCol, mix(COL_SAGE, COL_SAGE_LT, 0.25 + 0.42 * lead), sMask * rev * fade * 0.88);\n            }\n\n            // RED ACTION: quiet crimson breathing sigh on error state\n            if (u_errT >= 0.0 && u_errT < 1.0) {\n                float sigh = sin(clamp(u_errT, 0.0, 1.0) * PI);\n                sigh *= sigh;\n                over(outCol, COL_CRIMSON, exp(-max(d, 0.0) * 10.5) * sigh * 0.14);\n                over(outCol, mix(COL_CRIMSON, COL_CRIM_LT, 0.16), hairline(d, 0.0, aa * 0.90, aa) * sigh * 0.82);\n            }\n\n            // Soft resting sage/crimson tint on edge while pinned in Done / Error\n            if (wDone > 0.02) {\n                over(outCol, COL_SAGE, hairline(d, 0.0, aa * 0.72, aa) * wDone * 0.28);\n            }\n            if (wErr > 0.02) {\n                over(outCol, COL_CRIMSON, hairline(d, 0.0, aa * 0.72, aa) * wErr * 0.30);\n            }\n        }\n    }\n\n    // 6. MONOCHROME 7-BIT ASCII CONSTRUCTION SWEEP (On preset change & mount)\n    if (u_sweepT >= 0.0 && u_sweepT < 1.0 && dWell <= 0.12) {\n        float st = u_sweepT;\n        float front = -0.25 + 1.55 * (1.0 - pow(max(1.0 - st, 0.0001), 2.15));\n        vec2  uvBox = (p + vec2(WELL_R)) / (2.0 * WELL_R);\n        float diag  = uvBox.x * 0.32 + uvBox.y * 0.68;\n        float rawRel = diag - front;\n        float leadBand = (1.0 - smoothstep(0.0, 0.24, rawRel)) * smoothstep(-0.26, -0.02, rawRel);\n        float wellClip = 1.0 - smoothstep(0.0, 0.06, dWell);\n        float crest = exp(-(rawRel * rawRel) / 0.0028) * wellClip;\n\n        // Subtle crisp luminous scan line sweeping across socket well\n        over(outCol, mix(COL_SILVER, COL_SPEC, 0.5), crest * 0.18 * (1.0 - smoothstep(0.84, 1.0, st)));\n\n        if (detailFade > 0.15) {\n            vec2 cellSz = vec2(0.145, 0.195);\n            vec2 cellId = floor((p + vec2(WELL_R)) / cellSz);\n            vec2 cellUV = fract((p + vec2(WELL_R)) / cellSz);\n            float isRim = 1.0 - smoothstep(0.02, 0.18, abs(dWell));\n            float stepT = floor(t * 20.0);\n            float rndA  = hash21(cellId + vec2(stepT * 0.73, stepT * 1.19));\n            float rndB  = hash21(cellId * 1.37 + 9.2);\n            float gate  = step(1.0 - mix(0.55, 0.96, isRim), rndB);\n            float env   = leadBand * gate * wellClip * smoothstep(0.0, 0.06, st) * smoothstep(1.0, 0.84, st);\n\n            if (env > 0.015) {\n                float gIdx = 1.0;\n                if (isRim > 0.55) {\n                    gIdx = (rndA > 0.6) ? 5.0 : ((rndA > 0.3) ? 3.0 : 4.0); // + - |\n                } else if (rawRel > 0.08) {\n                    gIdx = (rndA > 0.45) ? 1.0 : 2.0; // . :\n                } else if (rawRel > -0.06) {\n                    gIdx = floor(5.0 + rndA * 10.5);\n                    if (gIdx > 14.0) gIdx = 15.0;\n                } else {\n                    gIdx = (rndA > 0.62) ? 3.0 : ((rndA > 0.28) ? 2.0 : 1.0);\n                }\n                vec2 gUV = (cellUV - 0.5) * 1.08 + 0.5;\n                float gMask = sampleGlyph(gIdx, gUV);\n                float frontBoost = exp(-(rawRel * rawRel) / 0.0036);\n                vec3 gCol = mix(COL_STEEL, COL_SPEC, clamp(frontBoost * 0.85 + isRim * 0.22, 0.0, 1.0));\n                over(outCol, gCol, gMask * env * mix(0.45, 0.92, frontBoost) * detailFade);\n            }\n        }\n    }\n\n    gl_FragColor = outCol;\n}";

function renderSculptedAvatarCanvas2D(ctx, w, h, u) {
            ctx.save();
            ctx.clearRect(0, 0, w, h);

            const dpr = Math.max(u.dpr || 1, 1);
            const ox = u.ox * dpr;
            const oy = u.oy * dpr;
            const unit = u.unit * dpr;

            const rrPath = (cx, cy, hw, hh, r) => {
                const x = ox + (cx - hw) * unit;
                const y = oy + (cy - hh) * unit;
                const bw = hw * 2 * unit;
                const bh = hh * 2 * unit;
                const rad = Math.min(r * unit, bw * 0.5, bh * 0.5);
                ctx.beginPath();
                ctx.moveTo(x + rad, y);
                ctx.arcTo(x + bw, y, x + bw, y + bh, rad);
                ctx.arcTo(x + bw, y + bh, x, y + bh, rad);
                ctx.arcTo(x, y + bh, x, y, rad);
                ctx.arcTo(x, y, x + bw, y, rad);
                ctx.closePath();
            };

            // Shadow + main machined-graphite disc
            ctx.fillStyle = 'rgba(0,0,0,0.34)';
            ctx.beginPath();
            ctx.arc(ox, oy + 0.10 * unit, 0.94 * unit, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#252930';
            ctx.beginPath();
            ctx.arc(ox, oy, 0.94 * unit, 0, Math.PI * 2);
            ctx.fill();

            // Reshaping corner/side pod chassis
            if (u.podOpen > 0.08) {
                const bp = u.bossPad;
                rrPath(u.podCx, u.podCy, u.podHw + bp, u.podHh + bp, u.podR + bp);
                ctx.fill();
            }

            // Hairline silver bevel
            ctx.strokeStyle = 'rgba(202, 209, 220, 0.30)';
            ctx.lineWidth = Math.max(1, 1.1 * dpr);
            ctx.beginPath();
            ctx.arc(ox, oy, 0.94 * unit, 0, Math.PI * 2);
            ctx.stroke();

            // Main recessed circular socket well
            ctx.fillStyle = '#15171c';
            ctx.beginPath();
            ctx.arc(ox, oy, 0.74 * unit, 0, Math.PI * 2);
            ctx.fill();

            // Subtle orbital loading arc inside socket well
            if (u.state === 'loading' || u.state === 'streaming') {
                const ang = u.phase * Math.PI * 4.8;
                ctx.strokeStyle = u.state === 'streaming'
                    ? 'rgba(134, 210, 165, 0.72)'
                    : 'rgba(218, 223, 232, 0.65)';
                ctx.lineWidth = Math.max(1.2, 1.5 * dpr);
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.arc(ox, oy, 0.69 * unit, ang - 0.9, ang + 0.55);
                ctx.stroke();
            }

            // Recessed pod well
            if (u.podOpen > 0.22) {
                const wp = u.wellPad;
                rrPath(u.podCx, u.podCy, u.podHw + wp, u.podHh + wp, u.podR + wp);
                ctx.fillStyle = u.state === 'done' ? '#1f422e' : (u.state === 'error' ? '#4d1f24' : '#15171c');
                ctx.fill();
            }

            // Semantic rim flash
            if (u.doneT >= 0 && u.doneT < 1) {
                ctx.strokeStyle = 'rgba(82, 180, 125, ' + (Math.sin(u.doneT * Math.PI) * 0.8).toFixed(3) + ')';
                ctx.lineWidth = 1.6 * dpr;
                ctx.beginPath();
                ctx.arc(ox, oy, 0.94 * unit, 0, Math.PI * 2);
                ctx.stroke();
            }
            if (u.errT >= 0 && u.errT < 1) {
                ctx.strokeStyle = 'rgba(199, 79, 89, ' + (Math.sin(u.errT * Math.PI) * 0.8).toFixed(3) + ')';
                ctx.lineWidth = 1.6 * dpr;
                ctx.beginPath();
                ctx.arc(ox, oy, 0.94 * unit, 0, Math.PI * 2);
                ctx.stroke();
            }

            ctx.restore();
        }

class WebGLSculptedAvatar {
            constructor(container, options = {}) {
                this.host = typeof container === 'string' ? document.querySelector(container) : container;
                if (!this.host) throw new Error('WebGLSculptedAvatar: container not found');

                this.size = typeof options.size === 'number' ? Math.max(32, options.size) : 172;
                this.preset = this._normalizePreset(options.preset || 'deepseek');
                this.state = this._normalizeState(options.state || 'loading');
                this.cycleOnClick = options.cycleOnClick !== undefined ? Boolean(options.cycleOnClick) : true;
                this.maxDpr = typeof options.maxDpr === 'number' ? options.maxDpr : 2.0;
                this.onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;
                this.onPresetChange = typeof options.onPresetChange === 'function' ? options.onPresetChange : null;
                this.onClick = typeof options.onClick === 'function' ? options.onClick : null;
                this._uid = 'wsa-' + Math.random().toString(36).slice(2, 9);

                // Normalized sculpting proportions (1.0 = container size * 0.5)
                this.bossPad = 0.088;
                this.wellPad = 0.018;

                // Continuous motion & spring-reshaped pod state
                this.time = 0;
                this.phase = 0;
                this.currentSpeed = 0.14;
                this.hoverTarget = 0;
                this.hoverVal = 0;
                this.mouseX = 0;
                this.mouseY = 0;
                this.mouseTargetX = 0;
                this.mouseTargetY = 0;

                const initShape = this._getTargetPodShape(this.state);
                this.podCx = initShape.cx;
                this.podCy = initShape.cy;
                this.podHw = initShape.hw;
                this.podHh = initShape.hh;
                this.podR = initShape.r;
                this.podOpen = initShape.open;

                this.wLoad = this.state === 'loading' ? 1 : 0;
                this.wStream = this.state === 'streaming' ? 1 : 0;
                this.wDone = this.state === 'done' ? 1 : 0;
                this.wErr = this.state === 'error' ? 1 : 0;

                // One-shot effect clocks (-1 inactive)
                this.doneT = -1;
                this.errT = -1;
                this.sweepT = 0.0; // Subtle ASCII construction sweep on initial mount
                this._swapPending = false;
                this._pendingPreset = this.preset;

                this.dpr = 1;
                this.padLeft = 0;
                this.padRight = 0;
                this.padTop = 0;
                this.padBottom = 0;

                this.gl = null;
                this.program = null;
                this.buffer = null;
                this.atlasTex = null;
                this.shaders = [];
                this.locs = null;
                this.ctx2d = null;
                this.useWebGL = false;

                this._rafId = null;
                this._lastTime = 0;
                this._destroyed = false;

                this._injectScopedStyles();
                this._mountDOM();
                this._initRenderer();
                this._bindEvents();
                this._resize();
                this._applyStateClasses();
                this._renderEmblemSVG(this.preset);
                this._syncPodDOM();
                this.start();
            }

            _normalizePreset(p) {
                return (p === 'core' || p === 'orbit') ? p : 'deepseek';
            }

            _normalizeState(s) {
                return (s === 'idle' || s === 'streaming' || s === 'done' || s === 'error') ? s : 'loading';
            }

            _getTargetPodShape(state) {
                // Normalized coordinates relative to main medallion center (0, 0), radius 0.94
                if (state === 'idle') {
                    return { cx: 0.44, cy: 0.44, hw: 0.14, hh: 0.14, r: 0.14, open: 0.0 };
                }
                if (state === 'streaming') {
                    // Organically stretches horizontally into a sleek speech-activity capsule wing
                    return { cx: 0.88, cy: 0.68, hw: 0.43, hh: 0.25, r: 0.25, open: 1.0 };
                }
                // loading / done / error: bottom-right protruding corner pod sitting halfway outside
                return { cx: 0.72, cy: 0.70, hw: 0.27, hh: 0.27, r: 0.27, open: 1.0 };
            }

            _injectScopedStyles() {
                if (typeof document === 'undefined') return;
                if (document.getElementById('wsa-scoped-styles')) return;
                const style = document.createElement('style');
                style.id = 'wsa-scoped-styles';
                style.textContent = [
                    '.wsa-root{position:relative;display:inline-flex;align-items:center;justify-content:center;overflow:visible;user-select:none;font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;touch-action:manipulation;-webkit-tap-highlight-color:transparent;outline:none;border-radius:999px;}',
                    '.wsa-root.is-interactive{cursor:pointer;}',
                    '.wsa-root:focus-visible{box-shadow:0 0 0 2px rgba(220,226,236,0.48);}',
                    '.wsa-canvas{position:absolute;z-index:1;pointer-events:none;display:block;background:transparent;}',
                    /* Inner preset emblem socket */
                    '.wsa-emblem-slot{position:relative;z-index:2;width:72%;height:72%;display:flex;align-items:center;justify-content:center;pointer-events:none;transition:opacity 0.2s ease,transform 0.34s cubic-bezier(0.22,1,0.36,1);}',
                    '.wsa-emblem-slot.is-swapping{opacity:0;transform:scale(0.90);}',
                    '.wsa-emblem-svg{display:block;width:90%;height:90%;overflow:visible;}',
                    /* Calm DeepSeek whale living motion */
                    '.wsa-root.state-loading .wsa-whale-body{transform-origin:50% 52%;animation:wsa-float 3.4s ease-in-out infinite;}',
                    '.wsa-root.state-streaming .wsa-whale-body{transform-origin:50% 52%;animation:wsa-stream-bob 1.5s ease-in-out infinite;}',
                    '.wsa-root.state-idle .wsa-whale-body{transform-origin:50% 52%;animation:wsa-float 6.2s ease-in-out infinite;}',
                    '.wsa-whale-eye{transform-box:fill-box;transform-origin:center;animation:wsa-blink 5.2s ease-in-out infinite;}',
                    '.wsa-spout{opacity:0;fill:#a8d4bc;}',
                    '.wsa-root.state-loading .wsa-spout-1{animation:wsa-spout 2.2s ease-out infinite;}',
                    '.wsa-root.state-loading .wsa-spout-2{animation:wsa-spout 2.2s ease-out 0.38s infinite;}',
                    '.wsa-root.state-streaming .wsa-spout-1{animation:wsa-spout 1.3s ease-out infinite;}',
                    '.wsa-root.state-streaming .wsa-spout-2{animation:wsa-spout 1.3s ease-out 0.22s infinite;}',
                    /* Core & Orbit subtle preset motions */
                    '.wsa-core-dot{fill:#7ec49c;transition:opacity 0.25s ease;}',
                    '.wsa-root.state-loading .wsa-core-group{transform-origin:50px 50px;animation:wsa-breathe 2.6s ease-in-out infinite;}',
                    '.wsa-root.state-streaming .wsa-core-group{transform-origin:50px 50px;animation:wsa-breathe 1.3s ease-in-out infinite;}',
                    '.wsa-orbit-ring-1{transform-origin:50px 50px;animation:wsa-spin-slow 7.5s linear infinite;}',
                    '.wsa-orbit-ring-2{transform-origin:50px 50px;animation:wsa-spin-slow 11s linear reverse infinite;}',
                    '.wsa-root.state-idle .wsa-orbit-ring-1{animation-duration:18s;}',
                    '.wsa-root.state-idle .wsa-orbit-ring-2{animation-duration:26s;}',
                    /* Reshaping corner/side pod overlay synced pixel-for-pixel to WebGL socket */
                    '.wsa-pod{position:absolute;left:0;top:0;z-index:3;display:flex;align-items:center;justify-content:center;pointer-events:none;box-sizing:border-box;overflow:hidden;will-change:transform,width,height,opacity;}',
                    '.wsa-pod-icon{position:absolute;inset:0;margin:auto;width:72%;height:72%;opacity:0;transform:scale(0.76);transition:opacity 0.22s ease,transform 0.3s cubic-bezier(0.22,1,0.36,1);}',
                    '.wsa-root.state-loading .wsa-pod-load{opacity:1;transform:scale(1);}',
                    '.wsa-root.state-streaming .wsa-pod-stream{opacity:1;transform:scale(1);width:78%;height:68%;}',
                    '.wsa-root.state-done .wsa-pod-done{opacity:1;transform:scale(1);}',
                    '.wsa-root.state-error .wsa-pod-error{opacity:1;transform:scale(1);}',
                    /* Loading micro-spinner */
                    '.wsa-spin-arc{transform-origin:12px 12px;animation:wsa-spin-fast 1.25s linear infinite;}',
                    /* Streaming calm sage vertical bars */
                    '.wsa-bar{fill:#86d2a5;transform-box:fill-box;transform-origin:center;}',
                    '.wsa-root.state-streaming .wsa-bar-1{animation:wsa-bar 1.05s ease-in-out infinite;}',
                    '.wsa-root.state-streaming .wsa-bar-2{animation:wsa-bar 1.05s ease-in-out 0.18s infinite;}',
                    '.wsa-root.state-streaming .wsa-bar-3{animation:wsa-bar 1.05s ease-in-out 0.36s infinite;}',
                    /* Signature draw-on muted sage checkmark */
                    '.wsa-check-path{stroke-dasharray:22;stroke-dashoffset:22;transition:stroke-dashoffset 0s linear 0.2s;}',
                    '.wsa-root.state-done .wsa-check-path{stroke-dashoffset:0;transition:stroke-dashoffset 0.38s cubic-bezier(0.22,1,0.36,1) 0.08s;}',
                    /* Keyframes */
                    '@keyframes wsa-float{0%,100%{transform:translateY(0px) rotate(0deg);}50%{transform:translateY(-2.4px) rotate(-1.6deg);}}',
                    '@keyframes wsa-stream-bob{0%,100%{transform:translateY(0px) scale(1);}50%{transform:translateY(-1.8px) scale(1.03);}}',
                    '@keyframes wsa-blink{0%,44%,48%,100%{transform:scaleY(1);}46%{transform:scaleY(0.14);}}',
                    '@keyframes wsa-spout{0%{opacity:0;transform:translate(0px,3px) scale(0.55);}32%{opacity:0.85;}100%{opacity:0;transform:translate(-2px,-6.5px) scale(1.1);}}',
                    '@keyframes wsa-breathe{0%,100%{transform:scale(1);}50%{transform:scale(1.055);}}',
                    '@keyframes wsa-spin-fast{from{transform:rotate(0deg);}to{transform:rotate(360deg);}}',
                    '@keyframes wsa-spin-slow{from{transform:rotate(0deg);}to{transform:rotate(360deg);}}',
                    '@keyframes wsa-bar{0%,100%{transform:scaleY(0.45);opacity:0.65;}50%{transform:scaleY(1);opacity:1;}}'
                ].join('');
                document.head.appendChild(style);
            }

            _mountDOM() {
                this.host.innerHTML = '';

                this.root = document.createElement('div');
                this.root.className = 'wsa-root' + (this.cycleOnClick ? ' is-interactive' : '');
                this.root.style.width = this.size + 'px';
                this.root.style.height = this.size + 'px';
                this.root.setAttribute('role', this.cycleOnClick ? 'button' : 'img');
                if (this.cycleOnClick) {
                    this.root.setAttribute('tabindex', '0');
                }
                this.root.setAttribute('aria-label', this._buildAriaLabel());

                this.emblemSlot = document.createElement('div');
                this.emblemSlot.className = 'wsa-emblem-slot';
                this.emblemSlot.setAttribute('aria-hidden', 'true');

                this.podEl = document.createElement('div');
                this.podEl.className = 'wsa-pod';
                this.podEl.setAttribute('aria-hidden', 'true');
                this.podEl.innerHTML = [
                    /* Loading micro-spinner (brushed silver ring + tiny sage lead dot) */
                    '<svg class="wsa-pod-icon wsa-pod-load" viewBox="0 0 24 24" fill="none">',
                    '  <circle cx="12" cy="12" r="7.4" stroke="rgba(220,226,236,0.18)" stroke-width="2.1"/>',
                    '  <g class="wsa-spin-arc">',
                    '    <path d="M12 4.6a7.4 7.4 0 0 1 7.4 7.4" stroke="#e2e7ef" stroke-width="2.1" stroke-linecap="round"/>',
                    '    <circle cx="19.4" cy="12" r="1.5" fill="#7ec49c"/>',
                    '  </g>',
                    '</svg>',
                    /* Streaming horizontal calm sage bars */
                    '<svg class="wsa-pod-icon wsa-pod-stream" viewBox="0 0 36 18" fill="none">',
                    '  <rect class="wsa-bar wsa-bar-1" x="8" y="4.5" width="3.4" height="9" rx="1.7"/>',
                    '  <rect class="wsa-bar wsa-bar-2" x="16.3" y="2.5" width="3.4" height="13" rx="1.7"/>',
                    '  <rect class="wsa-bar wsa-bar-3" x="24.6" y="4.5" width="3.4" height="9" rx="1.7"/>',
                    '</svg>',
                    /* Done signature draw-on muted sage checkmark */
                    '<svg class="wsa-pod-icon wsa-pod-done" viewBox="0 0 24 24" fill="none" stroke="#d9f4e4" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round">',
                    '  <path class="wsa-check-path" d="M5.5 12.6l4.2 4.2L18.5 7.6"/>',
                    '</svg>',
                    /* Error calm muted crimson cross */
                    '<svg class="wsa-pod-icon wsa-pod-error" viewBox="0 0 24 24" fill="none" stroke="#f5c6ca" stroke-width="2.6" stroke-linecap="round">',
                    '  <path d="M7.5 7.5l9 9M16.5 7.5l-9 9"/>',
                    '</svg>'
                ].join('');

                this.root.appendChild(this.emblemSlot);
                this.root.appendChild(this.podEl);
                this.host.appendChild(this.root);
            }

            _buildAriaLabel() {
                const nameMap = { deepseek: 'DeepSeek', core: 'Core', orbit: 'Orbit' };
                const stateMap = {
                    idle: 'ready',
                    loading: 'loading',
                    streaming: 'responding',
                    done: 'completed',
                    error: 'error'
                };
                return (nameMap[this.preset] || 'Agent') + ' avatar — ' + (stateMap[this.state] || this.state);
            }

            _renderEmblemSVG(preset) {
                const id = this._uid;
                if (preset === 'core') {
                    this.emblemSlot.innerHTML = [
                        '<svg class="wsa-emblem-svg" viewBox="0 0 100 100" fill="none">',
                        '  <defs>',
                        '    <linearGradient id="' + id + '-c1" x1="20" y1="15" x2="80" y2="55" gradientUnits="userSpaceOnUse">',
                        '      <stop offset="0%" stop-color="#f0f3f8"/><stop offset="100%" stop-color="#b7c0ce"/>',
                        '    </linearGradient>',
                        '    <linearGradient id="' + id + '-c2" x1="20" y1="45" x2="52" y2="88" gradientUnits="userSpaceOnUse">',
                        '      <stop offset="0%" stop-color="#8c95a6"/><stop offset="100%" stop-color="#58606e"/>',
                        '    </linearGradient>',
                        '    <linearGradient id="' + id + '-c3" x1="50" y1="45" x2="82" y2="84" gradientUnits="userSpaceOnUse">',
                        '      <stop offset="0%" stop-color="#cbd2de"/><stop offset="100%" stop-color="#7c8596"/>',
                        '    </linearGradient>',
                        '  </defs>',
                        '  <g class="wsa-core-group">',
                        '    <path d="M50 16 L80 33 L50 50 L20 33 Z" fill="url(#' + id + '-c1)" stroke="#15171c" stroke-width="2.2" stroke-linejoin="round"/>',
                        '    <path d="M20 33 L50 50 L50 84 L20 67 Z" fill="url(#' + id + '-c2)" stroke="#15171c" stroke-width="2.2" stroke-linejoin="round"/>',
                        '    <path d="M80 33 L50 50 L50 84 L80 67 Z" fill="url(#' + id + '-c3)" stroke="#15171c" stroke-width="2.2" stroke-linejoin="round"/>',
                        '    <circle class="wsa-core-dot" cx="50" cy="50" r="4.8" stroke="#15171c" stroke-width="2"/>',
                        '  </g>',
                        '</svg>'
                    ].join('');
                    return;
                }
                if (preset === 'orbit') {
                    this.emblemSlot.innerHTML = [
                        '<svg class="wsa-emblem-svg" viewBox="0 0 100 100" fill="none">',
                        '  <defs>',
                        '    <radialGradient id="' + id + '-og" cx="38%" cy="32%" r="70%">',
                        '      <stop offset="0%" stop-color="#f2f5fa"/><stop offset="100%" stop-color="#8790a0"/>',
                        '    </radialGradient>',
                        '  </defs>',
                        '  <g class="wsa-orbit-ring-1">',
                        '    <ellipse cx="50" cy="50" rx="34" ry="13.5" transform="rotate(-28 50 50)" stroke="rgba(220,226,236,0.72)" stroke-width="2.8"/>',
                        '    <circle cx="80" cy="34" r="3.6" fill="#7ec49c"/>',
                        '  </g>',
                        '  <g class="wsa-orbit-ring-2">',
                        '    <ellipse cx="50" cy="50" rx="34" ry="13.5" transform="rotate(34 50 50)" stroke="rgba(165,174,188,0.45)" stroke-width="2.2"/>',
                        '    <circle cx="22" cy="31" r="2.6" fill="#dce2ec"/>',
                        '  </g>',
                        '  <circle cx="50" cy="50" r="10.5" fill="url(#' + id + '-og)" stroke="#15171c" stroke-width="2.4"/>',
                        '</svg>'
                    ].join('');
                    return;
                }
                // Default: "deepseek" sculpted monochrome silver-graphite whale silhouette
                this.emblemSlot.innerHTML = [
                    '<svg class="wsa-emblem-svg" viewBox="0 0 100 100" fill="none">',
                    '  <defs>',
                    '    <linearGradient id="' + id + '-wb" x1="22" y1="24" x2="78" y2="74" gradientUnits="userSpaceOnUse">',
                    '      <stop offset="0%" stop-color="#eff3f8"/>',
                    '      <stop offset="52%" stop-color="#c4ccd9"/>',
                    '      <stop offset="100%" stop-color="#7c8596"/>',
                    '    </linearGradient>',
                    '    <linearGradient id="' + id + '-wf" x1="40" y1="56" x2="55" y2="75" gradientUnits="userSpaceOnUse">',
                    '      <stop offset="0%" stop-color="#dce2ec"/>',
                    '      <stop offset="100%" stop-color="#8992a3"/>',
                    '    </linearGradient>',
                    '  </defs>',
                    '  <g class="wsa-whale-body">',
                    '    <!-- Minimal telemetry blowhole droplets during loading/streaming -->',
                    '    <circle class="wsa-spout wsa-spout-1" cx="55.5" cy="24" r="2.3"/>',
                    '    <circle class="wsa-spout wsa-spout-2" cx="62" cy="18" r="1.6"/>',
                    '    <!-- Sleek stylized whale body + flared tail flukes -->',
                    '    <path d="M 11 29 C 14 25, 18 28, 20.5 33.5 C 22.5 28.5, 26.5 24, 30.5 27.5 C 28.5 32.5, 25 38, 26.5 43.5 C 28 49, 34 46, 41 39.5 C 50 31.5, 63 30, 73 35.5 C 82 40.5, 87 49.5, 86 58 C 85 65.5, 76.5 70, 63.5 70.5 C 47.5 71, 31.5 67.5, 22.5 58.5 C 16 52, 15 44, 17 38 C 15 34.5, 9.5 32, 11 29 Z" fill="url(#' + id + '-wb)"/>',
                    '    <!-- Subtle curved smiling mouth notch -->',
                    '    <path d="M 85 59.5 C 79 62.2, 71 62, 64.5 59" stroke="#15171c" stroke-width="2.4" stroke-linecap="round"/>',
                    '    <!-- Layered pectoral fin separated by a milled socket groove -->',
                    '    <path d="M 55.5 58.5 C 53 67.5, 45.5 74.5, 39.5 73.5 C 41.5 67.5, 43.5 62.5, 46 58.2 Z" fill="url(#' + id + '-wf)" stroke="#15171c" stroke-width="2.5" stroke-linejoin="round"/>',
                    '    <!-- Recessed eye dot with calm occasional blink -->',
                    '    <ellipse class="wsa-whale-eye" cx="72.5" cy="49.5" rx="2.9" ry="2.9" fill="#15171c"/>',
                    '  </g>',
                    '</svg>'
                ].join('');
            }

            _applyStateClasses() {
                if (!this.root) return;
                this.root.classList.remove('state-idle', 'state-loading', 'state-streaming', 'state-done', 'state-error');
                this.root.classList.add('state-' + this.state);
                this.root.setAttribute('aria-label', this._buildAriaLabel());
            }

            _createStyledCanvas() {
                const c = document.createElement('canvas');
                c.className = 'wsa-canvas';
                c.setAttribute('aria-hidden', 'true');
                return c;
            }

            _initRenderer() {
                this.canvas = this._createStyledCanvas();
                this.root.insertBefore(this.canvas, this.root.firstChild);

                if (this._initWebGL(this.canvas)) {
                    this.useWebGL = true;
                } else {
                    this._swapToCanvas2D();
                }
            }

            _swapToCanvas2D() {
                if (this.canvas && this.canvas.parentNode) {
                    this.canvas.parentNode.removeChild(this.canvas);
                }
                this.canvas = this._createStyledCanvas();
                this.root.insertBefore(this.canvas, this.root.firstChild);
                this.ctx2d = this.canvas.getContext('2d');
                this.useWebGL = false;
                this._resize();
            }

            // Procedural 16-cell power-of-two (512x64) 7-bit ASCII font atlas (zero external assets)
            _buildGlyphAtlas(gl) {
                const cw = 32;
                const ch = 64;
                const atlas = document.createElement('canvas');
                atlas.width = cw * 16;
                atlas.height = ch;
                const ctx = atlas.getContext('2d');
                if (!ctx) return null;

                ctx.clearRect(0, 0, atlas.width, atlas.height);
                ctx.fillStyle = '#ffffff';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.font = '600 34px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

                const glyphs = ['', '.', ':', '-', '|', '+', '/', '\\', '=', '0', '1', 'x', '[', ']', '#', '>'];
                for (let i = 1; i < glyphs.length; i++) {
                    const cx = i * cw + cw * 0.5;
                    const cy = ch * 0.5;
                    if (i === 1) {
                        ctx.fillRect(cx - 2.6, cy - 2.6, 5.2, 5.2);
                    } else if (i === 2) {
                        ctx.fillRect(cx - 2.5, cy - 9.0, 5.0, 5.0);
                        ctx.fillRect(cx - 2.5, cy + 4.0, 5.0, 5.0);
                    } else if (i === 3) {
                        ctx.fillRect(cx - 9.0, cy - 1.8, 18.0, 3.6);
                    } else if (i === 4) {
                        ctx.fillRect(cx - 1.8, cy - 16.0, 3.6, 32.0);
                    } else if (i === 5) {
                        ctx.fillRect(cx - 8.5, cy - 1.8, 17.0, 3.6);
                        ctx.fillRect(cx - 1.8, cy - 9.5, 3.6, 19.0);
                    } else if (i === 8) {
                        ctx.fillRect(cx - 8.5, cy - 5.2, 17.0, 3.0);
                        ctx.fillRect(cx - 8.5, cy + 2.2, 17.0, 3.0);
                    } else {
                        ctx.fillText(glyphs[i], cx, cy + 1.0);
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
                        u_vp:      gl.getUniformLocation(program, 'u_vp'),
                        u_origin:  gl.getUniformLocation(program, 'u_origin'),
                        u_unit:    gl.getUniformLocation(program, 'u_unit'),
                        u_dpr:     gl.getUniformLocation(program, 'u_dpr'),
                        u_time:    gl.getUniformLocation(program, 'u_time'),
                        u_phase:   gl.getUniformLocation(program, 'u_phase'),
                        u_hover:   gl.getUniformLocation(program, 'u_hover'),
                        u_mouse:   gl.getUniformLocation(program, 'u_mouse'),
                        u_podGeom: gl.getUniformLocation(program, 'u_podGeom'),
                        u_podMeta: gl.getUniformLocation(program, 'u_podMeta'),
                        u_stateW:  gl.getUniformLocation(program, 'u_stateW'),
                        u_doneT:   gl.getUniformLocation(program, 'u_doneT'),
                        u_errT:    gl.getUniformLocation(program, 'u_errT'),
                        u_sweepT:  gl.getUniformLocation(program, 'u_sweepT')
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
                this._onVisibility = () => {
                    if (document.hidden) this.stop();
                    else if (!this._destroyed) this.start();
                };
                window.addEventListener('resize', this._onResize);
                document.addEventListener('visibilitychange', this._onVisibility);
                if (typeof ResizeObserver !== 'undefined') {
                    this._ro = new ResizeObserver(this._onResize);
                    this._ro.observe(this.host);
                }

                this._onPointerMove = (e) => {
                    const rect = this.root.getBoundingClientRect();
                    const unit = Math.max(rect.width * 0.5, 12);
                    const nx = (e.clientX - (rect.left + rect.width * 0.5)) / unit;
                    const ny = (e.clientY - (rect.top + rect.height * 0.5)) / unit;
                    if (this.hoverVal < 0.04) {
                        this.mouseX = nx;
                        this.mouseY = ny;
                    }
                    this.mouseTargetX = nx;
                    this.mouseTargetY = ny;
                    if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
                        this.hoverTarget = 1;
                    }
                };
                this._onPointerLeave = () => {
                    this.hoverTarget = 0;
                };
                this._onActivate = () => {
                    if (this.onClick) this.onClick(this.state, this.preset);
                    if (this.cycleOnClick) {
                        const order = ['loading', 'streaming', 'done', 'idle'];
                        const idx = order.indexOf(this.state);
                        const next = order[(idx + 1) % order.length];
                        this.setState(next);
                    }
                };
                this._onKeyDown = (e) => {
                    if (this.cycleOnClick && (e.key === ' ' || e.key === 'Enter')) {
                        e.preventDefault();
                        this._onActivate();
                    }
                };

                this.root.addEventListener('pointermove', this._onPointerMove);
                this.root.addEventListener('pointerleave', this._onPointerLeave);
                this.root.addEventListener('click', this._onActivate);
                this.root.addEventListener('keydown', this._onKeyDown);
            }

            _resize() {
                if (!this.root || !this.canvas) return;
                this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
                const s = this.size;
                // Proportional bleed around host so protruding corner/side pods & drop shadow never clip
                this.padLeft = Math.ceil(s * 0.22);
                this.padTop = Math.ceil(s * 0.20);
                this.padRight = Math.ceil(s * 0.56);
                this.padBottom = Math.ceil(s * 0.42);

                const cssW = s + this.padLeft + this.padRight;
                const cssH = s + this.padTop + this.padBottom;
                this.canvas.style.left = -this.padLeft + 'px';
                this.canvas.style.top = -this.padTop + 'px';
                this.canvas.style.width = cssW + 'px';
                this.canvas.style.height = cssH + 'px';

                const pw = Math.max(48, Math.round(cssW * this.dpr));
                const ph = Math.max(48, Math.round(cssH * this.dpr));
                if (this.canvas.width !== pw || this.canvas.height !== ph) {
                    this.canvas.width = pw;
                    this.canvas.height = ph;
                    if (this.useWebGL && this.gl) {
                        this.gl.viewport(0, 0, pw, ph);
                    }
                }
            }

            _syncPodDOM() {
                if (!this.podEl) return;
                const unit = this.size * 0.5;
                const pw = this.podHw * 2 * unit;
                const ph = this.podHh * 2 * unit;
                const x = (this.size * 0.5 + this.podCx * unit) - pw * 0.5;
                const y = (this.size * 0.5 + this.podCy * unit) - ph * 0.5;
                const vis = Math.max(0, Math.min(1, (this.podOpen - 0.35) / 0.50));
                this.podEl.style.width = pw.toFixed(2) + 'px';
                this.podEl.style.height = ph.toFixed(2) + 'px';
                this.podEl.style.borderRadius = (this.podR * unit).toFixed(2) + 'px';
                this.podEl.style.transform = 'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0)';
                this.podEl.style.opacity = vis.toFixed(3);
            }

            setState(nextState) {
                if (this._destroyed) return;
                const norm = this._normalizeState(nextState);
                if (norm === this.state) {
                    if (norm === 'done') this.doneT = 0.0;
                    if (norm === 'error') this.errT = 0.0;
                    return;
                }
                this.state = norm;
                if (norm === 'done') {
                    this.errT = -1;
                    this.doneT = 0.0;
                } else if (norm === 'error') {
                    this.doneT = -1;
                    this.errT = 0.0;
                }
                this._applyStateClasses();
                if (this.onStateChange) this.onStateChange(this.state);
            }

            setPreset(nextPreset) {
                if (this._destroyed) return;
                const norm = this._normalizePreset(nextPreset);
                if (norm === this.preset && !this._swapPending) {
                    this.sweepT = 0.0;
                    return;
                }
                this._pendingPreset = norm;
                this._swapPending = true;
                this.sweepT = 0.0;
                if (this.emblemSlot) this.emblemSlot.classList.add('is-swapping');
                if (norm !== this.preset) {
                    this.preset = norm;
                    this._applyStateClasses();
                    if (this.onPresetChange) this.onPresetChange(this.preset);
                }
            }

            triggerSweep() {
                if (this._destroyed) return;
                this.sweepT = 0.0;
            }

            start() {
                if (this._destroyed || this._rafId !== null) return;
                this._lastTime = performance.now();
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
                if (this._destroyed) return;

                const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTime) / 1000));
                this._lastTime = now;
                this.time += dt;

                // Smooth exponential damping (frame-rate independent, never snappy)
                const kHover = 1 - Math.exp(-dt * 5.2);
                const kShape = 1 - Math.exp(-dt * 8.2);
                const kBlend = 1 - Math.exp(-dt * 6.8);

                this.hoverVal += (this.hoverTarget - this.hoverVal) * kHover;
                this.mouseX += (this.mouseTargetX - this.mouseX) * (1 - Math.exp(-dt * 7.5));
                this.mouseY += (this.mouseTargetY - this.mouseY) * (1 - Math.exp(-dt * 7.5));

                const target = this._getTargetPodShape(this.state);
                this.podCx += (target.cx - this.podCx) * kShape;
                this.podCy += (target.cy - this.podCy) * kShape;
                this.podHw += (target.hw - this.podHw) * kShape;
                this.podHh += (target.hh - this.podHh) * kShape;
                this.podR += (target.r - this.podR) * kShape;
                this.podOpen += (target.open - this.podOpen) * kShape;
                this._syncPodDOM();

                this.wLoad += ((this.state === 'loading' ? 1 : 0) - this.wLoad) * kBlend;
                this.wStream += ((this.state === 'streaming' ? 1 : 0) - this.wStream) * kBlend;
                this.wDone += ((this.state === 'done' ? 1 : 0) - this.wDone) * kBlend;
                this.wErr += ((this.state === 'error' ? 1 : 0) - this.wErr) * kBlend;

                // Continuous caustic phase integration (zero phase snap between states)
                const baseSpeed = this.state === 'loading' ? 0.145
                    : (this.state === 'streaming' ? 0.215
                        : (this.state === 'idle' ? 0.045 : 0.068));
                const targetSpeed = baseSpeed + 0.025 * this.hoverVal;
                this.currentSpeed += (targetSpeed - this.currentSpeed) * (1 - Math.exp(-dt * 3.2));
                this.phase = (this.phase + dt * this.currentSpeed) % 1000.0;

                // One-shot effect clocks
                if (this.doneT >= 0) {
                    this.doneT += dt * 0.72;
                    if (this.doneT >= 1.0) this.doneT = -1;
                }
                if (this.errT >= 0) {
                    this.errT += dt * 0.88;
                    if (this.errT >= 1.0) this.errT = -1;
                }
                if (this.sweepT >= 0) {
                    this.sweepT += dt / 0.62;
                    // Swap SVG emblem seamlessly behind the diagonal ASCII crest
                    if (this._swapPending && this.sweepT >= 0.34) {
                        this._renderEmblemSVG(this._pendingPreset);
                        if (this.emblemSlot) this.emblemSlot.classList.remove('is-swapping');
                        this._swapPending = false;
                    }
                    if (this.sweepT >= 1.0) {
                        this.sweepT = -1;
                        if (this._swapPending) {
                            this._renderEmblemSVG(this._pendingPreset);
                            if (this.emblemSlot) this.emblemSlot.classList.remove('is-swapping');
                            this._swapPending = false;
                        }
                    }
                }

                const ox = this.padLeft + this.size * 0.5;
                const oy = this.padTop + this.size * 0.5;
                const unit = this.size * 0.5;

                if (this.useWebGL && this.gl) {
                    const gl = this.gl;
                    const L = this.locs;
                    gl.activeTexture(gl.TEXTURE0);
                    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
                    gl.clear(gl.COLOR_BUFFER_BIT);
                    gl.uniform2f(L.u_vp, this.canvas.width, this.canvas.height);
                    gl.uniform2f(L.u_origin, ox, oy);
                    gl.uniform1f(L.u_unit, unit);
                    gl.uniform1f(L.u_dpr, this.dpr);
                    gl.uniform1f(L.u_time, this.time);
                    gl.uniform1f(L.u_phase, this.phase);
                    gl.uniform1f(L.u_hover, this.hoverVal);
                    gl.uniform2f(L.u_mouse, this.mouseX, this.mouseY);
                    gl.uniform4f(L.u_podGeom, this.podCx, this.podCy, this.podHw, this.podHh);
                    gl.uniform4f(L.u_podMeta, this.podR, this.podOpen, this.bossPad, this.wellPad);
                    gl.uniform4f(L.u_stateW, this.wLoad, this.wStream, this.wDone, this.wErr);
                    gl.uniform1f(L.u_doneT, this.doneT);
                    gl.uniform1f(L.u_errT, this.errT);
                    gl.uniform1f(L.u_sweepT, this.sweepT);
                    gl.drawArrays(gl.TRIANGLES, 0, 6);
                } else if (this.ctx2d) {
                    renderSculptedAvatarCanvas2D(this.ctx2d, this.canvas.width, this.canvas.height, {
                        dpr: this.dpr,
                        ox: ox,
                        oy: oy,
                        unit: unit,
                        phase: this.phase,
                        state: this.state,
                        podCx: this.podCx,
                        podCy: this.podCy,
                        podHw: this.podHw,
                        podHh: this.podHh,
                        podR: this.podR,
                        podOpen: this.podOpen,
                        bossPad: this.bossPad,
                        wellPad: this.wellPad,
                        doneT: this.doneT,
                        errT: this.errT
                    });
                }

                this._rafId = requestAnimationFrame((t) => this._tick(t));
            }

            destroy() {
                this._destroyed = true;
                this.stop();
                if (this._ro) this._ro.disconnect();
                window.removeEventListener('resize', this._onResize);
                document.removeEventListener('visibilitychange', this._onVisibility);
                if (this.root) {
                    this.root.removeEventListener('pointermove', this._onPointerMove);
                    this.root.removeEventListener('pointerleave', this._onPointerLeave);
                    this.root.removeEventListener('click', this._onActivate);
                    this.root.removeEventListener('keydown', this._onKeyDown);
                }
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
                this.host.innerHTML = '';
            }
        }

if (typeof window !== "undefined") window.WebGLSculptedAvatar = WebGLSculptedAvatar;
})();
