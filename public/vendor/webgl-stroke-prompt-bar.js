/* AGwargon scope wrapper */
(function(){
/**
 * WebGLStrokePromptBar — Complete Standalone Effect (Transparent Overlay)
 * Full-round Sculpted Graphite AI agent capsule with protruding corner
 * Model & Send pods joined organically via WebGL smooth-min SDFs,
 * analytical bevel lighting, calm caustic sheen, procedural 7-bit ASCII
 * sweep dropdown construction & row decoding, muted sage/crimson cues,
 * and automatic Canvas 2D fallback (zero external assets).
 *
 * Usage:
 *   const bar = new WebGLStrokePromptBar("#myPromptBar", {
 *     placeholder: "Ask anything...",
 *     onSubmit: (value, model) => { console.log(value, model); },
 *     onClear: (prev) => {},
 *     onModelChange: (model) => {}
 *   });
 */

const VERTEX_SHADER_SOURCE = "attribute vec2 a_position;\nvoid main() {\n    gl_Position = vec4(a_position, 0.0, 1.0);\n}";

const FRAGMENT_SHADER_SOURCE = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n\nuniform sampler2D u_atlas;     // Procedural 16-glyph ASCII atlas (512x64)\nuniform vec2  u_vp;            // Physical canvas size in pixels\nuniform vec2  u_origin;        // Capsule center in canvas CSS px (+Y down)\nuniform vec3  u_box;           // Capsule halfW, halfH, radius (CSS px)\nuniform vec4  u_modRect;       // Model pill boss (cx, cy, halfW, halfH)\nuniform vec2  u_modMeta;       // x: boss radius, y: button radius\nuniform vec3  u_sndGeom;       // Send circle boss (cx, cy, bossR)\nuniform vec4  u_wellData;      // x: mod well hw, y: mod well hh, z: snd btn r, w: pad\nuniform float u_dpr;           // Device pixel ratio\nuniform float u_time;          // Continuous clock (seconds)\nuniform float u_phase;         // Continuously integrated caustic phase\nuniform float u_hover;         // Smooth capsule hover intensity (0..1)\nuniform float u_focus;         // Smooth input focus intensity (0..1)\nuniform float u_typePulse;     // Subtle typing tension (0..1)\nuniform vec2  u_mouse;         // Pointer in capsule-local CSS px\nuniform vec3  u_ripples;       // 3 quiet keystroke sheen slots (0..1, -1 idle)\nuniform float u_sendT;         // Muted sage submit trace (0..1, -1 idle)\nuniform float u_clearT;        // Muted crimson clear sweep (0..1, -1 idle)\nuniform float u_errT;          // Muted crimson empty-submit sigh (0..1, -1 idle)\nuniform float u_modelId;       // Smoothed model index (0: Core, 1: Fast, 2: Deep)\nuniform vec4  u_dropRect;      // Dropdown box (cx, cy, halfW, halfH)\nuniform vec4  u_dropParams;    // x: prog(0..1), y: radius, z: hoverY, w: activeY\nuniform vec4  u_dropMeta;      // x: hoverAmt, y: modelPulseT, z: sweepFront, w: dir\nuniform vec2  u_btnHover;      // x: model btn hover, y: send btn hover\n\nconst float PI = 3.14159265359;\n\n// Machined architectural graphite + muted sage / crimson semantics\nconst vec3 COL_SHADOW  = vec3(0.015, 0.018, 0.024);\nconst vec3 COL_WELL    = vec3(0.082, 0.090, 0.108);\nconst vec3 COL_BODY_HI = vec3(0.180, 0.196, 0.224); // #2e3239\nconst vec3 COL_BODY_LO = vec3(0.125, 0.137, 0.161); // #202329\nconst vec3 COL_DROP_HI = vec3(0.153, 0.165, 0.192); // #272a31\nconst vec3 COL_DROP_LO = vec3(0.106, 0.114, 0.133); // #1b1d22\nconst vec3 COL_STEEL   = vec3(0.47, 0.50, 0.55);\nconst vec3 COL_SILVER  = vec3(0.77, 0.80, 0.85);\nconst vec3 COL_SPEC    = vec3(0.95, 0.96, 0.98);\nconst vec3 COL_SAGE    = vec3(0.32, 0.70, 0.49);    // Submit & active model\nconst vec3 COL_SAGE_LT = vec3(0.73, 0.92, 0.81);\nconst vec3 COL_CRIMSON = vec3(0.78, 0.31, 0.35);    // Clear & empty alert\nconst vec3 COL_CRIM_LT = vec3(0.95, 0.70, 0.72);\n\n// Premultiplied Porter-Duff source-over composite\nvoid over(inout vec4 dst, vec3 col, float alpha) {\n    float a = clamp(alpha, 0.0, 1.0);\n    dst.rgb = col * a + dst.rgb * (1.0 - a);\n    dst.a   = a + dst.a * (1.0 - a);\n}\n\n// Fast deterministic 2D hash for anti-banding & discrete ASCII stepping\nfloat hash21(vec2 p) {\n    p = fract(p * vec2(123.34, 456.21));\n    p += dot(p, p + 45.32);\n    return fract(p.x * p.y);\n}\n\n// Polynomial smooth-min uniting capsule and corner pods organically\nfloat smin(float a, float b, float k) {\n    float h = clamp(0.5 + 0.5 * (b - a) / max(k, 0.0001), 0.0, 1.0);\n    return mix(b, a, h) - k * h * (1.0 - h);\n}\n\n// Exact SDF for a rounded rectangle in CSS pixels\nfloat sdRoundBox(vec2 p, vec2 b, float r) {\n    vec2 q = abs(p) - b + vec2(r);\n    return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;\n}\n\n// Exact analytical unit normal for sdRoundBox (dropdown bevel)\nvec2 sdRoundBoxNormal(vec2 p, vec2 b, float r) {\n    vec2 q = abs(p) - b + vec2(r);\n    vec2 s = vec2(p.x >= 0.0 ? 1.0 : -1.0, p.y >= 0.0 ? 1.0 : -1.0);\n    if (max(q.x, q.y) > 0.0) {\n        vec2 m = max(q, vec2(0.0));\n        return s * m / max(length(m), 0.0001);\n    }\n    return (q.x > q.y) ? vec2(s.x, 0.0) : vec2(0.0, s.y);\n}\n\n// Sculpted continuous silhouette: full-round capsule + two corner pods\nfloat sdChassis(vec2 p) {\n    float dMain = sdRoundBox(p, u_box.xy, u_box.z);\n    float dMod  = sdRoundBox(p - u_modRect.xy, u_modRect.zw, u_modMeta.x);\n    float dSnd  = length(p - u_sndGeom.xy) - u_sndGeom.z;\n    float d = smin(dMain, dMod, 19.0);\n    d = smin(d, dSnd, 19.0);\n    return d;\n}\n\n// Smooth surface normal across capsule curves and concave smin fillets\nvec2 sdChassisNormal(vec2 p) {\n    float e = 0.4;\n    float dx = sdChassis(p + vec2(e, 0.0)) - sdChassis(p - vec2(e, 0.0));\n    float dy = sdChassis(p + vec2(0.0, e)) - sdChassis(p - vec2(0.0, e));\n    return normalize(vec2(dx, dy) + vec2(0.0, -0.00001));\n}\n\n// Constant-speed normalized perimeter coordinate u in [0, 1)\n// Traces clockwise from top-center (0, -by), seamless around corner pods\nfloat perimeterU(vec2 p, vec2 b, float r) {\n    float hx  = max(b.x - r, 0.0);\n    float hy  = max(b.y - r, 0.0);\n    float arc = 0.5 * PI * r;\n    float per = max(4.0 * hx + 4.0 * hy + 4.0 * arc, 0.001);\n    float L   = 0.0;\n\n    if (p.x > hx && p.y < -hy) {\n        L = hx + r * atan(p.x - hx, -hy - p.y);\n    } else if (p.x > hx && p.y > hy) {\n        L = hx + arc + 2.0 * hy + r * atan(p.y - hy, p.x - hx);\n    } else if (p.x < -hx && p.y > hy) {\n        L = 3.0 * hx + 2.0 * arc + 2.0 * hy + r * atan(-hx - p.x, p.y - hy);\n    } else if (p.x < -hx && p.y < -hy) {\n        L = 3.0 * hx + 3.0 * arc + 4.0 * hy + r * atan(-hy - p.y, -hx - p.x);\n    } else if ((abs(p.x) - hx) > (abs(p.y) - hy)) {\n        if (p.x >= 0.0) {\n            L = hx + arc + (p.y + hy);\n        } else {\n            L = 3.0 * hx + 3.0 * arc + 2.0 * hy + (hy - p.y);\n        }\n    } else {\n        if (p.y <= 0.0) {\n            L = (p.x >= 0.0) ? p.x : (3.0 * hx + 4.0 * arc + 4.0 * hy + (p.x + hx));\n        } else {\n            L = hx + 2.0 * arc + 2.0 * hy + (hx - p.x);\n        }\n    }\n    return fract(L / per);\n}\n\nfloat wrapDelta(float u, float head) {\n    return fract(u - head + 0.5) - 0.5;\n}\n\nfloat causticArc(float u, float head, float tailLen, float tipLen) {\n    float d = wrapDelta(u, head);\n    if (d > 0.0) {\n        float n = clamp(1.0 - d / max(tipLen, 0.001), 0.0, 1.0);\n        return n * n * (3.0 - 2.0 * n);\n    }\n    float t = clamp(1.0 + d / max(tailLen, 0.001), 0.0, 1.0);\n    float s = t * t * (3.0 - 2.0 * t);\n    return (s <= 0.0) ? 0.0 : pow(s, 1.45);\n}\n\nfloat hairline(float d, float offset, float halfW, float aa) {\n    return 1.0 - smoothstep(halfW - aa * 0.55, halfW + aa * 0.85, abs(d - offset));\n}\n\nfloat sampleGlyph(float glyphIdx, vec2 localUV) {\n    vec2 safeUV = clamp(localUV, vec2(0.02), vec2(0.98));\n    float u = (floor(clamp(glyphIdx, 0.0, 15.0)) + safeUV.x) / 16.0;\n    return texture2D(u_atlas, vec2(u, safeUV.y)).a;\n}\n\nvoid main() {\n    vec2  vpSafe = max(u_vp, vec2(1.0));\n    float dpr    = max(u_dpr, 1.0);\n    vec2  cssPos = vec2(gl_FragCoord.x, vpSafe.y - gl_FragCoord.y) / dpr;\n    vec2  p      = cssPos - u_origin;\n    float aa     = 1.0 / dpr;\n\n    vec4  outCol = vec4(0.0);\n    float t      = u_time;\n\n    // Overhead key light (+Y down, so top faces normal (0, -1))\n    vec2 keyDir = normalize(vec2(-0.18 + 0.07 * sin(t * 0.19), -0.98));\n    float dither = (hash21(gl_FragCoord.xy) - 0.5) / 255.0;\n\n    // Subtle per-model caustic spread\n    float mFast     = max(0.0, 1.0 - abs(u_modelId - 1.0));\n    float mDeep     = smoothstep(1.0, 2.0, u_modelId);\n    float spanA     = mix(mix(0.22, 0.15, mFast), 0.32, mDeep);\n    float activeAmt = clamp(u_focus * 0.72 + u_hover * 0.24 + u_typePulse * 0.24, 0.0, 1.0);\n    float pulseT    = u_dropMeta.y;\n    float hasPulse  = (pulseT >= 0.0 && pulseT < 1.0) ? 1.0 : 0.0;\n\n    // =================================================================\n    // 1. UNIFIED SCULPTED CHASSIS (CAPSULE + PROTRUDING CORNER PODS)\n    // =================================================================\n    vec2  b = u_box.xy;\n    float r = min(u_box.z, min(b.x, b.y));\n    float d = sdChassis(p);\n\n    if (d <= 34.0) {\n        // Soft grounded directional drop shadow following exact sculpted form\n        float dShWide = sdChassis(p - vec2(0.0, 11.0));\n        float dShTight = sdChassis(p - vec2(0.0, 3.0));\n        float shWide  = (1.0 - smoothstep(-8.0, 24.0, dShWide)) * 0.44;\n        float shTight = (1.0 - smoothstep(-2.0, 7.5, dShTight)) * 0.30;\n        over(outCol, COL_SHADOW, max(shWide, shTight));\n\n        // Solid machined-graphite chassis body fill\n        float bodyMask = 1.0 - smoothstep(-aa * 0.6, aa * 0.75, d);\n        if (bodyMask > 0.002) {\n            float gY = clamp((p.y + b.y) / (b.y * 2.0 + 18.0), 0.0, 1.0);\n            vec3 baseFill = mix(COL_BODY_HI, COL_BODY_LO, gY);\n            // Subtle lift when input is focused\n            baseFill += vec3(0.018, 0.020, 0.023) * u_focus;\n            // Gentle overhead inner lip & lower grounding shade\n            float innerTop = smoothstep(-2.2, -0.2, d) * smoothstep(0.4, -0.8, p.y / (b.y + 12.0));\n            float innerBot = smoothstep(-3.0, -0.1, d) * smoothstep(-0.3, 0.9, p.y / (b.y + 12.0));\n            baseFill += vec3(0.048) * innerTop;\n            baseFill -= vec3(0.032) * innerBot;\n            // Subtle micro-dither prevents banding in smooth grey gradient\n            baseFill += vec3(dither);\n            over(outCol, baseFill, bodyMask);\n\n            // Recessed circular/pill socket wells cradling the protruding buttons\n            float wPad = u_wellData.w;\n            float dModWell = sdRoundBox(p - u_modRect.xy, u_wellData.xy + vec2(wPad), u_modMeta.y + wPad);\n            float dSndWell = length(p - u_sndGeom.xy) - (u_wellData.z + wPad);\n            float modWellMask = 1.0 - smoothstep(-aa * 0.5, aa * 0.7, dModWell);\n            float sndWellMask = 1.0 - smoothstep(-aa * 0.5, aa * 0.7, dSndWell);\n            over(outCol, COL_WELL, max(modWellMask, sndWellMask) * 0.88);\n\n            // Razor-thin inner chamfer rings around both recessed sockets\n            float mWellRim = hairline(dModWell, 0.35, 0.45, aa);\n            float sWellRim = hairline(dSndWell, 0.35, 0.45, aa);\n            over(outCol, COL_SILVER, mWellRim * (0.10 + 0.14 * u_btnHover.x));\n            over(outCol, COL_SILVER, sWellRim * (0.10 + 0.14 * u_btnHover.y));\n        }\n\n        // Exact analytical 1px machined bevel & optical lighting around silhouette\n        if (d >= -2.5 && d <= 12.0) {\n            vec2  n          = sdChassisNormal(p);\n            float u          = perimeterU(p, b, r);\n            float topCatch   = clamp(dot(n, keyDir) * 0.5 + 0.5, 0.0, 1.0);\n            float cornerLift = pow(clamp(abs(n.x * n.y) * 2.0, 0.0, 1.0), 0.85);\n\n            // Subtle base anodized hairline rim\n            float rimMask = hairline(d, 0.0, 0.58, aa);\n            float rimLit  = mix(0.11, 0.31, topCatch * topCatch) + 0.06 * cornerLift;\n            rimLit *= mix(0.90, 1.18, activeAmt);\n            over(outCol, mix(COL_STEEL, COL_SILVER, topCatch), rimMask * rimLit);\n\n            // Single slow silver caustic flowing smoothly around sculpted contour\n            float headA   = fract(u_phase);\n            float headB   = fract(u_phase + 0.5);\n            float cA      = causticArc(u, headA, spanA, 0.062);\n            float cB      = causticArc(u, headB, spanA * 0.70, 0.055) * 0.25;\n            float caustic = clamp(cA + cB, 0.0, 1.0);\n            float cMask   = hairline(d, 0.0, 0.52 + 0.30 * caustic, aa);\n            float cAlpha  = caustic * mix(0.28, 0.58, activeAmt) * (0.76 + 0.24 * cornerLift);\n            vec3  cCol    = mix(COL_SILVER, COL_SPEC, smoothstep(0.35, 0.95, cA));\n            float sheen   = exp(-max(d, 0.0) * 0.40) * smoothstep(-0.8, 0.5, d);\n            over(outCol, COL_SILVER, sheen * caustic * mix(0.032, 0.072, activeAmt));\n            over(outCol, cCol, cMask * cAlpha);\n\n            // Soft cursor-angled bevel specular reflection\n            if (u_hover > 0.005) {\n                vec2  toMouse  = u_mouse - p;\n                float mDist    = length(toMouse);\n                float mProx    = exp(-mDist * mDist / (115.0 * 115.0));\n                vec2  mDir     = toMouse / max(mDist, 0.001);\n                float mGrazing = smoothstep(-0.25, 0.85, dot(n, mDir) * 0.55 + 0.45);\n                float mSpec    = mProx * mGrazing * u_hover;\n                over(outCol, COL_SPEC, hairline(d, 0.0, 0.68, aa) * mSpec * 0.44);\n                over(outCol, COL_SILVER, exp(-max(d, 0.0) * 0.35) * mSpec * 0.055);\n            }\n\n            // Subtle typing optical sheen ripples (3 overlapping slots)\n            for (int k = 0; k < 3; k++) {\n                float rt = (k == 0) ? u_ripples.x : ((k == 1) ? u_ripples.y : u_ripples.z);\n                if (rt >= 0.0 && rt < 1.0) {\n                    float ease = 1.0 - pow(max(1.0 - rt, 0.0001), 2.2);\n                    float fade = smoothstep(0.0, 0.16, rt) * (1.0 - smoothstep(0.35, 1.0, rt));\n                    float dL   = abs(wrapDelta(u, fract(0.50 + ease * 0.42)));\n                    float dR   = abs(wrapDelta(u, fract(0.50 - ease * 0.42)));\n                    float glt  = max(exp(-dL * dL * 92.0), exp(-dR * dR * 92.0)) * fade;\n                    over(outCol, COL_SPEC, hairline(d, 0.0, 0.62, aa) * glt * 0.32);\n                }\n            }\n\n            // Quiet muted sage confirmation hint wrapping the bottom-left Model lug\n            if (hasPulse > 0.5) {\n                float mpFade = smoothstep(0.0, 0.16, pulseT) * (1.0 - smoothstep(0.38, 1.0, pulseT));\n                float dLug   = abs(wrapDelta(u, 0.67));\n                float mpBand = exp(-dLug * dLug * 26.0) * mpFade;\n                over(outCol, COL_SAGE, hairline(d, 0.0, 0.78, aa) * mpBand * 0.68);\n                over(outCol, COL_SAGE, exp(-max(d, 0.0) * 0.32) * mpBand * 0.095);\n            }\n\n            // GREEN ACTION: calm sage trace originating from Send corner pod (u=0.28)\n            if (u_sendT >= 0.0 && u_sendT < 1.0) {\n                float st    = u_sendT;\n                float sweep = 1.0 - pow(max(1.0 - clamp(st * 1.28, 0.0, 1.0), 0.0001), 2.7);\n                float fade  = smoothstep(0.0, 0.16, st) * (1.0 - smoothstep(0.46, 1.0, st));\n                float distB = abs(wrapDelta(u, 0.28)) * 2.0;\n                float rev   = 1.0 - smoothstep(sweep - 0.28, sweep + 0.08, distB);\n                float ld    = (distB - sweep) * 6.5;\n                float lead  = exp(-ld * ld) * (1.0 - smoothstep(0.55, 0.94, sweep));\n                float sMask = hairline(d, 0.0, 0.74 + 0.28 * lead, aa);\n                float sGlow = exp(-max(d, 0.0) * 0.28) * smoothstep(-0.8, 0.5, d) * rev * fade * 0.12;\n                over(outCol, COL_SAGE, sGlow);\n                over(outCol, mix(COL_SAGE, COL_SAGE_LT, 0.24 + 0.44 * lead), sMask * rev * fade * 0.84);\n            }\n\n            // RED ACTION: restrained crimson rim sweep on clear\n            if (u_clearT >= 0.0 && u_clearT < 1.0) {\n                float ct    = u_clearT;\n                float sweep = 1.0 - pow(max(1.0 - clamp(ct * 1.38, 0.0, 1.0), 0.0001), 2.5);\n                float fade  = smoothstep(0.0, 0.12, ct) * (1.0 - smoothstep(0.42, 1.0, ct));\n                float distR = abs(wrapDelta(u, 0.28)) * 2.0;\n                float ld    = (distR - sweep) * 6.0;\n                float waveR = exp(-ld * ld) * fade;\n                float revR  = (1.0 - smoothstep(sweep - 0.18, sweep + 0.05, distR)) * fade * 0.35;\n                float cMask = hairline(d, 0.0, 0.70 + 0.22 * waveR, aa);\n                over(outCol, COL_CRIMSON, exp(-max(d, 0.0) * 0.30) * max(waveR, revR) * 0.09);\n                over(outCol, mix(COL_CRIMSON, COL_CRIM_LT, waveR * 0.32), cMask * clamp(waveR + revR, 0.0, 1.0) * 0.76);\n            }\n\n            // RED ACTION: quiet crimson breathing sigh on empty submit\n            if (u_errT >= 0.0 && u_errT < 1.0) {\n                float et    = u_errT;\n                float sigh  = sin(clamp(et, 0.0, 1.0) * PI);\n                sigh *= sigh;\n                over(outCol, COL_CRIMSON, exp(-max(d, 0.0) * 0.28) * sigh * 0.12);\n                over(outCol, mix(COL_CRIMSON, COL_CRIM_LT, 0.14), hairline(d, 0.0, 0.74, aa) * sigh * 0.76);\n            }\n        }\n    }\n\n    // =================================================================\n    // 2. MODEL DROPDOWN: ASCII CONSTRUCTION SWEEP + MACHINED GRAPHITE\n    // =================================================================\n    float dropProg = clamp(u_dropParams.x, 0.0, 1.0);\n    if (dropProg > 0.004) {\n        vec2  dp     = p - u_dropRect.xy;\n        vec2  db     = max(u_dropRect.zw, vec2(1.0));\n        float dr     = min(u_dropParams.y, min(db.x, db.y));\n        float dDrop  = sdRoundBox(dp, db, dr);\n\n        if (dDrop <= 24.0) {\n            float front = u_dropMeta.z;\n            float isOpen = step(0.996, dropProg);\n\n            // Normalized diagonal sweep coordinate across dropdown (top-left 0 -> bottom-right 1)\n            vec2  boxUV = clamp((dp + db) / max(2.0 * db, vec2(1.0)), 0.0, 1.0);\n            float diag  = boxUV.x * 0.28 + boxUV.y * 0.72;\n\n            // Quantize fill transition slightly to monospaced cell columns for crisp construction feel\n            vec2  cellSz   = vec2(9.0, 12.0);\n            vec2  localBox = dp + db;\n            vec2  cellId   = floor(localBox / cellSz);\n            vec2  cellUV   = fract(localBox / cellSz);\n            vec2  cellCnt  = (cellId + 0.5) * cellSz;\n            vec2  cUVNorm  = clamp(cellCnt / max(2.0 * db, vec2(1.0)), 0.0, 1.0);\n            float cDiag    = cUVNorm.x * 0.28 + cUVNorm.y * 0.72;\n            float cellJit  = (hash21(cellId + 3.17) - 0.5) * 0.08;\n            float rel      = (cDiag + cellJit) - front;\n\n            // Solid surface materialization behind the sweeping wave crest\n            float built    = max(isOpen, 1.0 - smoothstep(-0.08, 0.025, rel));\n            // Crisp unquantized wave front for subtle luminous scan edge\n            float rawRel   = diag - front;\n            float crest    = exp(-pow(rawRel / 0.042, 2.0)) * (1.0 - isOpen) * smoothstep(0.0, 0.05, dropProg);\n\n            // Grounded drop shadow materializing behind sweep\n            if (built > 0.01) {\n                float dDSh = sdRoundBox(dp - vec2(0.0, 10.0), db, dr);\n                float dShA = (1.0 - smoothstep(-6.0, 20.0, dDSh)) * 0.54 * built;\n                over(outCol, COL_SHADOW, dShA);\n            }\n\n            // Machined-graphite translucent dropdown sheet body\n            float dBodyMask = (1.0 - smoothstep(-aa * 0.55, aa * 0.75, dDrop)) * built;\n            if (dBodyMask > 0.002) {\n                vec3 dFill = mix(COL_DROP_HI, COL_DROP_LO, boxUV.y) + vec3(dither);\n                float innerTop = smoothstep(-2.0, -0.2, dDrop) * (1.0 - boxUV.y);\n                dFill += vec3(0.036) * innerTop;\n                over(outCol, dFill, dBodyMask * 0.96);\n            }\n\n            // Subtle razor-thin leading scan crest inside dropdown bounds\n            if (crest > 0.02 && dDrop <= 0.5) {\n                float insideMask = 1.0 - smoothstep(-aa * 0.5, aa * 0.6, dDrop);\n                over(outCol, mix(COL_SILVER, COL_SPEC, 0.5), insideMask * crest * 0.16);\n            }\n\n            // Analytical 1px machined bevel rim revealed along the sweep\n            if (dDrop >= -2.5 && dDrop <= 8.0) {\n                vec2  dn   = sdRoundBoxNormal(dp, db, dr);\n                float du   = perimeterU(dp, db, dr);\n                float dTop = clamp(dot(dn, keyDir) * 0.5 + 0.5, 0.0, 1.0);\n                float dRim = hairline(dDrop, 0.0, 0.54, aa);\n                over(outCol, mix(COL_STEEL, COL_SILVER, dTop), dRim * mix(0.11, 0.30, dTop * dTop) * built);\n\n                // Calm counter-drifting silver reflection along bevel\n                float dHead = fract(-u_phase * 0.85 + 0.22);\n                float dCst  = causticArc(du, dHead, 0.26, 0.07);\n                over(outCol, COL_SILVER, hairline(dDrop, 0.0, 0.62, aa) * dCst * 0.30 * built);\n\n                // Hover row edge glint\n                if (u_dropMeta.x > 0.01) {\n                    float hBand = exp(-pow((p.y - u_dropParams.z) / 14.0, 2.0)) * u_dropMeta.x * built;\n                    float sides = smoothstep(db.x - 20.0, db.x - 2.0, abs(dp.x));\n                    over(outCol, COL_SPEC, hairline(dDrop, 0.0, 0.66, aa) * hBand * sides * 0.44);\n                }\n\n                // Quiet muted sage edge tick aligned to active model\n                float aBand = exp(-pow((p.y - u_dropParams.w) / 10.0, 2.0)) * built;\n                float leftEdge = smoothstep(db.x - 16.0, db.x - 1.0, -dp.x);\n                over(outCol, COL_SAGE, hairline(dDrop, 0.0, 0.80, aa) * aBand * leftEdge * 0.72);\n\n                // Brief sage perimeter wash when switching model\n                if (hasPulse > 0.5) {\n                    float pFade = smoothstep(0.0, 0.14, pulseT) * (1.0 - smoothstep(0.40, 1.0, pulseT));\n                    over(outCol, COL_SAGE, hairline(dDrop, 0.0, 0.70, aa) * pFade * 0.55 * built);\n                }\n            }\n\n            // RESTRAINED MONOCHROME ASCII CONSTRUCTION MATRIX\n            // Sweeps into view while opening or closing, then vanishes cleanly\n            if (isOpen < 0.5 && dDrop <= 4.0) {\n                // Active construction band straddling the diagonal sweep crest\n                float leadBand = (1.0 - smoothstep(0.0, 0.22, rawRel)) * smoothstep(-0.24, -0.02, rawRel);\n                // Edge cells resolve structurally (+ corners, - top/bot, | sides)\n                float isBorder = 1.0 - smoothstep(1.2, 6.8, abs(dDrop));\n                float isHorz   = step(abs(dp.y) - db.y + 7.5, 0.0) < 0.5 ? 1.0 : 0.0;\n                float isVert   = step(abs(dp.x) - db.x + 8.5, 0.0) < 0.5 ? 1.0 : 0.0;\n\n                // Discrete clock step (calm 18Hz telemetry cadence)\n                float stepT = floor(t * 18.0);\n                float rndA  = hash21(cellId + vec2(stepT * 0.73, stepT * 1.19));\n                float rndB  = hash21(cellId * 1.37 + 9.2);\n\n                // Keep interior intentionally sparse for calm architectural taste\n                float densityGate = mix(0.38, 0.96, isBorder);\n                float cellOn = step(1.0 - densityGate, rndB) * step(-0.22, rawRel) * (1.0 - step(0.24, rawRel));\n                float env = leadBand * cellOn * smoothstep(0.0, 0.04, dropProg) * smoothstep(1.0, 0.88, dropProg);\n\n                if (env > 0.015) {\n                    float gIdx = 1.0;\n                    if (isBorder > 0.55) {\n                        // Architectural wireframe border glyphs (+, -, |)\n                        if (isHorz > 0.5 && isVert > 0.5) gIdx = 5.0;      // +\n                        else if (isHorz > 0.5)            gIdx = (rndA > 0.75) ? 8.0 : 3.0; // = / -\n                        else                              gIdx = 4.0;      // |\n                    } else {\n                        // Subtle sparse interior construction glyphs\n                        float pick = rndA;\n                        if (rawRel > 0.08) {\n                            // Faint seed characters ahead of the crest (. :)\n                            gIdx = (pick > 0.45) ? 1.0 : 2.0;\n                        } else if (rawRel > -0.05) {\n                            // Mid-crest crisp telemetry glyphs (/, \\, +, 0, 1, x, #)\n                            gIdx = floor(5.0 + pick * 10.5);\n                            if (gIdx > 14.0) gIdx = 15.0;\n                        } else {\n                            // Dissolving trailing glyphs (-, :, .)\n                            gIdx = (pick > 0.65) ? 3.0 : ((pick > 0.30) ? 2.0 : 1.0);\n                        }\n                    }\n\n                    // Sample crisp monospaced glyph inside cell with soft aspect padding\n                    vec2 gUV = (cellUV - 0.5) * vec2(1.06, 1.06) + 0.5;\n                    float gMask = sampleGlyph(gIdx, gUV);\n                    float isFront = exp(-pow(rawRel / 0.055, 2.0));\n                    vec3 gCol = mix(COL_STEEL, COL_SPEC, clamp(isFront * 0.85 + isBorder * 0.25, 0.0, 1.0));\n                    // Subtle quiet sage hint on one active left-edge cell\n                    float onActiveRow = exp(-pow((p.y - u_dropParams.w) / 9.0, 2.0)) * step(boxUV.x, 0.14);\n                    gCol = mix(gCol, COL_SAGE_LT, onActiveRow * 0.65);\n                    float alpha = gMask * env * mix(0.42, 0.88, isFront + isBorder * 0.30);\n                    // Clip neatly to outer dropdown contour + subtle border margin\n                    alpha *= (1.0 - smoothstep(1.2, 3.8, dDrop));\n                    over(outCol, gCol, alpha);\n                }\n            }\n        }\n    }\n\n    gl_FragColor = outCol;\n}";

function renderStrokePromptCanvas2D(ctx, w, h, u) {
            ctx.save();
            ctx.clearRect(0, 0, w, h);

            const dpr = Math.max(u.dpr || 1, 1);
            const rrPath = (cx, cy, hw, hh, rad) => {
                const x = (u.ox + cx - hw) * dpr;
                const y = (u.oy + cy - hh) * dpr;
                const bw = hw * 2 * dpr;
                const bh = hh * 2 * dpr;
                const rr = Math.min(rad * dpr, bw * 0.5, bh * 0.5);
                ctx.beginPath();
                ctx.moveTo(x + rr, y);
                ctx.arcTo(x + bw, y, x + bw, y + bh, rr);
                ctx.arcTo(x + bw, y + bh, x, y + bh, rr);
                ctx.arcTo(x, y + bh, x, y, rr);
                ctx.arcTo(x, y, x + bw, y, rr);
                ctx.closePath();
            };

            // Grounded shadow + machined-graphite capsule & corner pods
            ctx.fillStyle = '#24272e';
            rrPath(0, 0, u.bx, u.by, u.r);
            ctx.fill();
            if (u.modRect) {
                rrPath(u.modRect.cx, u.modRect.cy, u.modRect.hw, u.modRect.hh, u.modRect.r);
                ctx.fill();
            }
            if (u.sndGeom) {
                ctx.beginPath();
                ctx.arc((u.ox + u.sndGeom.cx) * dpr, (u.oy + u.sndGeom.cy) * dpr, u.sndGeom.r * dpr, 0, Math.PI * 2);
                ctx.fill();
            }

            // Hairline anodized stroke
            ctx.strokeStyle = 'rgba(198, 205, 217, ' + (0.20 + u.focus * 0.14).toFixed(3) + ')';
            ctx.lineWidth = 1.1 * dpr;
            rrPath(0, 0, u.bx, u.by, u.r);
            ctx.stroke();

            // Sage / crimson semantic outline flash
            if (u.sendT >= 0 && u.sendT < 1) {
                ctx.strokeStyle = 'rgba(82, 180, 125, ' + (Math.sin(u.sendT * Math.PI) * 0.78).toFixed(3) + ')';
                ctx.lineWidth = 1.5 * dpr;
                rrPath(0, 0, u.bx, u.by, u.r);
                ctx.stroke();
            }
            if ((u.clearT >= 0 && u.clearT < 1) || (u.errT >= 0 && u.errT < 1)) {
                const rt = u.clearT >= 0 ? u.clearT : u.errT;
                ctx.strokeStyle = 'rgba(199, 79, 89, ' + (Math.sin(rt * Math.PI) * 0.78).toFixed(3) + ')';
                ctx.lineWidth = 1.5 * dpr;
                rrPath(0, 0, u.bx, u.by, u.r);
                ctx.stroke();
            }

            // Dropdown + simple ASCII construction fallback
            if (u.dropProg > 0.02 && u.dropRect) {
                const dr = u.dropRect;
                ctx.save();
                ctx.globalAlpha = Math.min(1, u.dropProg * 1.15);
                rrPath(dr.cx, dr.cy, dr.hw, dr.hh, u.dropRadius || 16);
                ctx.fillStyle = 'rgba(31, 34, 40, 0.96)';
                ctx.fill();
                ctx.strokeStyle = (u.modelPulseT >= 0 && u.modelPulseT < 1)
                    ? 'rgba(82, 180, 125, 0.6)'
                    : 'rgba(198, 205, 217, 0.25)';
                ctx.lineWidth = 1.0 * dpr;
                ctx.stroke();
                ctx.restore();
            }

            ctx.restore();
        }

class WebGLStrokePromptBar {
            constructor(container, options = {}) {
                this.host = typeof container === 'string' ? document.querySelector(container) : container;
                if (!this.host) throw new Error('WebGLStrokePromptBar: container not found');

                this.placeholder = options.placeholder || 'Message agent...';
                this.maxDpr = typeof options.maxDpr === 'number' ? options.maxDpr : 2.0;

                // Transparent WebGL bleed around sculpted capsule, pods & open dropdown
                this.padLeft = 32;
                this.padRight = 40;
                this.padTop = 26;
                this.padBottom = 220;

                // Default AI agent models (override via options.models)
                this.models = Array.isArray(options.models) && options.models.length > 0
                    ? options.models
                    : [
                        { id: 'core', name: 'Core', meta: 'Balanced' },
                        { id: 'fast', name: 'Fast', meta: 'Low latency' },
                        { id: 'deep', name: 'Deep', meta: 'Reasoning' }
                    ];

                this.onSubmit = typeof options.onSubmit === 'function' ? options.onSubmit : null;
                this.onClear = typeof options.onClear === 'function' ? options.onClear : null;
                this.onModelChange = typeof options.onModelChange === 'function' ? options.onModelChange : null;

                // Selected model state
                const initIdx = typeof options.initialModel === 'string'
                    ? Math.max(0, this.models.findIndex((m) => m.id === options.initialModel))
                    : 0;
                this.selectedIndex = initIdx;
                this.modelIdVal = initIdx;
                this.hoveredModelIdx = -1;

                // Continuous, calm lighting state
                this.time = 0;
                this.phase = 0;
                this.currentSpeed = 0.025;
                this.hoverTarget = 0;
                this.hoverVal = 0;
                this.focusTarget = 0;
                this.focusVal = 0;
                this.typePulse = 0;
                this.modHoverTarget = 0;
                this.modHoverVal = 0;
                this.sndHoverTarget = 0;
                this.sndHoverVal = 0;
                this.mouseX = 0;
                this.mouseY = 0;
                this.mouseTargetX = 0;
                this.mouseTargetY = 0;

                // Action animation clocks (-1 = inactive)
                this.ripples = [-1, -1, -1];
                this._nextRippleSlot = 0;
                this.sendT = -1;
                this.clearT = -1;
                this.errT = -1;
                this.modelPulseT = -1;

                // Synchronized ASCII sweep dropdown state
                this.dropOpen = false;
                this.dropProg = 0;
                this.dropDir = 1;
                this.dropFront = -0.22;
                this.dropHoverAmt = 0;
                this.dropHoverTarget = 0;
                this.dropHoverY = 0;
                this.dropHoverTargetY = 0;
                this.dropActiveY = 0;
                this.dropActiveTargetY = 0;
                this.dropRadius = 16;
                this.dropRest = { cx: -120, cy: 112, hw: 112, hh: 57 };
                this._decodePool = '.:-=+/_01x';
                this._decodeStep = 0;

                // Measured sculpted geometry (capsule-local CSS px)
                this.pillW = 480;
                this.pillH = 54;
                this.pillR = 27;
                this.bossPad = 5.5;
                this.wellPad = 1.5;
                this.modRect = { cx: -195, cy: 25, hw: 47, hh: 16, r: 16 };
                this.sndGeom = { cx: 231, cy: 20, r: 21 };
                this.dpr = 1;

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
                this._sentTimer = null;
                this._errTimer = null;
                this._swapTimer = null;
                this._destroyed = false;

                this._injectScopedStyles();
                this._mountDOM();
                this._initRenderer();
                this._bindEvents();
                this._resize();
                this._syncOptionUI(false);
                this._updateRowDecode(true);
                this.start();
            }

            _injectScopedStyles() {
                if (typeof document === 'undefined') return;
                const old = document.getElementById('wspb-scoped-styles');
                if (old) old.remove();
                const style = document.createElement('style');
                style.id = 'wspb-scoped-styles';
                style.textContent = [
                    /* Wrap leaves exact outer clearance for protruding bottom corner pods */
                    '.wspb-wrap{position:relative;width:100%;padding:0 18px 22px 10px;box-sizing:border-box;font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;}',
                    /* Main capsule form is transparent so unified WebGL sculpted chassis renders seamlessly behind it */
                    '.wspb-pill{position:relative;z-index:2;display:block;width:100%;height:54px;border-radius:999px;background:transparent;overflow:visible;box-sizing:border-box;}',
                    /* Upper input band clears the lower-left Model pod & lower-right Send pod completely */
                    '.wspb-input-row{position:relative;z-index:2;display:flex;align-items:center;gap:6px;width:100%;height:34px;padding:6px 40px 0 24px;box-sizing:border-box;}',
                    '.wspb-input{flex:1 1 auto;min-width:0;border:0;outline:0;background:transparent;color:#edf0f4;font-size:14.5px;font-weight:450;line-height:22px;letter-spacing:-0.01em;caret-color:#dce2ec;padding:2px 0;}',
                    '.wspb-input::placeholder{color:rgba(218,223,232,0.40);font-weight:400;transition:color 0.25s ease;}',
                    '.wspb-pill.is-focused .wspb-input::placeholder{color:rgba(218,223,232,0.52);}',
                    /* Subtle clear icon sitting cleanly in upper-right arc (muted crimson on hover) */
                    '.wspb-clear{display:inline-flex;align-items:center;justify-content:center;width:0;height:24px;padding:0;margin:0;border:0;border-radius:999px;background:transparent;color:rgba(218,223,232,0.44);cursor:pointer;opacity:0;overflow:hidden;pointer-events:none;flex-shrink:0;transition:width 0.22s cubic-bezier(0.22,1,0.36,1),opacity 0.18s ease,background 0.18s ease,color 0.18s ease;touch-action:manipulation;-webkit-tap-highlight-color:transparent;}',
                    '.wspb-pill.has-text .wspb-clear{width:24px;opacity:1;pointer-events:auto;}',
                    '.wspb-clear:hover{background:rgba(199,79,89,0.16);color:#e58890;}',
                    '.wspb-clear:active{background:rgba(199,79,89,0.24);}',
                    '.wspb-clear:focus-visible{outline:1.5px solid #c74f59;outline-offset:1px;}',
                    /* Bottom-left corner-protruding Model selector pill (halfway outside capsule bottom-left) */
                    '.wspb-model-btn{position:absolute;left:-6px;bottom:-14px;z-index:3;display:inline-flex;align-items:center;justify-content:space-between;gap:7px;min-width:92px;height:32px;padding:0 12px 0 11px;border-radius:999px;border:0;background:linear-gradient(180deg,#30343c 0%,#262930 100%);color:rgba(232,236,242,0.88);font-size:12.5px;font-weight:500;letter-spacing:-0.01em;box-shadow:inset 0 1px 0 rgba(255,255,255,0.095),0 2px 5px rgba(0,0,0,0.32);cursor:pointer;white-space:nowrap;transition:background 0.2s ease,color 0.2s ease,box-shadow 0.2s ease,transform 0.12s ease;touch-action:manipulation;-webkit-tap-highlight-color:transparent;}',
                    '.wspb-model-btn:hover,.wspb-model-btn.is-open{background:linear-gradient(180deg,#373c45 0%,#2b2f37 100%);color:#f5f7fa;box-shadow:inset 0 1px 0 rgba(255,255,255,0.13),0 3px 7px rgba(0,0,0,0.36);}',
                    '.wspb-model-btn:active{transform:scale(0.97);}',
                    '.wspb-model-btn:focus-visible{outline:1.5px solid rgba(226,232,240,0.48);outline-offset:2px;}',
                    '.wspb-model-left{display:inline-flex;align-items:center;gap:6px;}',
                    '.wspb-model-dot{width:5.5px;height:5.5px;border-radius:999px;background:#59a97d;flex-shrink:0;transition:background 0.25s ease,transform 0.25s ease;}',
                    '.wspb-model-btn.is-open .wspb-model-dot{background:#6ec696;transform:scale(1.1);}',
                    '.wspb-model-label{display:inline-block;transition:opacity 0.14s ease;}',
                    '.wspb-model-label.is-swapping{opacity:0;}',
                    '.wspb-model-chev{opacity:0.58;transition:transform 0.3s cubic-bezier(0.22,1,0.36,1),opacity 0.2s ease;flex-shrink:0;}',
                    '.wspb-model-btn.is-open .wspb-model-chev{transform:rotate(180deg);opacity:0.95;}',
                    /* Bottom-right corner-protruding circular Send pod (halfway outside capsule bottom-right) */
                    '.wspb-send{position:absolute;right:-12px;bottom:-14px;z-index:3;display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;border-radius:999px;border:0;cursor:pointer;overflow:hidden;background:linear-gradient(180deg,#393e48 0%,#2d3139 100%);color:rgba(232,236,242,0.58);box-shadow:inset 0 1px 0 rgba(255,255,255,0.10),0 2px 6px rgba(0,0,0,0.36);transition:background 0.24s ease,color 0.24s ease,box-shadow 0.24s ease,transform 0.14s ease;touch-action:manipulation;-webkit-tap-highlight-color:transparent;}',
                    '.wspb-send:hover{background:linear-gradient(180deg,#434954 0%,#343841 100%);color:rgba(244,246,249,0.88);}',
                    '.wspb-send:active{transform:scale(0.94);}',
                    '.wspb-pill.has-text .wspb-send{background:linear-gradient(180deg,#eaedf2 0%,#d7dce5 100%);color:#171a1f;box-shadow:inset 0 1px 0 rgba(255,255,255,0.7),0 3px 8px rgba(0,0,0,0.34);}',
                    '.wspb-pill.has-text .wspb-send:hover{background:linear-gradient(180deg,#f5f7fa 0%,#e3e7ee 100%);}',
                    '.wspb-send:focus-visible{outline:1.5px solid rgba(226,232,240,0.55);outline-offset:2px;}',
                    '.wspb-send.is-sent,.wspb-pill.has-text .wspb-send.is-sent{background:linear-gradient(180deg,#368b5e 0%,#286e48 100%);color:#effaf3;box-shadow:inset 0 1px 0 rgba(255,255,255,0.22),0 3px 9px rgba(0,0,0,0.35);}',
                    '.wspb-send.is-error,.wspb-pill.has-text .wspb-send.is-error{background:linear-gradient(180deg,#9c3a42 0%,#802e35 100%);color:#fdf1f2;box-shadow:inset 0 1px 0 rgba(255,255,255,0.16),0 3px 9px rgba(0,0,0,0.35);}',
                    '.wspb-icon{position:absolute;inset:0;margin:auto;transition:transform 0.3s cubic-bezier(0.22,1,0.36,1),opacity 0.22s ease;}',
                    '.wspb-icon-arrow{opacity:1;transform:translateY(0);}',
                    '.wspb-send.is-sent .wspb-icon-arrow,.wspb-send.is-error .wspb-icon-arrow{opacity:0;transform:translateY(-4px);}',
                    '.wspb-icon-check{opacity:0;transform:scale(0.86);}',
                    '.wspb-send.is-sent .wspb-icon-check{opacity:1;transform:scale(1);}',
                    '.wspb-check-path{stroke-dasharray:22;stroke-dashoffset:22;transition:stroke-dashoffset 0s linear 0.26s;}',
                    '.wspb-send.is-sent .wspb-check-path{stroke-dashoffset:0;transition:stroke-dashoffset 0.38s cubic-bezier(0.22,1,0.36,1) 0.05s;}',
                    '.wspb-icon-alert{opacity:0;transform:scale(0.84);}',
                    '.wspb-send.is-error .wspb-icon-alert{opacity:1;transform:scale(1);}',
                    /* Transparent dropdown container aligned cleanly under Model lug (WebGL builds body + ASCII sweep) */
                    '.wspb-dropdown{position:absolute;left:-6px;top:calc(100% + 26px);z-index:4;width:226px;max-width:calc(100vw - 44px);padding:6px;border-radius:16px;background:transparent;visibility:hidden;pointer-events:none;box-sizing:border-box;}',
                    '.wspb-dropdown.is-visible{visibility:visible;}',
                    '.wspb-dropdown.is-interactive{pointer-events:auto;}',
                    '.wspb-model-indicator{position:absolute;left:6px;right:6px;top:0;height:34px;border-radius:10px;background:rgba(255,255,255,0.068);opacity:0;pointer-events:none;transition:transform 0.28s cubic-bezier(0.22,1,0.36,1),opacity 0.2s ease;}',
                    '.wspb-model-option{position:relative;z-index:1;display:flex;align-items:center;justify-content:space-between;width:100%;height:34px;padding:0 11px;border:0;border-radius:10px;background:transparent;color:rgba(225,229,236,0.78);font-family:inherit;font-size:12.5px;font-weight:500;cursor:pointer;text-align:left;transition:color 0.16s ease;touch-action:manipulation;-webkit-tap-highlight-color:transparent;}',
                    '.wspb-model-option:hover,.wspb-model-option[aria-selected="true"]{color:#f3f5f8;}',
                    '.wspb-model-option:focus-visible{outline:1.5px solid rgba(226,232,240,0.42);outline-offset:-1px;}',
                    '.wspb-opt-left{display:flex;align-items:center;gap:8px;min-width:0;}',
                    '.wspb-opt-dot{width:5.5px;height:5.5px;border-radius:999px;background:rgba(255,255,255,0.16);opacity:0;transition:background 0.2s ease,opacity 0.18s ease;flex-shrink:0;}',
                    '.wspb-model-option[aria-selected="true"] .wspb-opt-dot{background:#59a97d;}',
                    '.wspb-opt-text{display:inline-flex;align-items:baseline;white-space:pre;}',
                    '.wspb-opt-scram{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:11.5px;letter-spacing:0.04em;color:rgba(204,212,224,0.68);}',
                    '.wspb-opt-meta{display:inline-flex;align-items:baseline;font-size:11px;font-weight:400;color:rgba(218,223,232,0.42);white-space:pre;transition:color 0.16s ease;}',
                    '.wspb-opt-meta .wspb-opt-scram{font-size:10.5px;color:rgba(190,198,212,0.52);}',
                    '.wspb-model-option[aria-selected="true"] .wspb-opt-meta{color:rgba(134,210,165,0.84);}',
                    /* Unified Direct-WebGL Canvas anchored to capsule form */
                    '.wspb-canvas{position:absolute;z-index:1;pointer-events:none;display:block;background:transparent;}',
                    '@media (max-width:420px){.wspb-wrap{padding:0 15px 20px 8px;}.wspb-pill{height:52px;}.wspb-input-row{padding:5px 38px 0 20px;}.wspb-input{font-size:14px;}.wspb-model-btn{min-width:86px;padding:0 10px 0 10px;height:30px;bottom:-13px;left:-5px;}.wspb-send{width:40px;height:40px;bottom:-13px;right:-10px;}.wspb-dropdown{left:-5px;top:calc(100% + 24px);}}'
                ].join('');
                document.head.appendChild(style);
            }

            _mountDOM() {
                this.host.innerHTML = '';

                this.wrap = document.createElement('div');
                this.wrap.className = 'wspb-wrap';

                this.form = document.createElement('form');
                this.form.className = 'wspb-pill';
                this.form.setAttribute('novalidate', '');
                this.form.setAttribute('autocomplete', 'off');

                // Upper clean input row inside capsule (clears protruding corner pods)
                const inputRow = document.createElement('div');
                inputRow.className = 'wspb-input-row';

                this.input = document.createElement('input');
                this.input.type = 'text';
                this.input.className = 'wspb-input';
                this.input.placeholder = this.placeholder;
                this.input.setAttribute('aria-label', 'Prompt input');
                this.input.setAttribute('autocomplete', 'off');

                this.clearBtn = document.createElement('button');
                this.clearBtn.type = 'button';
                this.clearBtn.className = 'wspb-clear';
                this.clearBtn.setAttribute('aria-label', 'Clear prompt');
                this.clearBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

                inputRow.appendChild(this.input);
                inputRow.appendChild(this.clearBtn);

                // Bottom-left protruding Model selector pill
                this.modelBtn = document.createElement('button');
                this.modelBtn.type = 'button';
                this.modelBtn.className = 'wspb-model-btn';
                this.modelBtn.setAttribute('aria-haspopup', 'listbox');
                this.modelBtn.setAttribute('aria-expanded', 'false');
                this.modelBtn.setAttribute('aria-label', 'Select model');

                const mLeft = document.createElement('span');
                mLeft.className = 'wspb-model-left';
                this.modelDot = document.createElement('span');
                this.modelDot.className = 'wspb-model-dot';
                this.modelDot.setAttribute('aria-hidden', 'true');
                this.modelLabel = document.createElement('span');
                this.modelLabel.className = 'wspb-model-label';
                this.modelLabel.textContent = this.models[this.selectedIndex].name;
                mLeft.appendChild(this.modelDot);
                mLeft.appendChild(this.modelLabel);

                this.modelBtn.appendChild(mLeft);
                this.modelBtn.insertAdjacentHTML(
                    'beforeend',
                    '<svg class="wspb-model-chev" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>'
                );

                // Bottom-right protruding circular Send pod -> sage checkmark / crimson alert
                this.sendBtn = document.createElement('button');
                this.sendBtn.type = 'submit';
                this.sendBtn.className = 'wspb-send';
                this.sendBtn.setAttribute('aria-label', 'Send prompt');
                this.sendBtn.innerHTML = [
                    '<svg class="wspb-icon wspb-icon-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
                    '  <path d="M12 19V5M6.5 10.5L12 5l5.5 5.5"/>',
                    '</svg>',
                    '<svg class="wspb-icon wspb-icon-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
                    '  <path class="wspb-check-path" d="M5 12.6l4.4 4.4L19 7.5"/>',
                    '</svg>',
                    '<svg class="wspb-icon wspb-icon-alert" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">',
                    '  <path d="M6 6l12 12M18 6L6 18"/>',
                    '</svg>'
                ].join('');

                // Dropdown sheet anchored directly beneath the Model pod
                this.dropdown = document.createElement('div');
                this.dropdown.className = 'wspb-dropdown';
                this.dropdown.setAttribute('role', 'listbox');
                this.dropdown.setAttribute('aria-label', 'Models');
                this.dropdown.setAttribute('aria-hidden', 'true');

                this.indicator = document.createElement('div');
                this.indicator.className = 'wspb-model-indicator';
                this.indicator.setAttribute('aria-hidden', 'true');
                this.dropdown.appendChild(this.indicator);

                this.optionButtons = [];
                this.optionStates = [];
                this.models.forEach((model, idx) => {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'wspb-model-option';
                    btn.setAttribute('role', 'option');
                    btn.setAttribute('aria-selected', idx === this.selectedIndex ? 'true' : 'false');

                    const left = document.createElement('span');
                    left.className = 'wspb-opt-left';

                    const dot = document.createElement('span');
                    dot.className = 'wspb-opt-dot';
                    dot.setAttribute('aria-hidden', 'true');

                    const nameWrap = document.createElement('span');
                    nameWrap.className = 'wspb-opt-text';
                    const nameLock = document.createElement('span');
                    const nameScram = document.createElement('span');
                    nameScram.className = 'wspb-opt-scram';
                    nameWrap.appendChild(nameLock);
                    nameWrap.appendChild(nameScram);

                    left.appendChild(dot);
                    left.appendChild(nameWrap);

                    const metaWrap = document.createElement('span');
                    metaWrap.className = 'wspb-opt-meta';
                    const metaLock = document.createElement('span');
                    const metaScram = document.createElement('span');
                    metaScram.className = 'wspb-opt-scram';
                    metaWrap.appendChild(metaLock);
                    metaWrap.appendChild(metaScram);

                    btn.appendChild(left);
                    btn.appendChild(metaWrap);
                    this.dropdown.appendChild(btn);
                    this.optionButtons.push(btn);
                    this.optionStates.push({
                        dot,
                        nameLock,
                        nameScram,
                        metaLock,
                        metaScram,
                        targetName: model.name,
                        targetMeta: model.meta || '',
                        rowY: (idx + 0.5) / this.models.length,
                        lastKey: ''
                    });
                });

                this.form.appendChild(inputRow);
                this.form.appendChild(this.modelBtn);
                this.form.appendChild(this.sendBtn);
                this.form.appendChild(this.dropdown);
                this.wrap.appendChild(this.form);
                this.host.appendChild(this.wrap);
            }

            _createStyledCanvas() {
                const c = document.createElement('canvas');
                c.className = 'wspb-canvas';
                c.setAttribute('aria-hidden', 'true');
                return c;
            }

            _initRenderer() {
                this.canvas = this._createStyledCanvas();
                this.form.insertBefore(this.canvas, this.form.firstChild);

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
                this.form.insertBefore(this.canvas, this.form.firstChild);
                this.ctx2d = this.canvas.getContext('2d');
                this.useWebGL = false;
                this._resize();
            }

            // Procedural 16-cell power-of-two (512x64) pure 7-bit ASCII font atlas
            // Zero external URLs or missing Unicode boxes across any OS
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
                        // Razor-sharp centered geometric seed dot (.)
                        ctx.fillRect(cx - 2.6, cy - 2.6, 5.2, 5.2);
                    } else if (i === 2) {
                        // Balanced precision colon (:)
                        ctx.fillRect(cx - 2.5, cy - 9.0, 5.0, 5.0);
                        ctx.fillRect(cx - 2.5, cy + 4.0, 5.0, 5.0);
                    } else if (i === 3) {
                        // Fine horizontal dash (-)
                        ctx.fillRect(cx - 9.0, cy - 1.8, 18.0, 3.6);
                    } else if (i === 4) {
                        // Fine vertical bar (|)
                        ctx.fillRect(cx - 1.8, cy - 16.0, 3.6, 32.0);
                    } else if (i === 5) {
                        // Architectural crosshair (+)
                        ctx.fillRect(cx - 8.5, cy - 1.8, 17.0, 3.6);
                        ctx.fillRect(cx - 1.8, cy - 9.5, 3.6, 19.0);
                    } else if (i === 8) {
                        // Clean double hairline (=)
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
                        u_origin:     gl.getUniformLocation(program, 'u_origin'),
                        u_box:        gl.getUniformLocation(program, 'u_box'),
                        u_modRect:    gl.getUniformLocation(program, 'u_modRect'),
                        u_modMeta:    gl.getUniformLocation(program, 'u_modMeta'),
                        u_sndGeom:    gl.getUniformLocation(program, 'u_sndGeom'),
                        u_wellData:   gl.getUniformLocation(program, 'u_wellData'),
                        u_dpr:        gl.getUniformLocation(program, 'u_dpr'),
                        u_time:       gl.getUniformLocation(program, 'u_time'),
                        u_phase:      gl.getUniformLocation(program, 'u_phase'),
                        u_hover:      gl.getUniformLocation(program, 'u_hover'),
                        u_focus:      gl.getUniformLocation(program, 'u_focus'),
                        u_typePulse:  gl.getUniformLocation(program, 'u_typePulse'),
                        u_mouse:      gl.getUniformLocation(program, 'u_mouse'),
                        u_ripples:    gl.getUniformLocation(program, 'u_ripples'),
                        u_sendT:      gl.getUniformLocation(program, 'u_sendT'),
                        u_clearT:     gl.getUniformLocation(program, 'u_clearT'),
                        u_errT:       gl.getUniformLocation(program, 'u_errT'),
                        u_modelId:    gl.getUniformLocation(program, 'u_modelId'),
                        u_dropRect:   gl.getUniformLocation(program, 'u_dropRect'),
                        u_dropParams: gl.getUniformLocation(program, 'u_dropParams'),
                        u_dropMeta:   gl.getUniformLocation(program, 'u_dropMeta'),
                        u_btnHover:   gl.getUniformLocation(program, 'u_btnHover')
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
                    if (document.hidden) {
                        this.stop();
                    } else if (!this._destroyed) {
                        this.start();
                    }
                };

                window.addEventListener('resize', this._onResize);
                document.addEventListener('visibilitychange', this._onVisibility);
                if (typeof ResizeObserver !== 'undefined') {
                    this._ro = new ResizeObserver(this._onResize);
                    this._ro.observe(this.host);
                    this._ro.observe(this.form);
                }

                this._onPointerMove = (e) => {
                    const rect = this.form.getBoundingClientRect();
                    const nx = e.clientX - (rect.left + rect.width * 0.5);
                    const ny = e.clientY - (rect.top + rect.height * 0.5);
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

                this._onModEnter = () => { this.modHoverTarget = 1; };
                this._onModLeave = () => { this.modHoverTarget = 0; };
                this._onSndEnter = () => { this.sndHoverTarget = 1; };
                this._onSndLeave = () => { this.sndHoverTarget = 0; };

                this._onFocus = () => {
                    this.focusTarget = 1;
                    this.form.classList.add('is-focused');
                };
                this._onBlur = () => {
                    this.focusTarget = 0;
                    this.form.classList.remove('is-focused');
                };
                this._onInput = () => {
                    this.form.classList.toggle('has-text', this.input.value.length > 0);
                    this.triggerTypeRipple();
                };
                this._onClearClick = () => {
                    this.triggerClear();
                    this.input.focus();
                };
                this._onSubmit = (e) => {
                    e.preventDefault();
                    const value = this.input.value.trim();
                    if (!value) {
                        this.triggerError();
                        return;
                    }
                    this.triggerSend();
                    if (this.onSubmit) this.onSubmit(value, this.models[this.selectedIndex]);
                    this.input.value = '';
                    this.form.classList.remove('has-text');
                };

                this._onModelBtnClick = () => {
                    this.toggleDropdown();
                };
                this._onDocPointerDown = (e) => {
                    if (this.dropOpen && !this.wrap.contains(e.target)) {
                        this.closeDropdown();
                    }
                };
                this._onKeyDown = (e) => {
                    if (e.key === 'Escape') {
                        if (this.dropOpen) {
                            e.preventDefault();
                            this.closeDropdown();
                            this.modelBtn.focus();
                        } else if (document.activeElement === this.input && this.input.value.length > 0) {
                            e.preventDefault();
                            this.triggerClear();
                        }
                    } else if (this.dropOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                        e.preventDefault();
                        const dir = e.key === 'ArrowDown' ? 1 : -1;
                        const cur = this.hoveredModelIdx >= 0 ? this.hoveredModelIdx : this.selectedIndex;
                        const next = (cur + dir + this.models.length) % this.models.length;
                        this.hoveredModelIdx = next;
                        this._syncIndicator(next);
                        this._updateDropHoverY(next);
                        this.optionButtons[next].focus();
                    }
                };
                this._onDropLeave = () => {
                    this.hoveredModelIdx = -1;
                    this.dropHoverTarget = 0;
                    this._syncIndicator(this.selectedIndex);
                };

                this._optHandlers = this.optionButtons.map((btn, idx) => {
                    const onClick = () => {
                        this.setModel(this.models[idx].id, true);
                        this.closeDropdown();
                        this.input.focus();
                    };
                    const onEnter = () => {
                        this.hoveredModelIdx = idx;
                        this._syncIndicator(idx);
                        this._updateDropHoverY(idx);
                    };
                    btn.addEventListener('click', onClick);
                    btn.addEventListener('pointerenter', onEnter);
                    return { btn, onClick, onEnter };
                });

                this.form.addEventListener('pointermove', this._onPointerMove);
                this.form.addEventListener('pointerleave', this._onPointerLeave);
                this.modelBtn.addEventListener('pointerenter', this._onModEnter);
                this.modelBtn.addEventListener('pointerleave', this._onModLeave);
                this.sendBtn.addEventListener('pointerenter', this._onSndEnter);
                this.sendBtn.addEventListener('pointerleave', this._onSndLeave);
                this.input.addEventListener('focus', this._onFocus);
                this.input.addEventListener('blur', this._onBlur);
                this.input.addEventListener('input', this._onInput);
                this.clearBtn.addEventListener('click', this._onClearClick);
                this.form.addEventListener('submit', this._onSubmit);
                this.modelBtn.addEventListener('click', this._onModelBtnClick);
                this.dropdown.addEventListener('pointerleave', this._onDropLeave);
                this.wrap.addEventListener('keydown', this._onKeyDown);
                document.addEventListener('pointerdown', this._onDocPointerDown);
            }

            // Measure exact capsule, corner pods, and dropdown geometry (capsule-local CSS px)
            _measureGeometry() {
                if (!this.form) return;
                const fRect = this.form.getBoundingClientRect();
                if (fRect.width <= 0 || fRect.height <= 0) return;

                const ox = fRect.left + fRect.width * 0.5;
                const oy = fRect.top + fRect.height * 0.5;

                this.pillW = fRect.width;
                this.pillH = fRect.height;
                this.pillR = Math.min(fRect.height * 0.5, fRect.width * 0.5);

                if (this.modelBtn) {
                    const mW = this.modelBtn.offsetWidth;
                    const mH = this.modelBtn.offsetHeight;
                    const mCx = (this.modelBtn.offsetLeft + mW * 0.5) - this.pillW * 0.5;
                    const mCy = (this.modelBtn.offsetTop + mH * 0.5) - this.pillH * 0.5;
                    this.modRect = {
                        cx: mCx,
                        cy: mCy,
                        hw: mW * 0.5,
                        hh: mH * 0.5,
                        r: Math.min(mH * 0.5, mW * 0.5)
                    };
                }

                if (this.sendBtn) {
                    const sW = this.sendBtn.offsetWidth;
                    const sH = this.sendBtn.offsetHeight;
                    const sCx = (this.sendBtn.offsetLeft + sW * 0.5) - this.pillW * 0.5;
                    const sCy = (this.sendBtn.offsetTop + sH * 0.5) - this.pillH * 0.5;
                    this.sndGeom = {
                        cx: sCx,
                        cy: sCy,
                        r: Math.min(sW, sH) * 0.5
                    };
                }

                if (this.dropdown) {
                    const dW = this.dropdown.offsetWidth;
                    const dH = this.dropdown.offsetHeight;
                    const dCx = (this.dropdown.offsetLeft + dW * 0.5) - this.pillW * 0.5;
                    const dCy = (this.dropdown.offsetTop + dH * 0.5) - this.pillH * 0.5;
                    this.dropRest = { cx: dCx, cy: dCy, hw: Math.max(10, dW * 0.5), hh: Math.max(10, dH * 0.5) };

                    const activeBtn = this.optionButtons[this.selectedIndex];
                    if (activeBtn) {
                        const ay = (this.dropdown.offsetTop + activeBtn.offsetTop + activeBtn.offsetHeight * 0.5) - this.pillH * 0.5;
                        this.dropActiveTargetY = ay;
                        if (this.dropActiveY === 0) this.dropActiveY = ay;
                    }
                }
                // Keep unused ref harmless in strict environments
                void ox; void oy;
            }

            _updateDropHoverY(idx) {
                const btn = this.optionButtons[idx];
                if (!btn || !this.dropdown) return;
                const hy = (this.dropdown.offsetTop + btn.offsetTop + btn.offsetHeight * 0.5) - this.pillH * 0.5;
                if (this.dropHoverAmt < 0.05) this.dropHoverY = hy;
                this.dropHoverTargetY = hy;
                this.dropHoverTarget = 1;
            }

            _syncIndicator(idx) {
                const btn = this.optionButtons[idx];
                if (!btn || !this.indicator) return;
                this.indicator.style.transform = 'translateY(' + btn.offsetTop + 'px)';
            }

            _syncOptionUI(animateLabel) {
                const model = this.models[this.selectedIndex];
                if (!model) return;
                this.optionButtons.forEach((btn, idx) => {
                    btn.setAttribute('aria-selected', idx === this.selectedIndex ? 'true' : 'false');
                });
                this._syncIndicator(this.selectedIndex);

                if (animateLabel && this.modelLabel) {
                    if (this._swapTimer) clearTimeout(this._swapTimer);
                    this.modelLabel.classList.add('is-swapping');
                    this._swapTimer = setTimeout(() => {
                        if (this.modelLabel) {
                            this.modelLabel.textContent = model.name;
                            this.modelLabel.classList.remove('is-swapping');
                            requestAnimationFrame(() => this._measureGeometry());
                        }
                        this._swapTimer = null;
                    }, 95);
                } else if (this.modelLabel) {
                    this.modelLabel.textContent = model.name;
                    requestAnimationFrame(() => this._measureGeometry());
                }
            }

            // Drive per-character technical ASCII decode synced precisely to WebGL sweepFront
            _updateRowDecode(force) {
                const front = this.dropFront;
                const prog = this.dropProg;
                const pool = this._decodePool;
                const step = this._decodeStep;

                if (prog <= 0.004) {
                    for (let i = 0; i < this.optionStates.length; i++) {
                        const st = this.optionStates[i];
                        if (!force && st.lastKey === 'H') continue;
                        st.nameLock.textContent = '';
                        st.nameScram.textContent = '';
                        st.metaLock.textContent = '';
                        st.metaScram.textContent = '';
                        st.dot.style.opacity = '0';
                        st.lastKey = 'H';
                    }
                    if (this.indicator) this.indicator.style.opacity = '0';
                    return;
                }

                if (prog >= 0.996) {
                    for (let i = 0; i < this.optionStates.length; i++) {
                        const st = this.optionStates[i];
                        if (!force && st.lastKey === 'D') continue;
                        st.nameLock.textContent = st.targetName;
                        st.nameScram.textContent = '';
                        st.metaLock.textContent = st.targetMeta;
                        st.metaScram.textContent = '';
                        st.dot.style.opacity = '1';
                        st.lastKey = 'D';
                    }
                    if (this.indicator) this.indicator.style.opacity = '1';
                    return;
                }

                const splitText = (str, baseDiag, spread, salt) => {
                    let locked = '';
                    let scram = '';
                    const len = str.length;
                    if (len === 0) return { locked, scram };

                    for (let c = 0; c < len; c++) {
                        const ch = str[c];
                        const trig = baseDiag + (c / Math.max(len, 1)) * spread;
                        const tC = (front - trig) / 0.16;
                        if (tC >= 1.0 && scram.length === 0) {
                            locked += ch;
                        } else if (tC > 0.0) {
                            if (ch === ' ') {
                                scram += ' ';
                            } else if (tC >= 1.0) {
                                scram += ch;
                            } else {
                                const h = (step * 7 + c * 13 + salt * 29) % pool.length;
                                scram += pool[Math.abs(h)];
                            }
                        } else {
                            // Keep unrevealed tail empty so text builds cleanly left-to-right
                            break;
                        }
                    }
                    return { locked, scram };
                };

                for (let i = 0; i < this.optionStates.length; i++) {
                    const st = this.optionStates[i];
                    const rowBase = st.rowY * 0.72;
                    const dotOn = front > (rowBase + 0.04) ? '1' : '0';
                    const nameRes = splitText(st.targetName, rowBase - 0.03, 0.11, i + 1);
                    const metaRes = splitText(st.targetMeta, rowBase + 0.07, 0.14, i + 11);
                    const key = dotOn + '|' + nameRes.locked + '|' + nameRes.scram + '|' + metaRes.locked + '|' + metaRes.scram;
                    if (!force && key === st.lastKey) continue;
                    st.nameLock.textContent = nameRes.locked;
                    st.nameScram.textContent = nameRes.scram;
                    st.metaLock.textContent = metaRes.locked;
                    st.metaScram.textContent = metaRes.scram;
                    st.dot.style.opacity = dotOn;
                    st.lastKey = key;
                }

                if (this.indicator) {
                    const indA = Math.max(0, Math.min(1, (prog - 0.62) / 0.34));
                    this.indicator.style.opacity = indA.toFixed(3);
                }
            }

            _resize() {
                if (!this.form || !this.canvas) return;
                this._measureGeometry();
                this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
                // Dynamically ensure room for any number of model rows during ASCII sweep
                this.padBottom = Math.max(220, 68 + this.models.length * 36 + 64);

                const cssW = this.pillW + this.padLeft + this.padRight;
                const cssH = this.pillH + this.padTop + this.padBottom;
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

            openDropdown() {
                if (this._destroyed) return;
                this._measureGeometry();
                this.dropOpen = true;
                this.dropDir = 1.0;
                this.dropdown.classList.add('is-visible', 'is-interactive');
                this.dropdown.setAttribute('aria-hidden', 'false');
                this.modelBtn.classList.add('is-open');
                this.modelBtn.setAttribute('aria-expanded', 'true');
                this._syncIndicator(this.selectedIndex);
            }

            closeDropdown() {
                if (this._destroyed) return;
                this.dropOpen = false;
                this.dropDir = -1.0;
                this.dropHoverTarget = 0;
                this.hoveredModelIdx = -1;
                this.dropdown.classList.remove('is-interactive');
                this.dropdown.setAttribute('aria-hidden', 'true');
                this.modelBtn.classList.remove('is-open');
                this.modelBtn.setAttribute('aria-expanded', 'false');
            }

            toggleDropdown() {
                if (this.dropOpen) this.closeDropdown();
                else this.openDropdown();
            }

            setModel(id, triggerPulse = true) {
                if (this._destroyed) return;
                const idx = this.models.findIndex((m) => m.id === id);
                if (idx < 0) return;
                const changed = idx !== this.selectedIndex;
                this.selectedIndex = idx;
                this._syncOptionUI(changed);
                if (triggerPulse) {
                    this.modelPulseT = 0.0;
                    this.typePulse = Math.min(1.0, this.typePulse + 0.18);
                }
                if (changed && this.onModelChange) {
                    this.onModelChange(this.models[idx]);
                }
            }

            // Trigger a subtle optical bevel sheen while typing
            triggerTypeRipple() {
                if (this._destroyed) return;
                this.typePulse = Math.min(1.0, this.typePulse + 0.22);
                this.ripples[this._nextRippleSlot] = 0.0;
                this._nextRippleSlot = (this._nextRippleSlot + 1) % 3;
            }

            // GREEN ACTION: calm sage checkmark draw-on + perimeter light trace from Send corner
            triggerSend() {
                if (this._destroyed) return;
                if (this._errTimer) { clearTimeout(this._errTimer); this._errTimer = null; }
                if (this._sentTimer) clearTimeout(this._sentTimer);
                this.errT = -1;
                this.clearT = -1;
                this.sendT = 0.0;
                this.typePulse = 0.35;
                if (this.sendBtn) {
                    this.sendBtn.classList.remove('is-error', 'is-sent');
                    void this.sendBtn.offsetWidth;
                    this.sendBtn.classList.add('is-sent');
                    this._sentTimer = setTimeout(() => {
                        if (this.sendBtn) this.sendBtn.classList.remove('is-sent');
                        this._sentTimer = null;
                    }, 1450);
                }
            }

            // RED ACTION: clears input & sweeps a restrained crimson rim highlight
            triggerClear() {
                if (this._destroyed) return;
                const prev = this.input ? this.input.value : '';
                if (this.input) this.input.value = '';
                if (this.form) this.form.classList.remove('has-text');
                this.clearT = 0.0;
                if (this.onClear) this.onClear(prev);
            }

            // RED ACTION: single calm crimson sigh on empty submit
            triggerError() {
                if (this._destroyed) return;
                if (this._sentTimer) { clearTimeout(this._sentTimer); this._sentTimer = null; }
                if (this._errTimer) clearTimeout(this._errTimer);
                this.sendT = -1;
                this.errT = 0.0;
                if (this.sendBtn) {
                    this.sendBtn.classList.remove('is-sent', 'is-error');
                    void this.sendBtn.offsetWidth;
                    this.sendBtn.classList.add('is-error');
                    this._errTimer = setTimeout(() => {
                        if (this.sendBtn) this.sendBtn.classList.remove('is-error');
                        this._errTimer = null;
                    }, 920);
                }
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
                this._decodeStep = Math.floor(this.time * 22.0);

                // Calm, frame-rate-independent lighting damping
                const kState = 1 - Math.exp(-dt * 4.8);
                this.hoverVal += (this.hoverTarget - this.hoverVal) * kState;
                this.focusVal += (this.focusTarget - this.focusVal) * kState;
                this.modHoverVal += (this.modHoverTarget - this.modHoverVal) * (1 - Math.exp(-dt * 8.0));
                this.sndHoverVal += (this.sndHoverTarget - this.sndHoverVal) * (1 - Math.exp(-dt * 8.0));
                this.typePulse *= Math.exp(-dt * 1.8);
                this.modelIdVal += (this.selectedIndex - this.modelIdVal) * (1 - Math.exp(-dt * 4.0));

                // Quiet, unhurried caustic orbit calibrated per model
                const baseSpeed = this.selectedIndex === 1 ? 0.048 : (this.selectedIndex === 2 ? 0.015 : 0.025);
                const targetSpeed = baseSpeed + 0.012 * this.focusVal + 0.006 * this.typePulse;
                this.currentSpeed += (targetSpeed - this.currentSpeed) * (1 - Math.exp(-dt * 3.0));
                this.phase = (this.phase + dt * this.currentSpeed) % 1000.0;

                const kMouse = 1 - Math.exp(-dt * 7.0);
                this.mouseX += (this.mouseTargetX - this.mouseX) * kMouse;
                this.mouseY += (this.mouseTargetY - this.mouseY) * kMouse;

                // ASCII sweep clock: ~0.58s deliberate open, ~0.30s brisk reverse close
                if (this.dropOpen) {
                    this.dropProg = Math.min(1.0, this.dropProg + dt / 0.58);
                } else {
                    this.dropProg = Math.max(0.0, this.dropProg - dt / 0.30);
                    if (this.dropProg <= 0.002 && this.dropdown.classList.contains('is-visible')) {
                        this.dropdown.classList.remove('is-visible');
                    }
                }
                const easeSweep = this.dropDir > 0
                    ? (1.0 - Math.pow(1.0 - this.dropProg, 2.35))
                    : (this.dropProg * this.dropProg * (3.0 - 2.0 * this.dropProg));
                this.dropFront = -0.22 + 1.48 * easeSweep;
                this._updateRowDecode(false);

                const kRow = 1 - Math.exp(-dt * 12.0);
                this.dropHoverAmt += (this.dropHoverTarget - this.dropHoverAmt) * kRow;
                this.dropHoverY += (this.dropHoverTargetY - this.dropHoverY) * kRow;
                this.dropActiveY += (this.dropActiveTargetY - this.dropActiveY) * kRow;

                // Advance active ripple & semantic action clocks
                for (let i = 0; i < 3; i++) {
                    if (this.ripples[i] >= 0) {
                        this.ripples[i] += dt * 0.62;
                        if (this.ripples[i] >= 1.0) this.ripples[i] = -1;
                    }
                }
                if (this.sendT >= 0) {
                    this.sendT += dt * 0.68;
                    if (this.sendT >= 1.0) this.sendT = -1;
                }
                if (this.clearT >= 0) {
                    this.clearT += dt * 1.05;
                    if (this.clearT >= 1.0) this.clearT = -1;
                }
                if (this.errT >= 0) {
                    this.errT += dt * 0.85;
                    if (this.errT >= 1.0) this.errT = -1;
                }
                if (this.modelPulseT >= 0) {
                    this.modelPulseT += dt * 0.95;
                    if (this.modelPulseT >= 1.0) this.modelPulseT = -1;
                }

                const ox = this.padLeft + this.pillW * 0.5;
                const oy = this.padTop + this.pillH * 0.5;
                const bp = this.bossPad;

                if (this.useWebGL && this.gl) {
                    const gl = this.gl;
                    const L = this.locs;
                    gl.activeTexture(gl.TEXTURE0);
                    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
                    gl.clear(gl.COLOR_BUFFER_BIT);
                    gl.uniform2f(L.u_vp, this.canvas.width, this.canvas.height);
                    gl.uniform2f(L.u_origin, ox, oy);
                    gl.uniform3f(L.u_box, this.pillW * 0.5, this.pillH * 0.5, this.pillR);
                    gl.uniform4f(L.u_modRect, this.modRect.cx, this.modRect.cy, this.modRect.hw + bp, this.modRect.hh + bp);
                    gl.uniform2f(L.u_modMeta, this.modRect.r + bp, this.modRect.r);
                    gl.uniform3f(L.u_sndGeom, this.sndGeom.cx, this.sndGeom.cy, this.sndGeom.r + bp);
                    gl.uniform4f(L.u_wellData, this.modRect.hw, this.modRect.hh, this.sndGeom.r, this.wellPad);
                    gl.uniform1f(L.u_dpr, this.dpr);
                    gl.uniform1f(L.u_time, this.time);
                    gl.uniform1f(L.u_phase, this.phase);
                    gl.uniform1f(L.u_hover, this.hoverVal);
                    gl.uniform1f(L.u_focus, this.focusVal);
                    gl.uniform1f(L.u_typePulse, this.typePulse);
                    gl.uniform2f(L.u_mouse, this.mouseX, this.mouseY);
                    gl.uniform3f(L.u_ripples, this.ripples[0], this.ripples[1], this.ripples[2]);
                    gl.uniform1f(L.u_sendT, this.sendT);
                    gl.uniform1f(L.u_clearT, this.clearT);
                    gl.uniform1f(L.u_errT, this.errT);
                    gl.uniform1f(L.u_modelId, this.modelIdVal);
                    gl.uniform4f(L.u_dropRect, this.dropRest.cx, this.dropRest.cy, this.dropRest.hw, this.dropRest.hh);
                    gl.uniform4f(L.u_dropParams, this.dropProg, this.dropRadius, this.dropHoverY, this.dropActiveY);
                    gl.uniform4f(L.u_dropMeta, this.dropHoverAmt, this.modelPulseT, this.dropFront, this.dropDir);
                    gl.uniform2f(L.u_btnHover, this.modHoverVal, this.sndHoverVal);
                    gl.drawArrays(gl.TRIANGLES, 0, 6);
                } else if (this.ctx2d) {
                    renderStrokePromptCanvas2D(this.ctx2d, this.canvas.width, this.canvas.height, {
                        dpr: this.dpr,
                        ox: ox,
                        oy: oy,
                        bx: this.pillW * 0.5,
                        by: this.pillH * 0.5,
                        r: this.pillR,
                        modRect: {
                            cx: this.modRect.cx,
                            cy: this.modRect.cy,
                            hw: this.modRect.hw + bp,
                            hh: this.modRect.hh + bp,
                            r: this.modRect.r + bp
                        },
                        sndGeom: {
                            cx: this.sndGeom.cx,
                            cy: this.sndGeom.cy,
                            r: this.sndGeom.r + bp
                        },
                        focus: this.focusVal,
                        sendT: this.sendT,
                        clearT: this.clearT,
                        errT: this.errT,
                        dropProg: this.dropProg,
                        dropRect: this.dropRest,
                        dropRadius: this.dropRadius,
                        modelPulseT: this.modelPulseT
                    });
                }

                this._rafId = requestAnimationFrame((t) => this._tick(t));
            }

            destroy() {
                this._destroyed = true;
                this.stop();
                if (this._sentTimer) { clearTimeout(this._sentTimer); this._sentTimer = null; }
                if (this._errTimer) { clearTimeout(this._errTimer); this._errTimer = null; }
                if (this._swapTimer) { clearTimeout(this._swapTimer); this._swapTimer = null; }
                if (this._ro) this._ro.disconnect();
                window.removeEventListener('resize', this._onResize);
                document.removeEventListener('visibilitychange', this._onVisibility);
                document.removeEventListener('pointerdown', this._onDocPointerDown);
                if (this.form) {
                    this.form.removeEventListener('pointermove', this._onPointerMove);
                    this.form.removeEventListener('pointerleave', this._onPointerLeave);
                    this.form.removeEventListener('submit', this._onSubmit);
                }
                if (this.modelBtn) {
                    this.modelBtn.removeEventListener('click', this._onModelBtnClick);
                    this.modelBtn.removeEventListener('pointerenter', this._onModEnter);
                    this.modelBtn.removeEventListener('pointerleave', this._onModLeave);
                }
                if (this.sendBtn) {
                    this.sendBtn.removeEventListener('pointerenter', this._onSndEnter);
                    this.sendBtn.removeEventListener('pointerleave', this._onSndLeave);
                }
                if (this.input) {
                    this.input.removeEventListener('focus', this._onFocus);
                    this.input.removeEventListener('blur', this._onBlur);
                    this.input.removeEventListener('input', this._onInput);
                }
                if (this.clearBtn) this.clearBtn.removeEventListener('click', this._onClearClick);
                if (this.dropdown) this.dropdown.removeEventListener('pointerleave', this._onDropLeave);
                if (this.wrap) this.wrap.removeEventListener('keydown', this._onKeyDown);
                if (this._optHandlers) {
                    this._optHandlers.forEach(({ btn, onClick, onEnter }) => {
                        btn.removeEventListener('click', onClick);
                        btn.removeEventListener('pointerenter', onEnter);
                    });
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

if (typeof window !== "undefined") window.WebGLStrokePromptBar = WebGLStrokePromptBar;
})();
