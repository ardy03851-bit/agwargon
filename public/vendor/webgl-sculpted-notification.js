/* AGwargon scope wrapper */
(function(){
/**
 * WebGLSculptedNotification — Complete Standalone Effect (Transparent Canvas)
 * Sculpted Graphite AI Agent notification toast with organic smooth-min
 * chassis, protruding left status shape pod (info / draw-on sage checkmark /
 * crimson alert), protruding top-right X dismiss pod, optional action pill,
 * hover-pausing progress hairline, calm appear/dismiss choreography,
 * 7-bit ASCII construction sweep, analytical 1px bevel, and 2D fallback.
 * Zero external assets or studio dependencies.
 *
 * Usage:
 *   const notif = new WebGLSculptedNotification("#myNotif", {
 *     variant: "success",         // "info" | "success" | "error"
 *     title: "Workspace synced",
 *     message: "All agent tools updated cleanly.",
 *     actionLabel: "View",        // pass "" to hide action button
 *     duration: 6500,             // ms auto-dismiss (0 disables timer)
 *     onAction: (variant, inst) => {},
 *     onDismiss: (inst) => {}
 *   });
 *   notif.setVariant("error", { title: "Build failed", message: "Check logs." });
 *   notif.replay();
 *   notif.dismiss();
 *   notif.destroy();
 */

const VERTEX_SHADER_SOURCE = "attribute vec2 a_position;\nvoid main() {\n    gl_Position = vec4(a_position, 0.0, 1.0);\n}";

const FRAGMENT_SHADER_SOURCE = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n\nuniform sampler2D u_atlas;      // Procedural 16-glyph ASCII atlas (512x64)\nuniform vec2  u_vp;             // Physical canvas size (px)\nuniform vec2  u_card;           // Notification DOM size in CSS px (w, h)\nuniform vec2  u_pad;            // Canvas bleed offset in CSS px (left, top)\nuniform float u_dpr;            // Device pixel ratio\nuniform float u_time;           // Continuous clock (seconds)\nuniform float u_phase;          // Continuously integrated caustic phase\nuniform float u_hover;          // Card hover intensity (0..1)\nuniform float u_closeHover;     // X close pod hover intensity (0..1)\nuniform vec2  u_mouse;          // Pointer in card CSS px (+Y down)\nuniform vec4  u_leftPod;        // x: cx, y: cy, z: bossR, w: wellR\nuniform vec4  u_rightPod;       // x: cx, y: cy, z: bossR, w: wellR\nuniform vec4  u_boxAnim;        // x: scaleX, y: scaleY, z: liftY, w: opacity\nuniform vec3  u_variant;        // x: info, y: success, z: error\nuniform float u_appearT;        // Appear rim trace clock (0..1, -1 idle)\nuniform float u_sweepT;         // ASCII construction sweep (0..1, -1 idle)\nuniform float u_progress;       // Auto-dismiss progress (0..1, <0 hidden)\n\nconst float PI = 3.14159265359;\n\n// Machined architectural Sculpted Graphite palette\nconst vec3 COL_SHADOW  = vec3(0.015, 0.018, 0.024);\nconst vec3 COL_WELL    = vec3(0.082, 0.090, 0.108); // #15171c\nconst vec3 COL_BODY_HI = vec3(0.180, 0.196, 0.224); // #2e3239\nconst vec3 COL_BODY_LO = vec3(0.125, 0.137, 0.161); // #202329\nconst vec3 COL_STEEL   = vec3(0.470, 0.500, 0.550);\nconst vec3 COL_SILVER  = vec3(0.770, 0.800, 0.850);\nconst vec3 COL_SPEC    = vec3(0.950, 0.960, 0.980);\nconst vec3 COL_SAGE    = vec3(0.320, 0.700, 0.490);\nconst vec3 COL_SAGE_LT = vec3(0.730, 0.920, 0.810);\nconst vec3 COL_CRIMSON = vec3(0.780, 0.310, 0.350);\nconst vec3 COL_CRIM_LT = vec3(0.950, 0.700, 0.720);\n\nconst float SMIN_K = 16.5;\n\n// Premultiplied Porter-Duff source-over composite\nvoid over(inout vec4 dst, vec3 col, float alpha) {\n    float a = clamp(alpha, 0.0, 1.0);\n    dst.rgb = col * a + dst.rgb * (1.0 - a);\n    dst.a   = a + dst.a * (1.0 - a);\n}\n\n// Fast deterministic 2D hash for anti-banding & ASCII cells\nfloat hash21(vec2 p) {\n    p = fract(p * vec2(123.34, 456.21));\n    p += dot(p, p + 45.32);\n    return fract(p.x * p.y);\n}\n\n// Polynomial smooth-min uniting card body and corner pods seamlessly\nfloat smin(float a, float b, float k) {\n    float h = clamp(0.5 + 0.5 * (b - a) / max(k, 0.0001), 0.0, 1.0);\n    return mix(b, a, h) - k * h * (1.0 - h);\n}\n\n// Exact SDF for a rounded rectangle\nfloat sdRoundBox(vec2 p, vec2 b, float r) {\n    vec2 q = abs(p) - b + vec2(r);\n    return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;\n}\n\n// Main notification body SDF in card CSS px coordinates\nfloat sdMainBox(vec2 p) {\n    vec2 c = vec2(u_card.x * 0.5, u_card.y * 0.5 + u_boxAnim.z);\n    vec2 b = vec2(max(u_card.x * 0.5 * u_boxAnim.x, 12.0), max(u_card.y * 0.5 * u_boxAnim.y, 12.0));\n    float r = min(21.0, min(b.x, b.y));\n    return sdRoundBox(p - c, b, r);\n}\n\n// Unified sculpted notification chassis SDF (main card + left badge + right X pod)\nfloat sdNotifChassis(vec2 p) {\n    float dBox = sdMainBox(p);\n    float dL   = length(p - vec2(u_leftPod.x,  u_leftPod.y  + u_boxAnim.z)) - u_leftPod.z;\n    float dR   = length(p - vec2(u_rightPod.x, u_rightPod.y + u_boxAnim.z)) - u_rightPod.z;\n    float d    = smin(dBox, dL, SMIN_K);\n    return smin(d, dR, SMIN_K);\n}\n\n// Smooth central-difference unit normal across curves and concave smin fillets\nvec2 sdChassisNormal(vec2 p) {\n    float e = 0.75;\n    float dx = sdNotifChassis(p + vec2(e, 0.0)) - sdNotifChassis(p - vec2(e, 0.0));\n    float dy = sdNotifChassis(p + vec2(0.0, e)) - sdNotifChassis(p - vec2(0.0, e));\n    return normalize(vec2(dx, dy) + vec2(0.0, -0.0001));\n}\n\n// Constant-speed perimeter UV around the rounded card (clockwise from top-center)\nfloat perimeterU(vec2 p, vec2 b, float r) {\n    float hx = max(b.x - r, 0.0);\n    float hy = max(b.y - r, 0.0);\n    float arc = 0.5 * PI * r;\n    float per = max(4.0 * hx + 4.0 * hy + 4.0 * arc, 0.001);\n    float L = 0.0;\n    if (p.x > hx && p.y < -hy)       L = hx + r * atan(p.x - hx, -hy - p.y);\n    else if (p.x > hx && p.y > hy)   L = hx + arc + 2.0 * hy + r * atan(p.y - hy, p.x - hx);\n    else if (p.x < -hx && p.y > hy)  L = 3.0 * hx + 2.0 * arc + 2.0 * hy + r * atan(-hx - p.x, p.y - hy);\n    else if (p.x < -hx && p.y < -hy) L = 3.0 * hx + 3.0 * arc + 4.0 * hy + r * atan(-hy - p.y, -hx - p.x);\n    else if ((abs(p.x) - hx) > (abs(p.y) - hy))\n        L = (p.x >= 0.0) ? (hx + arc + p.y + hy) : (3.0 * hx + 3.0 * arc + 2.0 * hy + hy - p.y);\n    else\n        L = (p.y <= 0.0) ? ((p.x >= 0.0) ? p.x : (3.0 * hx + 4.0 * arc + 4.0 * hy + p.x + hx))\n                         : (hx + 2.0 * arc + 2.0 * hy + hx - p.x);\n    return fract(L / per);\n}\n\nfloat wrapDelta(float u, float head) {\n    return fract(u - head + 0.5) - 0.5;\n}\n\n// Feather-tapered optical caustic arc (GLSL ES 1.00 safe)\nfloat causticArc(float u, float head, float tailLen, float tipLen) {\n    float d = wrapDelta(u, head);\n    if (d > 0.0) {\n        float n = clamp(1.0 - d / max(tipLen, 0.001), 0.0, 1.0);\n        return n * n * (3.0 - 2.0 * n);\n    }\n    float t = clamp(1.0 + d / max(tailLen, 0.001), 0.0, 1.0);\n    float s = t * t * (3.0 - 2.0 * t);\n    return (s <= 0.0) ? 0.0 : pow(s, 1.45);\n}\n\n// Crisp pixel-scaled hairline stroke mask\nfloat hairline(float d, float offset, float halfW, float aa) {\n    return 1.0 - smoothstep(halfW - aa * 0.55, halfW + aa * 0.85, abs(d - offset));\n}\n\n// Sample glyph from procedural 16-cell 7-bit ASCII atlas\nfloat sampleGlyph(float glyphIdx, vec2 localUV) {\n    vec2 safeUV = clamp(localUV, vec2(0.02), vec2(0.98));\n    float u = (floor(clamp(glyphIdx, 0.0, 15.0)) + safeUV.x) / 16.0;\n    return texture2D(u_atlas, vec2(u, safeUV.y)).a;\n}\n\nvoid main() {\n    vec2  vpSafe = max(u_vp, vec2(1.0));\n    float dpr    = max(u_dpr, 1.0);\n    vec2  cssPos = vec2(gl_FragCoord.x, vpSafe.y - gl_FragCoord.y) / dpr;\n    vec2  p      = cssPos - u_pad;\n    float aa     = 1.0 / dpr;\n    float visA   = clamp(u_boxAnim.w, 0.0, 1.0);\n\n    if (visA <= 0.002) {\n        gl_FragColor = vec4(0.0);\n        return;\n    }\n\n    vec4  outCol = vec4(0.0);\n    float dither = (hash21(gl_FragCoord.xy) - 0.5) / 255.0;\n    float t      = u_time;\n\n    vec2  keyDir = normalize(vec2(-0.18 + 0.06 * sin(t * 0.21), -0.98));\n    vec2  center = vec2(u_card.x * 0.5, u_card.y * 0.5 + u_boxAnim.z);\n    vec2  bCard  = vec2(max(u_card.x * 0.5 * u_boxAnim.x, 12.0), max(u_card.y * 0.5 * u_boxAnim.y, 12.0));\n    float rCard  = min(21.0, min(bCard.x, bCard.y));\n\n    // Variant accent color (silver for info, sage for success, crimson for error)\n    vec3 accent   = COL_SILVER * u_variant.x + COL_SAGE    * u_variant.y + COL_CRIMSON * u_variant.z;\n    vec3 accentLt = COL_SPEC   * u_variant.x + COL_SAGE_LT * u_variant.y + COL_CRIM_LT * u_variant.z;\n\n    float d = sdNotifChassis(p);\n\n    if (d <= 36.0) {\n        // 1. Grounded directional drop shadow following sculpted silhouette\n        float dShWide  = sdNotifChassis(p - vec2(0.0, 11.0));\n        float dShTight = sdNotifChassis(p - vec2(0.0, 3.5));\n        float shWide   = (1.0 - smoothstep(-6.0, 26.0, dShWide)) * 0.42;\n        float shTight  = (1.0 - smoothstep(-1.5, 9.0, dShTight)) * 0.28;\n        over(outCol, COL_SHADOW, max(shWide, shTight));\n\n        // 2. Solid matte machined-graphite sculpted body\n        float bodyMask = 1.0 - smoothstep(-aa * 0.65, aa * 0.75, d);\n        if (bodyMask > 0.002) {\n            float gY = clamp((p.y - u_boxAnim.z) / max(u_card.y, 1.0), 0.0, 1.0);\n            vec3 baseFill = mix(COL_BODY_HI, COL_BODY_LO, gY);\n            baseFill += vec3(0.012, 0.013, 0.016) * u_hover;\n\n            // Subtle machined top catch and lower shade inside outer lip\n            float innerTop = smoothstep(-5.5, -0.5, d) * (1.0 - smoothstep(0.0, 0.65, gY));\n            float innerBot = smoothstep(-6.0, -0.4, d) * smoothstep(0.42, 1.0, gY);\n            baseFill += vec3(0.048) * innerTop;\n            baseFill -= vec3(0.028) * innerBot;\n            baseFill += vec3(dither);\n            over(outCol, baseFill, bodyMask);\n\n            // Very faint ambient tint radiating near the left status pod\n            vec2 lPos = vec2(u_leftPod.x, u_leftPod.y + u_boxAnim.z);\n            float distL = length(p - lPos);\n            float podGlow = exp(-(distL * distL) / 3600.0) * (u_variant.y * 0.055 + u_variant.z * 0.055 + u_variant.x * 0.018);\n            over(outCol, accent, podGlow * bodyMask);\n\n            // 3. Recessed circular socket well inside LEFT status shape pod\n            if (u_leftPod.w > 2.5) {\n                float dWellL = distL - u_leftPod.w;\n                float wellLMask = 1.0 - smoothstep(-aa * 0.6, aa * 0.75, dWellL);\n                vec3 wLCol = COL_WELL;\n                wLCol = mix(wLCol, vec3(0.11, 0.24, 0.17), u_variant.y * 0.88);\n                wLCol = mix(wLCol, vec3(0.29, 0.11, 0.13), u_variant.z * 0.88);\n                over(outCol, wLCol, wellLMask * 0.96);\n\n                float rLLit = clamp(dot(normalize(p - lPos + vec2(0.0, -0.001)), -keyDir) * 0.5 + 0.5, 0.0, 1.0);\n                vec3 rimLCol = mix(COL_STEEL, accentLt, 0.35 + 0.35 * rLLit);\n                over(outCol, rimLCol, hairline(dWellL, 0.4, aa * 0.6, aa) * mix(0.14, 0.36, rLLit));\n            }\n\n            // 4. Recessed circular socket well inside TOP-RIGHT X close pod\n            if (u_rightPod.w > 2.0) {\n                vec2 rPos = vec2(u_rightPod.x, u_rightPod.y + u_boxAnim.z);\n                float dWellR = length(p - rPos) - u_rightPod.w;\n                float wellRMask = 1.0 - smoothstep(-aa * 0.6, aa * 0.75, dWellR);\n                vec3 wRCol = mix(COL_WELL, vec3(0.30, 0.12, 0.14), u_closeHover * 0.78);\n                over(outCol, wRCol, wellRMask * 0.96);\n\n                float rRLit = clamp(dot(normalize(p - rPos + vec2(0.0, -0.001)), -keyDir) * 0.5 + 0.5, 0.0, 1.0);\n                vec3 rimRCol = mix(mix(COL_STEEL, COL_SILVER, rRLit), COL_CRIM_LT, u_closeHover * 0.65);\n                over(outCol, rimRCol, hairline(dWellR, 0.4, aa * 0.58, aa) * (0.14 + 0.18 * rRLit + 0.22 * u_closeHover));\n            }\n\n            // 5. Monochrome 7-bit ASCII construction sweep inside card body on appear\n            if (u_sweepT >= 0.0 && u_sweepT < 1.0) {\n                float st = u_sweepT;\n                float front = -0.18 + 1.38 * (1.0 - pow(max(1.0 - st, 0.0001), 2.15));\n                vec2 uvBox = (p - vec2(0.0, u_boxAnim.z)) / max(u_card, vec2(1.0));\n                float diag = uvBox.x * 0.76 + uvBox.y * 0.24;\n                float rawRel = diag - front;\n                float leadBand = (1.0 - smoothstep(0.0, 0.24, rawRel)) * smoothstep(-0.26, -0.02, rawRel);\n                float envFade = smoothstep(0.0, 0.08, st) * (1.0 - smoothstep(0.76, 1.0, st));\n                float crest = exp(-(rawRel * rawRel) / 0.0032);\n\n                // Crisp subtle scan crest gliding across card face\n                over(outCol, mix(COL_SILVER, COL_SPEC, 0.45), crest * 0.11 * envFade * bodyMask);\n\n                vec2 cellSz = vec2(8.5, 11.0);\n                vec2 cellId = floor((p - vec2(0.0, u_boxAnim.z)) / cellSz);\n                vec2 cellUV = fract((p - vec2(0.0, u_boxAnim.z)) / cellSz);\n                float isEdge = 1.0 - smoothstep(1.5, 7.0, abs(d));\n                float stepT = floor(t * 18.0);\n                float rndA = hash21(cellId + vec2(stepT * 0.71, stepT * 1.13));\n                float rndB = hash21(cellId * 1.43 + 7.1);\n                float gate = step(1.0 - mix(0.42, 0.90, isEdge), rndB);\n                float gEnv = leadBand * gate * envFade * bodyMask;\n\n                if (gEnv > 0.015) {\n                    float gIdx = 1.0;\n                    if (isEdge > 0.55) {\n                        gIdx = (rndA > 0.62) ? 5.0 : ((rndA > 0.30) ? 3.0 : 4.0); // + - |\n                    } else if (rawRel > 0.07) {\n                        gIdx = (rndA > 0.45) ? 1.0 : 2.0; // . :\n                    } else if (rawRel > -0.05) {\n                        gIdx = floor(5.0 + rndA * 10.5);\n                        if (gIdx > 14.0) gIdx = 15.0;\n                    } else {\n                        gIdx = (rndA > 0.60) ? 3.0 : ((rndA > 0.28) ? 2.0 : 1.0);\n                    }\n                    vec2 gUV = (cellUV - 0.5) * 1.08 + 0.5;\n                    float gMask = sampleGlyph(gIdx, gUV);\n                    float fBoost = exp(-(rawRel * rawRel) / 0.0040);\n                    vec3 gCol = mix(COL_STEEL, mix(COL_SPEC, accentLt, 0.28), clamp(fBoost * 0.85 + isEdge * 0.20, 0.0, 1.0));\n                    over(outCol, gCol, gMask * gEnv * mix(0.32, 0.72, fBoost));\n                }\n            }\n\n            // 6. Restrained bottom-edge machined progress hairline (auto-dismiss timer)\n            if (u_progress >= 0.0) {\n                float trackPad = 24.0;\n                float trackW   = max(u_card.x - trackPad * 2.0, 1.0);\n                float pyLocal  = p.y - u_boxAnim.z;\n                float yBar     = u_card.y - 2.3;\n                float inX      = smoothstep(trackPad - 1.0, trackPad + 1.0, p.x) * (1.0 - smoothstep(u_card.x - trackPad - 1.0, u_card.x - trackPad + 1.0, p.x));\n                float barMask  = hairline(pyLocal, yBar, aa * 0.85, aa) * inX * bodyMask;\n                if (barMask > 0.002) {\n                    float tx = (p.x - trackPad) / trackW;\n                    float filled = 1.0 - smoothstep(u_progress - 0.008, u_progress + 0.004, tx);\n                    float tipDiff = (tx - u_progress) * 18.0;\n                    float tipGlow = exp(-(tipDiff * tipDiff)) * step(0.01, u_progress) * (1.0 - smoothstep(0.96, 1.0, u_progress));\n                    over(outCol, COL_WELL, barMask * 0.45);\n                    over(outCol, mix(accent, accentLt, 0.3 + 0.55 * tipGlow), barMask * (filled * 0.72 + tipGlow * 0.35));\n                }\n            }\n        }\n\n        // 7. Analytical 1px machined bevel & optical lighting around sculpted silhouette\n        if (d >= -4.5 && d <= 16.0) {\n            vec2  n = sdChassisNormal(p);\n            float u = perimeterU(p - center, bCard, rCard);\n            float topCatch = clamp(dot(n, keyDir) * 0.5 + 0.5, 0.0, 1.0);\n            float cl = clamp(abs(n.x * n.y) * 2.0, 0.0, 1.0);\n            float cornerLift = (cl <= 0.0) ? 0.0 : pow(cl, 0.85);\n            float rimMask = hairline(d, 0.0, aa * 0.72, aa);\n\n            float rimLit = mix(0.14, 0.36, topCatch * topCatch) + 0.06 * cornerLift;\n            rimLit *= mix(0.94, 1.18, u_hover);\n            vec3 baseRim = mix(COL_STEEL, COL_SILVER, topCatch);\n            baseRim = mix(baseRim, COL_CRIM_LT, u_closeHover * smoothstep(u_card.x - 44.0, u_card.x - 8.0, p.x) * (1.0 - smoothstep(0.0, 32.0, p.y - u_boxAnim.z)) * 0.55);\n            over(outCol, baseRim, rimMask * rimLit);\n\n            // Single slow feather-tapered silver caustic flowing cleanly around fillets\n            float cA = causticArc(u, fract(u_phase), 0.24, 0.065);\n            float cMask = hairline(d, 0.0, aa * (0.68 + 0.38 * cA), aa);\n            vec3  cCol = mix(COL_SILVER, COL_SPEC, smoothstep(0.35, 0.95, cA));\n            cCol = mix(cCol, accentLt, 0.18 * (u_variant.y + u_variant.z));\n            over(outCol, cCol, cMask * cA * mix(0.28, 0.54, u_hover));\n\n            // Cursor-angled subtle bevel specular reflection\n            if (u_hover > 0.005) {\n                vec2  toM = u_mouse - p;\n                float mDist = length(toM);\n                float mProx = exp(-(mDist * mDist) / 7600.0);\n                vec2  mDir = toM / max(mDist, 0.001);\n                float mGrz = smoothstep(-0.20, 0.85, dot(n, mDir) * 0.55 + 0.45);\n                float mSpc = mProx * mGrz * u_hover;\n                over(outCol, COL_SPEC, hairline(d, 0.0, aa * 0.82, aa) * mSpc * 0.46);\n            }\n\n            // Calm appear perimeter trace sweeping outward from the left status pod (u = 0.75)\n            if (u_appearT >= 0.0 && u_appearT < 1.0) {\n                float st = u_appearT;\n                float sweep = 1.0 - pow(max(1.0 - clamp(st * 1.25, 0.0, 1.0), 0.0001), 2.5);\n                float fade  = smoothstep(0.0, 0.12, st) * (1.0 - smoothstep(0.45, 1.0, st));\n                float distL = abs(wrapDelta(u, 0.75)) * 2.0;\n                float rev   = 1.0 - smoothstep(sweep - 0.28, sweep + 0.08, distL);\n                float ld    = (distL - sweep) * 6.5;\n                float lead  = exp(-(ld * ld)) * (1.0 - smoothstep(0.55, 0.94, sweep));\n                float sMask = hairline(d, 0.0, aa * (0.88 + 0.42 * lead), aa);\n                over(outCol, accent, exp(-max(d, 0.0) * 0.24) * rev * fade * 0.12);\n                over(outCol, mix(accent, accentLt, 0.30 + 0.40 * lead), sMask * rev * fade * 0.86);\n            }\n        }\n    }\n\n    gl_FragColor = outCol * visA;\n}";

function renderSculptedNotifCanvas2D(ctx, w, h, u) {
            ctx.save();
            ctx.clearRect(0, 0, w, h);
            if (u.opacity <= 0.004) {
                ctx.restore();
                return;
            }

            const dpr = Math.max(u.dpr || 1, 1);
            ctx.globalAlpha = Math.max(0, Math.min(1, u.opacity));
            ctx.scale(dpr, dpr);
            ctx.translate(u.padLeft, u.padTop + u.liftY);

            const cw = u.cardW * u.scaleX;
            const ch = u.cardH * u.scaleY;
            const ox = (u.cardW - cw) * 0.5;
            const oy = (u.cardH - ch) * 0.5;
            const r = Math.min(21, Math.min(cw, ch) * 0.5);

            const drawPill = (x, y, bw, bh, rad) => {
                const rr = Math.min(rad, bw * 0.5, bh * 0.5);
                ctx.beginPath();
                ctx.moveTo(x + rr, y);
                ctx.arcTo(x + bw, y, x + bw, y + bh, rr);
                ctx.arcTo(x + bw, y + bh, x, y + bh, rr);
                ctx.arcTo(x, y + bh, x, y, rr);
                ctx.arcTo(x, y, x + bw, y, rr);
                ctx.closePath();
            };

            // Shadow
            ctx.fillStyle = 'rgba(0,0,0,0.34)';
            drawPill(ox, oy + 7, cw, ch, r);
            ctx.fill();

            // Main sculpted body
            ctx.fillStyle = '#252930';
            drawPill(ox, oy, cw, ch, r);
            ctx.fill();

            // Left status pod boss
            ctx.beginPath();
            ctx.arc(u.leftX, u.leftY, Math.max(1, u.leftBossR), 0, Math.PI * 2);
            ctx.fill();

            // Top-right X pod boss
            ctx.beginPath();
            ctx.arc(u.rightX, u.rightY, Math.max(1, u.rightBossR), 0, Math.PI * 2);
            ctx.fill();

            // Subtle hairline border
            ctx.strokeStyle = 'rgba(196,204,217,0.28)';
            ctx.lineWidth = 1;
            drawPill(ox, oy, cw, ch, r);
            ctx.stroke();

            // Left recessed well
            if (u.leftWellR > 2.5) {
                ctx.fillStyle = u.variant === 'success' ? '#1f422e' : (u.variant === 'error' ? '#4d1f24' : '#15171c');
                ctx.beginPath();
                ctx.arc(u.leftX, u.leftY, u.leftWellR, 0, Math.PI * 2);
                ctx.fill();
            }

            // Right X recessed well
            if (u.rightWellR > 2) {
                ctx.fillStyle = u.closeHover > 0.2 ? '#4d1f24' : '#15171c';
                ctx.beginPath();
                ctx.arc(u.rightX, u.rightY, u.rightWellR, 0, Math.PI * 2);
                ctx.fill();
            }

            // Progress hairline
            if (u.progress >= 0) {
                const px = 24;
                const pw = Math.max(0, u.cardW - 48);
                ctx.fillStyle = u.variant === 'success' ? 'rgba(82,180,125,0.72)'
                    : (u.variant === 'error' ? 'rgba(199,79,89,0.72)' : 'rgba(196,204,217,0.68)');
                ctx.fillRect(px, u.cardH - 3, pw * Math.min(1, u.progress), 1.4);
            }

            ctx.restore();
        }

class WebGLSculptedNotification {
            constructor(container, options = {}) {
                this.host = typeof container === 'string' ? document.querySelector(container) : container;
                if (!this.host) throw new Error('WebGLSculptedNotification: container not found');

                this.variant = this._normalizeVariant(options.variant || 'success');
                this.title = options.title !== undefined ? String(options.title) : 'Workspace synced';
                this.message = options.message !== undefined ? String(options.message) : 'All agent tools updated cleanly.';
                this.actionLabel = options.actionLabel !== undefined ? String(options.actionLabel) : 'View';
                this.duration = typeof options.duration === 'number' ? Math.max(0, options.duration) : 6500;
                this.maxDpr = typeof options.maxDpr === 'number' ? options.maxDpr : 2.0;

                this.onAction = typeof options.onAction === 'function' ? options.onAction : null;
                this.onDismiss = typeof options.onDismiss === 'function' ? options.onDismiss : null;

                // Measured CSS dimensions (updated automatically on resize)
                this.cardW = 344;
                this.cardH = 68;
                this.padLeft = 40;
                this.padRight = 34;
                this.padTop = 36;
                this.padBottom = 40;
                this.dpr = 1;

                // Target pod specs (left status shape halfway outside, top-right X halfway outside)
                this.leftWellBase = 19;
                this.leftBossPad = 5.5;
                this.rightWellBase = 13.5;
                this.rightBossPad = 5.0;

                // Animated state
                this.time = 0;
                this.phase = 0;
                this.hoverTarget = 0;
                this.hoverVal = 0;
                this.closeHoverTarget = 0;
                this.closeHoverVal = 0;
                this.mouseX = 160;
                this.mouseY = 34;
                this.mouseTargetX = 160;
                this.mouseTargetY = 34;

                this.varInfo = this.variant === 'info' ? 1 : 0;
                this.varSuccess = this.variant === 'success' ? 1 : 0;
                this.varError = this.variant === 'error' ? 1 : 0;

                // Lifecycle animation state
                this.mode = 'entering'; // 'entering' | 'open' | 'dismissing' | 'closed'
                this.enterClock = 0;
                this.dismissClock = 0;
                this.appearT = 0.0;
                this.sweepT = 0.0;
                this.remainingMs = this.duration;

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
                this._applyVariantClasses();
                this.start();
            }

            _normalizeVariant(v) {
                return (v === 'info' || v === 'error') ? v : 'success';
            }

            _injectScopedStyles() {
                if (typeof document === 'undefined') return;
                if (document.getElementById('wsn-scoped-styles')) return;
                const style = document.createElement('style');
                style.id = 'wsn-scoped-styles';
                style.textContent = [
                    '.wsn-root{position:relative;width:100%;max-width:344px;min-width:228px;height:68px;box-sizing:border-box;overflow:visible;font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;user-select:none;-webkit-font-smoothing:antialiased;outline:none;}',
                    '.wsn-root.is-closed{pointer-events:none;}',
                    '.wsn-canvas{position:absolute;z-index:1;pointer-events:none;display:block;background:transparent;}',
                    /* Inner content row clearing both protruding corner pods cleanly */
                    '.wsn-body{position:relative;z-index:2;height:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:4px 16px 2px 42px;box-sizing:border-box;transition:opacity 0.28s cubic-bezier(0.22,1,0.36,1),transform 0.34s cubic-bezier(0.22,1,0.36,1);}',
                    '.wsn-body.no-action{padding-right:34px;}',
                    '.wsn-root.is-entering .wsn-body{opacity:0;transform:translateX(-6px);}',
                    '.wsn-root.is-open .wsn-body{opacity:1;transform:translateX(0);}',
                    '.wsn-root.is-dismissing .wsn-body,.wsn-root.is-closed .wsn-body{opacity:0;transform:translateY(-4px);transition-duration:0.18s;}',
                    '.wsn-copy{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px;}',
                    '.wsn-title{font-size:13px;font-weight:600;line-height:1.25;letter-spacing:-0.01em;color:#edf0f4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
                    '.wsn-sub{font-size:11.5px;font-weight:400;line-height:1.3;color:rgba(218,223,232,0.56);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
                    /* Recessed machined action pill button */
                    '.wsn-action{flex-shrink:0;margin-top:6px;height:27px;padding:0 11px;border-radius:999px;border:1px solid rgba(196,204,217,0.16);background:linear-gradient(180deg,#2b2f37 0%,#20232a 100%);color:#e3e7ee;font-family:inherit;font-size:11.5px;font-weight:500;line-height:1;letter-spacing:0.01em;cursor:pointer;box-shadow:inset 0 1px 0 rgba(255,255,255,0.08),0 2px 6px rgba(0,0,0,0.28);touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background 0.16s ease,border-color 0.16s ease,color 0.16s ease,transform 0.08s ease;}',
                    '.wsn-action:hover{background:linear-gradient(180deg,#343944 0%,#272b33 100%);border-color:rgba(196,204,217,0.28);color:#f5f7fa;}',
                    '.wsn-root.variant-success .wsn-action:hover{border-color:rgba(82,180,125,0.45);color:#d9f4e4;}',
                    '.wsn-root.variant-error .wsn-action:hover{border-color:rgba(199,79,89,0.48);color:#f6ccd0;}',
                    '.wsn-action:active{transform:scale(0.96);}',
                    '.wsn-action:focus-visible{outline:2px solid rgba(220,226,236,0.55);outline-offset:2px;}',
                    '.wsn-action.is-hidden{display:none;}',
                    /* Protruding left status shape pod synced pixel-for-pixel to WebGL well */
                    '.wsn-badge{position:absolute;left:0;top:0;z-index:3;width:38px;height:38px;border-radius:999px;display:flex;align-items:center;justify-content:center;pointer-events:none;transform-origin:center;will-change:transform,opacity;}',
                    '.wsn-badge-ic{position:absolute;inset:0;margin:auto;width:19px;height:19px;opacity:0;transform:scale(0.76);transition:opacity 0.22s ease,transform 0.30s cubic-bezier(0.22,1,0.36,1);}',
                    '.wsn-root.variant-info .wsn-ic-info{opacity:1;transform:scale(1);}',
                    '.wsn-root.variant-success .wsn-ic-success{opacity:1;transform:scale(1);}',
                    '.wsn-root.variant-error .wsn-ic-error{opacity:1;transform:scale(1);}',
                    /* Signature draw-on muted sage checkmark */
                    '.wsn-check-path{stroke-dasharray:22;stroke-dashoffset:22;transition:stroke-dashoffset 0s linear 0.16s;}',
                    '.wsn-root.variant-success.is-open .wsn-check-path{stroke-dashoffset:0;transition:stroke-dashoffset 0.38s cubic-bezier(0.22,1,0.36,1) 0.12s;}',
                    /* Protruding top-right X close pod button */
                    '.wsn-close{position:absolute;left:0;top:0;z-index:4;width:27px;height:27px;padding:0;border:0;border-radius:999px;background:transparent;color:rgba(218,223,232,0.72);display:flex;align-items:center;justify-content:center;cursor:pointer;transform-origin:center;will-change:transform,opacity;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:color 0.16s ease;}',
                    '.wsn-close::after{content:"";position:absolute;inset:-8px;border-radius:999px;}',
                    '.wsn-close svg{width:11.5px;height:11.5px;display:block;transition:transform 0.18s cubic-bezier(0.22,1,0.36,1);}',
                    '.wsn-close:hover{color:#f5c6ca;}',
                    '.wsn-close:hover svg{transform:scale(1.08);}',
                    '.wsn-close:active svg{transform:scale(0.90);}',
                    '.wsn-close:focus-visible{outline:2px solid rgba(242,179,184,0.55);outline-offset:2px;}'
                ].join('');
                document.head.appendChild(style);
            }

            _mountDOM() {
                this.host.innerHTML = '';

                this.root = document.createElement('div');
                this.root.className = 'wsn-root is-entering';
                this.root.setAttribute('role', 'status');
                this.root.setAttribute('aria-live', 'polite');

                this.bodyEl = document.createElement('div');
                this.bodyEl.className = 'wsn-body' + (this.actionLabel ? '' : ' no-action');

                const copy = document.createElement('div');
                copy.className = 'wsn-copy';

                this.titleEl = document.createElement('div');
                this.titleEl.className = 'wsn-title';
                this.titleEl.textContent = this.title;

                this.subEl = document.createElement('div');
                this.subEl.className = 'wsn-sub';
                this.subEl.textContent = this.message;

                copy.appendChild(this.titleEl);
                copy.appendChild(this.subEl);

                this.actionBtn = document.createElement('button');
                this.actionBtn.type = 'button';
                this.actionBtn.className = 'wsn-action' + (this.actionLabel ? '' : ' is-hidden');
                this.actionBtn.textContent = this.actionLabel;

                this.bodyEl.appendChild(copy);
                this.bodyEl.appendChild(this.actionBtn);

                // Left protruding status shape badge
                this.badgeEl = document.createElement('div');
                this.badgeEl.className = 'wsn-badge';
                this.badgeEl.setAttribute('aria-hidden', 'true');
                this.badgeEl.innerHTML = [
                    '<svg class="wsn-badge-ic wsn-ic-info" viewBox="0 0 24 24" fill="none" stroke="#dce2ec" stroke-width="2.2" stroke-linecap="round">',
                    '  <circle cx="12" cy="7.4" r="1.15" fill="#dce2ec" stroke="none"/>',
                    '  <path d="M12 11.2v5.8"/>',
                    '</svg>',
                    '<svg class="wsn-badge-ic wsn-ic-success" viewBox="0 0 24 24" fill="none" stroke="#d9f4e4" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">',
                    '  <path class="wsn-check-path" d="M5.5 12.6l4.2 4.2L18.5 7.6"/>',
                    '</svg>',
                    '<svg class="wsn-badge-ic wsn-ic-error" viewBox="0 0 24 24" fill="none" stroke="#f5c6ca" stroke-width="2.4" stroke-linecap="round">',
                    '  <path d="M12 7.2v5.6"/>',
                    '  <circle cx="12" cy="16.5" r="1.2" fill="#f5c6ca" stroke="none"/>',
                    '</svg>'
                ].join('');

                // Top-right protruding X close pod button
                this.closeBtn = document.createElement('button');
                this.closeBtn.type = 'button';
                this.closeBtn.className = 'wsn-close';
                this.closeBtn.setAttribute('aria-label', 'Dismiss notification');
                this.closeBtn.innerHTML = [
                    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">',
                    '  <path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/>',
                    '</svg>'
                ].join('');

                this.root.appendChild(this.bodyEl);
                this.root.appendChild(this.badgeEl);
                this.root.appendChild(this.closeBtn);
                this.host.appendChild(this.root);
            }

            _applyVariantClasses() {
                if (!this.root) return;
                this.root.classList.remove('variant-info', 'variant-success', 'variant-error');
                this.root.classList.add('variant-' + this.variant);
                this.root.setAttribute('role', this.variant === 'error' ? 'alert' : 'status');
            }

            _applyModeClasses() {
                if (!this.root) return;
                this.root.classList.remove('is-entering', 'is-open', 'is-dismissing', 'is-closed');
                this.root.classList.add('is-' + this.mode);
            }

            _createStyledCanvas() {
                const c = document.createElement('canvas');
                c.className = 'wsn-canvas';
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
                        u_vp:         gl.getUniformLocation(program, 'u_vp'),
                        u_card:       gl.getUniformLocation(program, 'u_card'),
                        u_pad:        gl.getUniformLocation(program, 'u_pad'),
                        u_dpr:        gl.getUniformLocation(program, 'u_dpr'),
                        u_time:       gl.getUniformLocation(program, 'u_time'),
                        u_phase:      gl.getUniformLocation(program, 'u_phase'),
                        u_hover:      gl.getUniformLocation(program, 'u_hover'),
                        u_closeHover: gl.getUniformLocation(program, 'u_closeHover'),
                        u_mouse:      gl.getUniformLocation(program, 'u_mouse'),
                        u_leftPod:    gl.getUniformLocation(program, 'u_leftPod'),
                        u_rightPod:   gl.getUniformLocation(program, 'u_rightPod'),
                        u_boxAnim:    gl.getUniformLocation(program, 'u_boxAnim'),
                        u_variant:    gl.getUniformLocation(program, 'u_variant'),
                        u_appearT:    gl.getUniformLocation(program, 'u_appearT'),
                        u_sweepT:     gl.getUniformLocation(program, 'u_sweepT'),
                        u_progress:   gl.getUniformLocation(program, 'u_progress')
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
                    const mx = e.clientX - rect.left;
                    const my = e.clientY - rect.top;
                    if (this.hoverVal < 0.04) {
                        this.mouseX = mx;
                        this.mouseY = my;
                    }
                    this.mouseTargetX = mx;
                    this.mouseTargetY = my;
                    if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
                        this.hoverTarget = 1;
                    }
                };
                this._onPointerLeave = () => {
                    this.hoverTarget = 0;
                    this.closeHoverTarget = 0;
                };
                this._onCloseEnter = () => { this.closeHoverTarget = 1; };
                this._onCloseLeave = () => { this.closeHoverTarget = 0; };
                this._onCloseClick = () => this.dismiss();
                this._onActionClick = () => {
                    if (this.onAction) this.onAction(this.variant, this);
                };
                this._onKeyDown = (e) => {
                    if (e.key === 'Escape' && (this.mode === 'open' || this.mode === 'entering')) {
                        this.dismiss();
                    }
                };

                this.root.addEventListener('pointermove', this._onPointerMove);
                this.root.addEventListener('pointerleave', this._onPointerLeave);
                this.closeBtn.addEventListener('pointerenter', this._onCloseEnter);
                this.closeBtn.addEventListener('pointerleave', this._onCloseLeave);
                this.closeBtn.addEventListener('click', this._onCloseClick);
                this.actionBtn.addEventListener('click', this._onActionClick);
                this.root.addEventListener('keydown', this._onKeyDown);
            }

            _resize() {
                if (!this.root || !this.canvas) return;
                this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
                const rect = this.root.getBoundingClientRect();
                this.cardW = Math.max(228, Math.round(rect.width || 344));
                this.cardH = Math.max(60, Math.round(rect.height || 68));

                const cssW = this.cardW + this.padLeft + this.padRight;
                const cssH = this.cardH + this.padTop + this.padBottom;
                this.canvas.style.left = -this.padLeft + 'px';
                this.canvas.style.top = -this.padTop + 'px';
                this.canvas.style.width = cssW + 'px';
                this.canvas.style.height = cssH + 'px';

                const pw = Math.max(64, Math.round(cssW * this.dpr));
                const ph = Math.max(64, Math.round(cssH * this.dpr));
                if (this.canvas.width !== pw || this.canvas.height !== ph) {
                    this.canvas.width = pw;
                    this.canvas.height = ph;
                    if (this.useWebGL && this.gl) {
                        this.gl.viewport(0, 0, pw, ph);
                    }
                }
            }

            // Gentle damped spring curve for organic pod extrusion out of the graphite shell
            _easeOutBack(x, overshoot) {
                const c = Math.max(0, Math.min(1, x));
                const s = overshoot;
                const t = c - 1;
                return 1 + (s + 1) * t * t * t + s * t * t;
            }

            _easeOutCubic(x) {
                const c = Math.max(0, Math.min(1, x));
                return 1 - Math.pow(1 - c, 3);
            }

            _computeAnimatedGeometry() {
                const w = this.cardW;
                const h = this.cardH;
                let boxEase = 1;
                let leftE = 1;
                let rightE = 1;
                let liftY = 0;
                let opacity = 1;

                if (this.mode === 'entering') {
                    const p = Math.min(1, this.enterClock / 0.72);
                    boxEase = this._easeOutCubic(p / 0.56);
                    leftE = this._easeOutBack((p - 0.10) / 0.56, 1.15);
                    rightE = this._easeOutBack((p - 0.22) / 0.58, 1.08);
                    liftY = (1 - this._easeOutCubic(p / 0.65)) * 12;
                    opacity = Math.min(1, p / 0.24);
                } else if (this.mode === 'dismissing') {
                    const q = Math.min(1, this.dismissClock / 0.34);
                    const inv = 1 - Math.pow(q, 1.9);
                    boxEase = 0.86 + 0.14 * inv;
                    leftE = Math.max(0, 1 - q * 1.35);
                    rightE = Math.max(0, 1 - q * 1.35);
                    liftY = -7 * q * q;
                    opacity = inv;
                } else if (this.mode === 'closed') {
                    boxEase = 0.86;
                    leftE = 0;
                    rightE = 0;
                    liftY = -7;
                    opacity = 0;
                }

                const scaleX = 0.90 + 0.10 * Math.min(1, boxEase);
                const scaleY = 0.84 + 0.16 * Math.min(1, boxEase);

                // Left pod starts completely hidden inside main card -> extrudes halfway past left edge
                const lT = Math.max(0, leftE);
                const leftX = 30 + (8 - 30) * lT;
                const leftY = h * 0.5;
                const leftBossR = 5 + (this.leftWellBase + this.leftBossPad - 5) * lT;
                const leftWellR = Math.max(0, this.leftWellBase * Math.min(1.04, lT));

                // Right X pod starts hidden inside -> extrudes halfway past top-right corner
                const rT = Math.max(0, rightE);
                const rightX = (w - 26) + ((w - 10) - (w - 26)) * rT;
                const rightY = 26 + (4 - 26) * rT;
                const rightBossR = 3 + (this.rightWellBase + this.rightBossPad - 3) * rT;
                const rightWellR = Math.max(0, this.rightWellBase * Math.min(1.04, rT));

                return {
                    scaleX, scaleY, liftY, opacity,
                    leftX, leftY, leftBossR, leftWellR,
                    rightX, rightY, rightBossR, rightWellR,
                    leftVis: Math.max(0, Math.min(1, (lT - 0.35) / 0.45)),
                    rightVis: Math.max(0, Math.min(1, (rT - 0.35) / 0.45))
                };
            }

            _syncPodsDOM(g) {
                if (!this.badgeEl || !this.closeBtn) return;
                const ls = Math.max(0.05, g.leftWellR / this.leftWellBase);
                const rs = Math.max(0.05, g.rightWellR / this.rightWellBase);
                this.badgeEl.style.transform =
                    'translate3d(' + (g.leftX - this.leftWellBase).toFixed(2) + 'px,' +
                    (g.leftY + g.liftY - this.leftWellBase).toFixed(2) + 'px,0) scale(' + ls.toFixed(3) + ')';
                this.badgeEl.style.opacity = (g.leftVis * g.opacity).toFixed(3);

                this.closeBtn.style.transform =
                    'translate3d(' + (g.rightX - this.rightWellBase).toFixed(2) + 'px,' +
                    (g.rightY + g.liftY - this.rightWellBase).toFixed(2) + 'px,0) scale(' + rs.toFixed(3) + ')';
                this.closeBtn.style.opacity = (g.rightVis * g.opacity).toFixed(3);
            }

            show(opts = {}) {
                if (this._destroyed) return;
                if (opts.variant !== undefined) this.variant = this._normalizeVariant(opts.variant);
                if (opts.title !== undefined) {
                    this.title = String(opts.title);
                    if (this.titleEl) this.titleEl.textContent = this.title;
                }
                if (opts.message !== undefined) {
                    this.message = String(opts.message);
                    if (this.subEl) this.subEl.textContent = this.message;
                }
                if (opts.actionLabel !== undefined) {
                    this.actionLabel = String(opts.actionLabel);
                    if (this.actionBtn) {
                        this.actionBtn.textContent = this.actionLabel;
                        this.actionBtn.classList.toggle('is-hidden', !this.actionLabel);
                    }
                    if (this.bodyEl) {
                        this.bodyEl.classList.toggle('no-action', !this.actionLabel);
                    }
                }
                if (typeof opts.duration === 'number') {
                    this.duration = Math.max(0, opts.duration);
                }

                this.remainingMs = this.duration;
                this.mode = 'entering';
                this.enterClock = 0;
                this.dismissClock = 0;
                this.appearT = 0.0;
                this.sweepT = 0.0;
                this._applyVariantClasses();
                this._applyModeClasses();
                this.start();
            }

            setVariant(nextVariant, opts = {}) {
                if (this._destroyed) return;
                const norm = this._normalizeVariant(nextVariant);
                this.variant = norm;
                if (opts.title !== undefined) {
                    this.title = String(opts.title);
                    if (this.titleEl) this.titleEl.textContent = this.title;
                }
                if (opts.message !== undefined) {
                    this.message = String(opts.message);
                    if (this.subEl) this.subEl.textContent = this.message;
                }
                if (opts.actionLabel !== undefined) {
                    this.actionLabel = String(opts.actionLabel);
                    if (this.actionBtn) {
                        this.actionBtn.textContent = this.actionLabel;
                        this.actionBtn.classList.toggle('is-hidden', !this.actionLabel);
                    }
                    if (this.bodyEl) {
                        this.bodyEl.classList.toggle('no-action', !this.actionLabel);
                    }
                }
                this.remainingMs = this.duration;
                this._applyVariantClasses();
                if (this.mode === 'closed' || this.mode === 'dismissing') {
                    this.replay();
                } else {
                    // Calm perimeter trace + subtle sweep without snapping pods
                    this.appearT = 0.0;
                    this.sweepT = 0.0;
                    this.mode = 'open';
                    this._applyModeClasses();
                }
            }

            replay() {
                this.show({});
            }

            dismiss() {
                if (this._destroyed || this.mode === 'dismissing' || this.mode === 'closed') return;
                this.mode = 'dismissing';
                this.dismissClock = 0;
                this.closeHoverTarget = 0;
                this._applyModeClasses();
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

                // Continuous smooth phase & exponential damping
                const kHover = 1 - Math.exp(-dt * 5.8);
                const kVar = 1 - Math.exp(-dt * 7.2);
                this.hoverVal += (this.hoverTarget - this.hoverVal) * kHover;
                this.closeHoverVal += (this.closeHoverTarget - this.closeHoverVal) * (1 - Math.exp(-dt * 8.5));
                this.mouseX += (this.mouseTargetX - this.mouseX) * (1 - Math.exp(-dt * 7.5));
                this.mouseY += (this.mouseTargetY - this.mouseY) * (1 - Math.exp(-dt * 7.5));

                this.varInfo += ((this.variant === 'info' ? 1 : 0) - this.varInfo) * kVar;
                this.varSuccess += ((this.variant === 'success' ? 1 : 0) - this.varSuccess) * kVar;
                this.varError += ((this.variant === 'error' ? 1 : 0) - this.varError) * kVar;

                const speed = 0.032 + 0.018 * this.hoverVal;
                this.phase = (this.phase + dt * speed) % 1000.0;

                // Lifecycle progression
                if (this.mode === 'entering') {
                    this.enterClock += dt;
                    if (this.enterClock >= 0.24 && this.root.classList.contains('is-entering')) {
                        this.mode = 'open';
                        this._applyModeClasses();
                        // Keep subtle pod bloom finishing naturally via enterClock while text reveals
                        this._podStillEntering = true;
                    }
                } else if (this.mode === 'open' && this._podStillEntering) {
                    this.enterClock += dt;
                    if (this.enterClock >= 0.80) {
                        this._podStillEntering = false;
                    }
                } else if (this.mode === 'dismissing') {
                    this.dismissClock += dt;
                    if (this.dismissClock >= 0.34) {
                        this.mode = 'closed';
                        this._applyModeClasses();
                        if (this.onDismiss) this.onDismiss(this);
                    }
                }

                // Auto-dismiss progress countdown (pauses gracefully on hover)
                let progress = -1;
                if (this.duration > 0 && (this.mode === 'open' || this.mode === 'entering')) {
                    if (this.hoverTarget < 0.5 && this.mode === 'open') {
                        this.remainingMs = Math.max(0, this.remainingMs - dt * 1000);
                    }
                    progress = this.remainingMs / this.duration;
                    if (this.remainingMs <= 0 && this.mode === 'open') {
                        this.dismiss();
                    }
                }

                // One-shot trace & ASCII sweep clocks
                if (this.appearT >= 0) {
                    this.appearT += dt * 0.86;
                    if (this.appearT >= 1.0) this.appearT = -1;
                }
                if (this.sweepT >= 0) {
                    this.sweepT += dt / 0.60;
                    if (this.sweepT >= 1.0) this.sweepT = -1;
                }

                // Compute smooth sculpted pod geometry (keep bloom running during early 'open')
                const prevMode = this.mode;
                if (this._podStillEntering && this.mode === 'open') this.mode = 'entering';
                const g = this._computeAnimatedGeometry();
                this.mode = prevMode;
                this._syncPodsDOM(g);

                if (this.useWebGL && this.gl) {
                    const gl = this.gl;
                    const L = this.locs;
                    gl.activeTexture(gl.TEXTURE0);
                    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
                    gl.clear(gl.COLOR_BUFFER_BIT);
                    gl.uniform2f(L.u_vp, this.canvas.width, this.canvas.height);
                    gl.uniform2f(L.u_card, this.cardW, this.cardH);
                    gl.uniform2f(L.u_pad, this.padLeft, this.padTop);
                    gl.uniform1f(L.u_dpr, this.dpr);
                    gl.uniform1f(L.u_time, this.time);
                    gl.uniform1f(L.u_phase, this.phase);
                    gl.uniform1f(L.u_hover, this.hoverVal);
                    gl.uniform1f(L.u_closeHover, this.closeHoverVal);
                    gl.uniform2f(L.u_mouse, this.mouseX, this.mouseY);
                    gl.uniform4f(L.u_leftPod, g.leftX, g.leftY, g.leftBossR, g.leftWellR);
                    gl.uniform4f(L.u_rightPod, g.rightX, g.rightY, g.rightBossR, g.rightWellR);
                    gl.uniform4f(L.u_boxAnim, g.scaleX, g.scaleY, g.liftY, g.opacity);
                    gl.uniform3f(L.u_variant, this.varInfo, this.varSuccess, this.varError);
                    gl.uniform1f(L.u_appearT, this.appearT);
                    gl.uniform1f(L.u_sweepT, this.sweepT);
                    gl.uniform1f(L.u_progress, progress);
                    gl.drawArrays(gl.TRIANGLES, 0, 6);
                } else if (this.ctx2d) {
                    renderSculptedNotifCanvas2D(this.ctx2d, this.canvas.width, this.canvas.height, {
                        dpr: this.dpr,
                        padLeft: this.padLeft,
                        padTop: this.padTop,
                        cardW: this.cardW,
                        cardH: this.cardH,
                        scaleX: g.scaleX,
                        scaleY: g.scaleY,
                        liftY: g.liftY,
                        opacity: g.opacity,
                        leftX: g.leftX,
                        leftY: g.leftY,
                        leftBossR: g.leftBossR,
                        leftWellR: g.leftWellR,
                        rightX: g.rightX,
                        rightY: g.rightY,
                        rightBossR: g.rightBossR,
                        rightWellR: g.rightWellR,
                        variant: this.variant,
                        closeHover: this.closeHoverVal,
                        progress: progress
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
                    this.root.removeEventListener('keydown', this._onKeyDown);
                }
                if (this.closeBtn) {
                    this.closeBtn.removeEventListener('pointerenter', this._onCloseEnter);
                    this.closeBtn.removeEventListener('pointerleave', this._onCloseLeave);
                    this.closeBtn.removeEventListener('click', this._onCloseClick);
                }
                if (this.actionBtn) {
                    this.actionBtn.removeEventListener('click', this._onActionClick);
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

if (typeof window !== "undefined") window.WebGLSculptedNotification = WebGLSculptedNotification;
})();
