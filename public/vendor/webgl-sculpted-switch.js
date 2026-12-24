/* AGwargon scope wrapper */
(function(){
/**
 * WebGLSculptedSwitch — Complete Standalone Sculpted Graphite Switch
 * Direct-WebGL machined toggle switch with organic smin outer chassis
 * reshaping, spring-gliding anodized puck, rotating Crimson (OFF) <->
 * Sage (ON) indicator aperture, engraved track detents ("|" / "O"),
 * calm perimeter bevel sweep, drag/click/keyboard support, and Canvas 2D
 * fallback. Idles at 0% GPU when settled. Zero external dependencies.
 *
 * Usage:
 *   // Mount into any sized container (e.g., 62px x 30px, overflow: visible)
 *   const sw = new WebGLSculptedSwitch("#mySwitch", {
 *     checked: true,
 *     ariaLabel: "Enable agent mode",
 *     onChange: (isChecked) => console.log("Checked:", isChecked)
 *   });
 */

const SWITCH_ASCII_GLYPHS = [" ",".",":","-","=","+","/","|"];

const VERTEX_SHADER_SOURCE = "attribute vec2 a_position;\nvoid main() {\n    gl_Position = vec4(a_position, 0.0, 1.0);\n}";

const FRAGMENT_SHADER_SOURCE = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n\nuniform sampler2D u_atlas;   // Procedural 8-glyph ASCII micro-strip (256x32)\nuniform vec2  u_vp;          // Physical canvas size (px)\nuniform float u_dpr;         // Device pixel ratio\nuniform vec2  u_box;         // Switch body half-width & half-height (CSS px)\nuniform float u_time;        // Continuous animation clock (seconds)\nuniform float u_pos;         // 0 = OFF (left/red), 1 = ON (right/green) spring\nuniform float u_vel;         // Normalized thumb velocity for kinetic stretch\nuniform float u_hover;       // 0..1 damped hover intensity\nuniform float u_press;       // 0..1 tactile depression depth\nuniform vec2  u_mouse;       // Cursor position in switch-centered CSS px\nuniform float u_sweepT;      // 0..1 active perimeter bevel sweep (-1 inactive)\nuniform float u_sweepDir;    // +1 turned ON (sage), -1 turned OFF (crimson)\nuniform float u_disabled;    // 0 = enabled, 1 = disabled\nuniform float u_reduced;     // 1 = prefers-reduced-motion\n\nconst float PI  = 3.14159265359;\nconst float TAU = 6.28318530718;\n\n// Sculpted Graphite machined hardware palette\nconst vec3 COL_SHADOW     = vec3(0.000, 0.000, 0.000);\nconst vec3 COL_WELL       = vec3(0.058, 0.064, 0.080);\nconst vec3 COL_WELL_HI    = vec3(0.092, 0.102, 0.125);\nconst vec3 COL_BODY_LO    = vec3(0.118, 0.130, 0.154);\nconst vec3 COL_BODY_HI    = vec3(0.194, 0.210, 0.242);\nconst vec3 COL_PUCK_LO    = vec3(0.155, 0.170, 0.200);\nconst vec3 COL_PUCK_HI    = vec3(0.255, 0.275, 0.314);\nconst vec3 COL_STEEL      = vec3(0.470, 0.502, 0.557);\nconst vec3 COL_SILVER     = vec3(0.770, 0.800, 0.850);\nconst vec3 COL_SPEC       = vec3(0.950, 0.962, 0.985);\n\n// Restrained semantic Green (ON) & Red (OFF)\nconst vec3 COL_SAGE       = vec3(0.300, 0.690, 0.475);\nconst vec3 COL_SAGE_LT    = vec3(0.740, 0.935, 0.820);\nconst vec3 COL_CRIMSON    = vec3(0.785, 0.285, 0.335);\nconst vec3 COL_CRIMSON_LT = vec3(0.960, 0.680, 0.710);\n\nmat2 rot2(float a) {\n    float c = cos(a);\n    float s = sin(a);\n    return mat2(c, -s, s, c);\n}\n\n// Polynomial smooth-min for organic Sculpted Graphite chassis fillets\nfloat smin(float a, float b, float k) {\n    float h = clamp(0.5 + 0.5 * (b - a) / max(k, 0.0001), 0.0, 1.0);\n    return mix(b, a, h) - k * h * (1.0 - h);\n}\n\n// Exact 2D rounded box SDF\nfloat sdRoundBox(vec2 p, vec2 b, float r) {\n    vec2 q = abs(p) - b + vec2(r);\n    return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;\n}\n\n// Premultiplied Porter-Duff source-over composite\nvoid over(inout vec4 dst, vec3 col, float alpha) {\n    float a = clamp(alpha, 0.0, 1.0);\n    dst.rgb = clamp(col, 0.0, 1.0) * a + dst.rgb * (1.0 - a);\n    dst.a   = a + dst.a * (1.0 - a);\n}\n\nfloat aaMask(float d, float px) {\n    return 1.0 - smoothstep(-px * 0.75, px * 0.75, d);\n}\n\nfloat shadowMask(float d, float blur) {\n    float b = max(blur, 0.5);\n    return 1.0 - smoothstep(-b * 0.18, b, d);\n}\n\nfloat hash21(vec2 p) {\n    vec3 p3 = fract(vec3(p.xyx) * 0.1031);\n    p3 += dot(p3, p3.yzx + 33.33);\n    return fract((p3.x + p3.y) * p3.z);\n}\n\nfloat sampleGlyph(float idx, vec2 uv) {\n    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;\n    float ci = clamp(floor(idx + 0.5), 0.0, 7.0);\n    float u = (ci + clamp(uv.x, 0.03, 0.97)) / 8.0;\n    float v = clamp(uv.y, 0.03, 0.97);\n    return texture2D(u_atlas, vec2(u, v)).a;\n}\n\n// Sculpted outer capsule that subtly reshapes/swells around the active puck\nfloat sdChassis(vec2 p, vec2 box, float thumbX) {\n    float dPill = sdRoundBox(p, box, box.y);\n    float swellR = box.y * 1.065;\n    float dSwell = length(p - vec2(thumbX * 0.96, 0.0)) - swellR;\n    return smin(dPill, dSwell, box.y * 0.44);\n}\n\n// Analytical central-difference normal for crisp 1px machined bevels\nvec2 sdChassisNormal(vec2 p, vec2 box, float thumbX) {\n    float e = 0.65;\n    vec2 g = vec2(\n        sdChassis(p + vec2(e, 0.0), box, thumbX) - sdChassis(p - vec2(e, 0.0), box, thumbX),\n        sdChassis(p + vec2(0.0, e), box, thumbX) - sdChassis(p - vec2(0.0, e), box, thumbX)\n    );\n    return normalize(g + vec2(1e-6));\n}\n\nvoid main() {\n    vec2 vpSafe = max(u_vp, vec2(1.0));\n    float dpr = max(u_dpr, 0.5);\n    // CSS pixel coordinates centered at (0,0), +Y downward\n    vec2 p = vec2(gl_FragCoord.x - 0.5 * vpSafe.x, (vpSafe.y - gl_FragCoord.y) - 0.5 * vpSafe.y) / dpr;\n    float px = 1.0 / dpr;\n\n    vec2 box = max(u_box, vec2(16.0, 10.0));\n    float bx = box.x;\n    float by = box.y;\n    float pos = clamp(u_pos, -0.06, 1.06);\n    float pos01 = clamp(u_pos, 0.0, 1.0);\n    float travel = max(bx - by, 1.0);\n    float thumbX = mix(-travel, travel, pos);\n    float dis = clamp(u_disabled, 0.0, 1.0);\n    float hov = u_hover * (1.0 - dis);\n    float prs = u_press * (1.0 - dis);\n    float velAbs = min(abs(u_vel), 2.5);\n\n    // Semantic Green (ON) <-> Red (OFF) blend\n    float semMix = smoothstep(0.08, 0.92, pos01);\n    vec3 semCol = mix(COL_CRIMSON, COL_SAGE, semMix);\n    vec3 semLt  = mix(COL_CRIMSON_LT, COL_SAGE_LT, semMix);\n    // Quietly desaturate if disabled\n    semCol = mix(semCol, COL_STEEL, dis * 0.65);\n    semLt  = mix(semLt,  COL_SILVER, dis * 0.65);\n\n    vec4 outCol = vec4(0.0);\n\n    // =================================================================\n    // 1. OUTER AMBIENT SHADOW & SUBTLE SEMANTIC SPILL\n    // =================================================================\n    float dCh = sdChassis(p, box, thumbX);\n\n    // Soft directional hardware drop shadow beneath chassis\n    float dChSh = sdChassis(p - vec2(0.0, max(by * 0.16, 2.2)), box + vec2(0.6), thumbX);\n    over(outCol, COL_SHADOW, shadowMask(dChSh, max(by * 0.42, 6.5)) * 0.56);\n\n    // Very subtle localized semantic ambient glow hugging the engaged end\n    float glowR = length(p - vec2(thumbX, 0.0)) / max(by * 1.45, 14.0);\n    float outerSpill = exp(-(glowR * glowR) * 1.65) * (0.11 + 0.05 * hov) * (1.0 - dis * 0.65);\n    if (dCh > -1.0) {\n        over(outCol, semCol, outerSpill * smoothstep(-1.0, 4.0, dCh));\n    }\n\n    // =================================================================\n    // 2. MACHINED GRAPHITE OUTER CHASSIS (WITH SMIN RESHAPING)\n    // =================================================================\n    // Extruded bottom architectural lip\n    float dLip = sdChassis(p - vec2(0.0, max(by * 0.055, 1.1)), box, thumbX);\n    over(outCol, vec3(0.032, 0.036, 0.046), aaMask(dLip, px));\n\n    // Main brushed matte graphite body\n    float chMask = aaMask(dCh, px);\n    float gradY = clamp((p.y + by) / max(2.0 * by, 1.0), 0.0, 1.0);\n    vec3 bodyCol = mix(COL_BODY_HI, COL_BODY_LO, gradY);\n    // Subtle metallic sheen toward the engaged puck end\n    float endBias = exp(-pow(abs(p.x - thumbX) / max(bx * 0.72, 10.0), 2.0));\n    bodyCol += semCol * endBias * (0.045 + 0.025 * hov);\n    over(outCol, bodyCol, chMask);\n\n    // Crisp 1px analytical overhead bevel + cursor specular + semantic sweep\n    if (abs(dCh + 0.6) < 2.6) {\n        vec2 nCh = sdChassisNormal(p, box, thumbX);\n        float rimBand = 1.0 - smoothstep(0.0, max(1.15, px * 1.25), abs(dCh + 0.55));\n        float keyLight = clamp(dot(nCh, normalize(vec2(-0.30, -0.95))), 0.0, 1.0);\n        float rimLight = clamp(dot(nCh, normalize(vec2( 0.25,  0.97))), 0.0, 1.0);\n\n        // Cursor-tracked subtle reflection along the machined bevel\n        vec2 toMouse = u_mouse - p;\n        float mDist = length(toMouse) / max(bx * 0.85, 22.0);\n        float mSpec = exp(-(mDist * mDist) * 1.9) * hov * 0.34;\n\n        vec3 bevelCol = mix(COL_STEEL, COL_SILVER, keyLight * 0.85);\n        bevelCol = mix(bevelCol, semLt, endBias * 0.36);\n        float bevelAlpha = rimBand * chMask * (0.18 + 0.36 * keyLight + 0.08 * rimLight + mSpec);\n        over(outCol, bevelCol, bevelAlpha);\n\n        // Calm 1px semantic perimeter trace gliding across the bevel on toggle\n        if (u_sweepT >= 0.0 && u_sweepT < 1.0 && u_reduced < 0.5) {\n            float st = u_sweepT;\n            float ease = 1.0 - (1.0 - st) * (1.0 - st) * (1.0 - st);\n            float waveX = mix(-bx * u_sweepDir, bx * u_sweepDir, ease);\n            float dw = (p.x - waveX) / max(bx * 0.38, 14.0);\n            float traceEnv = exp(-(dw * dw)) * sin(st * PI);\n            vec3 swCol = (u_sweepDir > 0.0) ? COL_SAGE_LT : COL_CRIMSON_LT;\n            over(outCol, swCol, rimBand * chMask * traceEnv * 0.85);\n        }\n    }\n\n    // =================================================================\n    // 3. RECESSED TRACK CHANNEL + ENGRAVED DETENTS (\"|\" & \"O\")\n    // =================================================================\n    float bezel = max(by * 0.185, 2.8);\n    vec2 tBox = max(box - vec2(bezel), vec2(6.0, 4.0));\n    float dTrack = sdRoundBox(p, tBox, tBox.y);\n    float trackMask = aaMask(dTrack, px);\n\n    // Recessed anodized socket well with subtle top inner shadow\n    float wellGrad = clamp((p.y + tBox.y) / max(2.0 * tBox.y, 1.0), 0.0, 1.0);\n    vec3 wellCol = mix(COL_WELL * 0.78, COL_WELL_HI, wellGrad);\n\n    // Subtle backlit semantic floor inside the recessed track\n    float trackFillX = clamp((p.x + tBox.x) / max(2.0 * tBox.x, 1.0), 0.0, 1.0);\n    // When ON (green), left exposed trail warms softly with sage; when OFF (red), right/left warms with crimson\n    float proxThumb = exp(-pow(abs(p.x - thumbX) / max(tBox.x * 0.95, 12.0), 2.0));\n    float wellTint = (0.14 + 0.16 * proxThumb + 0.05 * hov) * (1.0 - dis * 0.65);\n    wellCol = mix(wellCol, semCol * 0.58, wellTint);\n    over(outCol, wellCol, trackMask);\n\n    // Inner recessed bevel ring (shadow at top, crisp catch-light along bottom edge)\n    if (abs(dTrack + 0.5) < 2.2) {\n        float inRim = 1.0 - smoothstep(0.0, max(1.05, px * 1.2), abs(dTrack + 0.45));\n        float botCatch = smoothstep(-0.15 * tBox.y, 0.75 * tBox.y, p.y);\n        vec3 inRimCol = mix(COL_STEEL, semLt, 0.28 + 0.22 * proxThumb);\n        over(outCol, inRimCol, inRim * trackMask * (0.10 + 0.24 * botCatch));\n    }\n\n    // Whisper-quiet 1-row monochrome ASCII trail inside the track strictly during motion\n    if (trackMask > 0.01 && velAbs > 0.05 && u_reduced < 0.5) {\n        float cellSz = clamp(tBox.y * 0.58, 7.0, 13.0);\n        vec2 cId = floor(vec2(p.x, p.y + cellSz * 0.5) / cellSz);\n        vec2 cUv = fract(vec2(p.x, p.y + cellSz * 0.5) / cellSz);\n        if (abs(cId.y) < 0.5) {\n            float distBehind = (p.x - thumbX) * -sign(u_vel);\n            if (distBehind > tBox.y * 0.45 && distBehind < tBox.x * 1.65) {\n                float trailFade = (1.0 - smoothstep(tBox.y * 0.5, tBox.x * 1.55, distBehind)) * clamp(velAbs * 0.65, 0.0, 1.0);\n                float h = hash21(cId + vec2(floor(u_time * 10.0) * 0.13, 3.1));\n                float gIdx = (h > 0.74) ? 5.0 : ((h > 0.48) ? 3.0 : ((h > 0.24) ? 2.0 : 1.0));\n                float gM = sampleGlyph(gIdx, cUv);\n                over(outCol, mix(COL_SILVER, semLt, 0.55), gM * trackMask * trailFade * 0.36);\n            }\n        }\n    }\n\n    // Engraved \"|\" detent on left side of track (revealed softly when ON / Green)\n    float onReveal = smoothstep(0.28, 0.88, pos01);\n    if (onReveal > 0.01 && trackMask > 0.01) {\n        vec2 ip = p - vec2(-travel * 0.90, 0.0);\n        float barW = max(by * 0.052, 0.95);\n        float barH = max(by * 0.255, 3.2);\n        float dOnBar = sdRoundBox(ip, vec2(barW, barH), barW);\n        float onMask = aaMask(dOnBar, px);\n        over(outCol, COL_SAGE, exp(-max(dOnBar, 0.0) * 0.45) * trackMask * onReveal * 0.20 * (1.0 - dis * 0.7));\n        over(outCol, mix(COL_SAGE, COL_SAGE_LT, 0.55), onMask * trackMask * onReveal * 0.78);\n    }\n\n    // Engraved \"O\" detent on right side of track (revealed softly when OFF / Red)\n    float offReveal = 1.0 - smoothstep(0.12, 0.72, pos01);\n    if (offReveal > 0.01 && trackMask > 0.01) {\n        vec2 op = p - vec2(travel * 0.90, 0.0);\n        float ringR = max(by * 0.225, 2.8);\n        float ringT = max(by * 0.048, 0.85);\n        float dOffRing = abs(length(op) - ringR) - ringT;\n        float offMask = aaMask(dOffRing, px);\n        over(outCol, COL_CRIMSON, exp(-max(dOffRing, 0.0) * 0.45) * trackMask * offReveal * 0.20 * (1.0 - dis * 0.7));\n        over(outCol, mix(COL_CRIMSON, COL_CRIMSON_LT, 0.52), offMask * trackMask * offReveal * 0.78);\n    }\n\n    // =================================================================\n    // 4. SCULPTED ANODIZED THUMB PUCK + ROTATING SEMANTIC INDICATOR\n    // =================================================================\n    float puckClear = max(by * 0.085, 1.5);\n    float puckBaseR = max(tBox.y - puckClear, 4.0);\n    float puckScale = 1.0 - prs * 0.036 + hov * 0.014;\n    float puckR = puckBaseR * puckScale;\n    // Subtle kinetic horizontal stretch strictly proportional to glide velocity\n    float stretch = (u_reduced > 0.5) ? 0.0 : clamp(velAbs * 0.042, 0.0, 0.085);\n    vec2 puckHalf = vec2(puckR * (1.0 + stretch), puckR * (1.0 - stretch * 0.30));\n    vec2 puckC = vec2(thumbX, prs * max(by * 0.035, 0.8));\n    vec2 pp = p - puckC;\n\n    // Directional drop shadow cast by floating puck into the recessed well\n    float dPuckSh = sdRoundBox(pp - vec2(0.0, max(by * 0.085, 1.6) * (1.0 - prs * 0.45)), puckHalf * 1.02, puckHalf.y);\n    over(outCol, COL_SHADOW, shadowMask(dPuckSh, max(by * 0.20, 3.6)) * 0.62);\n\n    // Subtle semantic under-glow leaking softly from beneath the puck rim\n    float dPuckGlow = sdRoundBox(pp, puckHalf, puckHalf.y);\n    if (dPuckGlow > -1.0 && dPuckGlow < max(by * 0.45, 7.0)) {\n        float underGlow = exp(-max(dPuckGlow, 0.0) / max(by * 0.14, 2.2)) * (0.28 + 0.10 * hov) * (1.0 - dis * 0.7);\n        over(outCol, semCol, underGlow * trackMask);\n    }\n\n    // Extruded bottom machined lip of the puck\n    float dPuckLip = sdRoundBox(pp - vec2(0.0, max(by * 0.042, 0.9) * (1.0 - prs * 0.5)), puckHalf, puckHalf.y);\n    over(outCol, vec3(0.048, 0.053, 0.066), aaMask(dPuckLip, px));\n\n    // Main brushed anodized graphite puck face\n    float dPuck = sdRoundBox(pp, puckHalf, puckHalf.y);\n    float puckMask = aaMask(dPuck, px);\n    float pGradY = clamp((pp.y + puckHalf.y) / max(2.0 * puckHalf.y, 1.0), 0.0, 1.0);\n    vec3 puckCol = mix(COL_PUCK_HI, COL_PUCK_LO, pGradY);\n    // Subtle radial dome highlight + cursor specular reflection on the cap\n    float domeR = length((pp - vec2(0.0, -puckR * 0.22)) / max(puckR, 1.0));\n    puckCol += vec3(0.048, 0.052, 0.062) * exp(-(domeR * domeR) * 2.2);\n    vec2 pmDelta = (u_mouse - p) / max(puckR * 1.45, 10.0);\n    puckCol += COL_SPEC * exp(-dot(pmDelta, pmDelta) * 2.4) * hov * 0.09;\n    over(outCol, puckCol, puckMask);\n\n    // Crisp 1px top-left machined chamfer rim on the puck\n    if (abs(dPuck + 0.55) < 2.2) {\n        float pRim = 1.0 - smoothstep(0.0, max(1.0, px * 1.2), abs(dPuck + 0.5));\n        vec2 pN = normalize(pp / max(puckHalf, vec2(1.0)) + vec2(1e-6));\n        float pKey = clamp(dot(pN, normalize(vec2(-0.32, -0.95))), 0.0, 1.0);\n        float pBot = clamp(dot(pN, normalize(vec2( 0.00,  1.00))), 0.0, 1.0);\n        vec3 pRimCol = mix(COL_SILVER, semLt, 0.24 + 0.22 * pBot);\n        over(outCol, pRimCol, pRim * puckMask * (0.20 + 0.44 * pKey + 0.14 * pBot));\n    }\n\n    // Milled concentric dial groove inset on the puck face (visible at larger sizes)\n    if (puckR > 12.0) {\n        float grooveR = puckR * 0.68;\n        float dGroove = abs(length(pp) - grooveR) - 0.55;\n        over(outCol, COL_WELL, aaMask(dGroove, px) * puckMask * 0.34);\n        float dGrooveHi = abs(length(pp - vec2(0.0, 0.75)) - grooveR) - 0.45;\n        over(outCol, COL_SILVER, aaMask(dGrooveHi, px) * puckMask * 0.12);\n    }\n\n    // Morphing milled indicator aperture on puck center:\n    // Rotates smoothly 0 -> 90 deg (Horizontal Crimson \"-\" <-> Vertical Sage \"|\")\n    float slitAngle = smoothstep(0.04, 0.96, pos01) * (PI * 0.5);\n    vec2 sp = rot2(-slitAngle) * pp;\n    float slitLen = max(puckR * 0.34, 3.0);\n    float slitThk = max(puckR * 0.115, 1.15);\n    float dSlit = sdRoundBox(sp, vec2(slitLen, slitThk), slitThk);\n\n    // Recessed dark bezel housing the indicator lens\n    float dSlitWell = sdRoundBox(sp, vec2(slitLen + 1.0, slitThk + 1.0), slitThk + 1.0);\n    over(outCol, COL_WELL, aaMask(dSlitWell, px) * puckMask * 0.85);\n\n    // Soft semantic lens bloom on the brushed puck around the indicator\n    float slitHalo = exp(-max(dSlit, 0.0) / max(puckR * 0.26, 2.6)) * (0.34 + 0.10 * hov) * (1.0 - dis * 0.72);\n    over(outCol, semCol, slitHalo * puckMask);\n\n    // Crisp luminous crimson/sage indicator lens + specular core\n    float slitMask = aaMask(dSlit, px) * puckMask;\n    float midSilver = sin(pos01 * PI) * 0.32;\n    vec3 lensCol = mix(semCol, semLt, 0.52);\n    lensCol = mix(lensCol, COL_SPEC, midSilver);\n    over(outCol, lensCol, slitMask * 0.96);\n\n    float dCore = sdRoundBox(sp, vec2(slitLen * 0.72, slitThk * 0.45), slitThk * 0.45);\n    over(outCol, mix(semLt, COL_SPEC, 0.55), aaMask(dCore, px) * puckMask * 0.82);\n\n    // Overall disabled softening\n    float finalA = 1.0 - dis * 0.36;\n    gl_FragColor = vec4(clamp(outCol.rgb, 0.0, 1.0) * finalA, outCol.a * finalA);\n}";

function buildSwitchAsciiAtlasCanvas() {
            const c = document.createElement('canvas');
            c.width = 256;
            c.height = 32;
            const ctx = c.getContext('2d');
            if (!ctx) return c;
            ctx.clearRect(0, 0, c.width, c.height);
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
            for (let i = 0; i < SWITCH_ASCII_GLYPHS.length; i++) {
                const ch = SWITCH_ASCII_GLYPHS[i];
                if (ch && ch !== ' ') {
                    ctx.fillText(ch, i * 32 + 16, 16);
                }
            }
            return c;
        }

function renderSculptedSwitchCanvas2D(ctx, w, h, u) {
            ctx.save();
            ctx.clearRect(0, 0, w, h);
            const dpr = Math.max(u.dpr || 1, 0.5);
            ctx.scale(dpr, dpr);

            const cx = (w / dpr) * 0.5;
            const cy = (h / dpr) * 0.5;
            const bx = u.bx;
            const by = u.by;
            const pos01 = Math.max(0, Math.min(1, u.pos));
            const travel = Math.max(bx - by, 1);
            const thumbX = cx + (-travel + 2 * travel * pos01);
            const isOn = pos01 >= 0.5;
            const semCol = u.disabled ? '#78808e' : (isOn ? '#4db079' : '#c84955');
            const semLt = u.disabled ? '#c4ccd9' : (isOn ? '#bdeed1' : '#f5adb5');

            ctx.globalAlpha = u.disabled ? 0.64 : 1.0;

            const roundRectPath = (x, y, rw, rh, r) => {
                const rr = Math.min(r, rw * 0.5, rh * 0.5);
                ctx.beginPath();
                ctx.moveTo(x + rr, y);
                ctx.arcTo(x + rw, y, x + rw, y + rh, rr);
                ctx.arcTo(x + rw, y + rh, x, y + rh, rr);
                ctx.arcTo(x, y + rh, x, y, rr);
                ctx.arcTo(x, y, x + rw, y, rr);
                ctx.closePath();
            };

            // Outer capsule chassis
            const bgG = ctx.createLinearGradient(cx, cy - by, cx, cy + by);
            bgG.addColorStop(0, '#31353e');
            bgG.addColorStop(1, '#1e2127');
            roundRectPath(cx - bx, cy - by, bx * 2, by * 2, by);
            ctx.fillStyle = bgG;
            ctx.fill();
            ctx.strokeStyle = 'rgba(210,220,235,0.22)';
            ctx.lineWidth = 1;
            ctx.stroke();

            // Recessed track
            const bezel = Math.max(by * 0.185, 2.8);
            const tbx = bx - bezel;
            const tby = by - bezel;
            roundRectPath(cx - tbx, cy - tby, tbx * 2, tby * 2, tby);
            ctx.fillStyle = '#0f1116';
            ctx.fill();

            // Engraved detents
            if (pos01 > 0.35) {
                ctx.fillStyle = semLt;
                ctx.globalAlpha = (u.disabled ? 0.45 : 0.72) * Math.min(1, (pos01 - 0.35) / 0.5);
                const bw = Math.max(by * 0.1, 1.8);
                const bh = Math.max(by * 0.5, 6);
                roundRectPath(cx - travel * 0.9 - bw * 0.5, cy - bh * 0.5, bw, bh, bw * 0.5);
                ctx.fill();
            }
            if (pos01 < 0.65) {
                ctx.strokeStyle = semLt;
                ctx.lineWidth = Math.max(by * 0.095, 1.6);
                ctx.globalAlpha = (u.disabled ? 0.45 : 0.72) * Math.min(1, (0.65 - pos01) / 0.5);
                ctx.beginPath();
                ctx.arc(cx + travel * 0.9, cy, Math.max(by * 0.22, 2.8), 0, Math.PI * 2);
                ctx.stroke();
            }
            ctx.globalAlpha = u.disabled ? 0.64 : 1.0;

            // Thumb puck
            const puckR = Math.max(tby - Math.max(by * 0.085, 1.5), 4);
            const pG = ctx.createLinearGradient(thumbX, cy - puckR, thumbX, cy + puckR);
            pG.addColorStop(0, '#414650');
            pG.addColorStop(1, '#272b33');
            ctx.beginPath();
            ctx.arc(thumbX, cy, puckR, 0, Math.PI * 2);
            ctx.fillStyle = pG;
            ctx.fill();
            ctx.strokeStyle = semLt;
            ctx.globalAlpha = 0.28;
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.globalAlpha = u.disabled ? 0.64 : 1.0;

            // Rotating center semantic slit
            ctx.save();
            ctx.translate(thumbX, cy);
            ctx.rotate(pos01 * Math.PI * 0.5);
            const sl = Math.max(puckR * 0.34, 3);
            const st = Math.max(puckR * 0.115, 1.15);
            roundRectPath(-sl, -st, sl * 2, st * 2, st);
            ctx.fillStyle = semCol;
            ctx.fill();
            roundRectPath(-sl * 0.7, -st * 0.45, sl * 1.4, st * 0.9, st * 0.45);
            ctx.fillStyle = semLt;
            ctx.fill();
            ctx.restore();

            ctx.restore();
        }

class WebGLSculptedSwitch {
            constructor(container, options = {}) {
                this.host = typeof container === 'string' ? document.querySelector(container) : container;
                if (!this.host) throw new Error('WebGLSculptedSwitch: container not found');

                this.checked = options.checked !== undefined ? Boolean(options.checked) : true;
                this.disabled = Boolean(options.disabled);
                this.ariaLabel = options.ariaLabel || 'Toggle setting';
                this.maxDpr = typeof options.maxDpr === 'number' ? options.maxDpr : 2.0;
                this.onChange = typeof options.onChange === 'function' ? options.onChange : null;

                // Animated spring state
                this.time = 0;
                this.pos = this.checked ? 1.0 : 0.0;
                this.vel = 0.0;
                this.hoverTarget = 0.0;
                this.hoverVal = 0.0;
                this.pressTarget = 0.0;
                this.pressVal = 0.0;
                this.mouseX = 0.0;
                this.mouseY = 0.0;
                this.sweepT = -1.0;
                this.sweepDir = this.checked ? 1.0 : -1.0;

                // Drag interaction state
                this._pointerId = null;
                this._downClientX = 0;
                this._downPos = 0;
                this._isDragging = false;
                this._dragPos = this.pos;
                this._suppressNextClick = false;

                // Layout metrics (CSS px)
                this.dpr = 1;
                this.pad = 22;
                this.bx = 64;
                this.by = 30;

                // Reduced motion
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
                this._renderFrame();
            }

            _injectScopedStyles() {
                if (document.getElementById('wgs-switch-styles')) return;
                const style = document.createElement('style');
                style.id = 'wgs-switch-styles';
                style.textContent = [
                    '.wgs-root {',
                    '  position: relative; width: 100%; height: 100%;',
                    '  display: block; user-select: none; overflow: visible;',
                    '  -webkit-tap-highlight-color: transparent;',
                    '}',
                    '.wgs-canvas {',
                    '  position: absolute; pointer-events: none; display: block;',
                    '  background: transparent;',
                    '}',
                    '.wgs-btn {',
                    '  position: relative; z-index: 2; width: 100%; height: 100%;',
                    '  margin: 0; padding: 0; border: 0; background: transparent;',
                    '  border-radius: 999px; cursor: pointer; touch-action: none;',
                    '  outline: none; display: block;',
                    '}',
                    '.wgs-btn:disabled { cursor: not-allowed; }',
                    '.wgs-btn:focus-visible {',
                    '  box-shadow: 0 0 0 2px rgba(196, 204, 217, 0.55), 0 0 0 5px rgba(11, 12, 15, 0.85);',
                    '}'
                ].join('\n');
                document.head.appendChild(style);
            }

            _mountDOM() {
                this.host.innerHTML = '';
                this.root = document.createElement('div');
                this.root.className = 'wgs-root';

                this.canvas = document.createElement('canvas');
                this.canvas.className = 'wgs-canvas';
                this.canvas.setAttribute('aria-hidden', 'true');

                this.btn = document.createElement('button');
                this.btn.type = 'button';
                this.btn.className = 'wgs-btn';
                this.btn.setAttribute('role', 'switch');
                this.btn.setAttribute('aria-checked', String(this.checked));
                this.btn.setAttribute('aria-label', this.ariaLabel);
                this.btn.disabled = this.disabled;

                this.root.appendChild(this.canvas);
                this.root.appendChild(this.btn);
                this.host.appendChild(this.root);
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

                    const atlasCanvas = buildSwitchAsciiAtlasCanvas();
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
                        u_box:      gl.getUniformLocation(program, 'u_box'),
                        u_time:     gl.getUniformLocation(program, 'u_time'),
                        u_pos:      gl.getUniformLocation(program, 'u_pos'),
                        u_vel:      gl.getUniformLocation(program, 'u_vel'),
                        u_hover:    gl.getUniformLocation(program, 'u_hover'),
                        u_press:    gl.getUniformLocation(program, 'u_press'),
                        u_mouse:    gl.getUniformLocation(program, 'u_mouse'),
                        u_sweepT:   gl.getUniformLocation(program, 'u_sweepT'),
                        u_sweepDir: gl.getUniformLocation(program, 'u_sweepDir'),
                        u_disabled: gl.getUniformLocation(program, 'u_disabled'),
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
                fresh.className = 'wgs-canvas';
                fresh.setAttribute('aria-hidden', 'true');
                if (oldCanvas && oldCanvas.parentNode) {
                    oldCanvas.parentNode.replaceChild(fresh, oldCanvas);
                } else {
                    this.root.insertBefore(fresh, this.btn);
                }
                this.canvas = fresh;
                this.ctx2d = fresh.getContext('2d');
                this.useWebGL = false;
                this.gl = null;
                this._resize();
                this._renderFrame();
            }

            _bindEvents() {
                this._onResize = () => this._resize();
                window.addEventListener('resize', this._onResize);
                if (typeof ResizeObserver !== 'undefined') {
                    this._ro = new ResizeObserver(this._onResize);
                    this._ro.observe(this.host);
                }

                this._onPointerEnter = (e) => {
                    if (this.disabled) return;
                    if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
                        this.hoverTarget = 1.0;
                        this._wake();
                    }
                };

                this._onPointerMove = (e) => {
                    if (this.disabled) return;
                    const rect = this.root.getBoundingClientRect();
                    if (rect.width > 0 && rect.height > 0) {
                        this.mouseX = e.clientX - (rect.left + rect.width * 0.5);
                        this.mouseY = e.clientY - (rect.top + rect.height * 0.5);
                    }
                    if (this._pointerId !== null && e.pointerId === this._pointerId) {
                        const dx = e.clientX - this._downClientX;
                        if (!this._isDragging && Math.abs(dx) > 5) {
                            this._isDragging = true;
                        }
                        if (this._isDragging) {
                            const travelPx = Math.max((this.bx - this.by) * 2.0, 18.0);
                            this._dragPos = Math.max(0, Math.min(1, this._downPos + dx / travelPx));
                        }
                    }
                    this._wake();
                };

                this._onPointerLeave = () => {
                    this.hoverTarget = 0.0;
                    if (this._pointerId === null) {
                        this.pressTarget = 0.0;
                    }
                    this._wake();
                };

                this._onPointerDown = (e) => {
                    if (this.disabled || e.button !== 0) return;
                    this._pointerId = e.pointerId;
                    this._downClientX = e.clientX;
                    this._downPos = this.pos;
                    this._dragPos = this.pos;
                    this._isDragging = false;
                    this.pressTarget = 1.0;
                    try { this.btn.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
                    this._wake();
                };

                this._onPointerUp = (e) => {
                    if (this._pointerId === null || e.pointerId !== this._pointerId) return;
                    try { this.btn.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
                    const wasDragging = this._isDragging;
                    const endPos = this._dragPos;
                    this._pointerId = null;
                    this._isDragging = false;
                    this.pressTarget = 0.0;
                    this._suppressNextClick = true;
                    setTimeout(() => { this._suppressNextClick = false; }, 0);

                    if (this.disabled) {
                        this._wake();
                        return;
                    }
                    if (wasDragging) {
                        this.setChecked(endPos >= 0.5, true);
                    } else {
                        this.toggle(true);
                    }
                };

                this._onPointerCancel = (e) => {
                    if (this._pointerId === null || e.pointerId !== this._pointerId) return;
                    this._pointerId = null;
                    this._isDragging = false;
                    this.pressTarget = 0.0;
                    this._wake();
                };

                this._onClick = () => {
                    if (this._suppressNextClick || this.disabled) return;
                    this.toggle(true);
                };

                this._onKeyDown = (e) => {
                    if (this.disabled) return;
                    if (e.key === 'ArrowLeft') {
                        e.preventDefault();
                        this.setChecked(false, true);
                    } else if (e.key === 'ArrowRight') {
                        e.preventDefault();
                        this.setChecked(true, true);
                    }
                };

                this.btn.addEventListener('pointerenter', this._onPointerEnter);
                this.btn.addEventListener('pointermove', this._onPointerMove);
                this.btn.addEventListener('pointerleave', this._onPointerLeave);
                this.btn.addEventListener('pointerdown', this._onPointerDown);
                this.btn.addEventListener('pointerup', this._onPointerUp);
                this.btn.addEventListener('pointercancel', this._onPointerCancel);
                this.btn.addEventListener('click', this._onClick);
                this.btn.addEventListener('keydown', this._onKeyDown);

                if (this.mqlReduced) {
                    this._onReducedChange = (e) => { this.reducedMotion = Boolean(e.matches); };
                    if (typeof this.mqlReduced.addEventListener === 'function') {
                        this.mqlReduced.addEventListener('change', this._onReducedChange);
                    }
                }
            }

            _resize() {
                const rect = this.host.getBoundingClientRect();
                const cw = Math.max(40, rect.width || 96);
                const ch = Math.max(20, rect.height || 46);
                this.bx = cw * 0.5;
                this.by = Math.min(ch * 0.5, cw * 0.34);
                this.pad = Math.round(Math.max(16, this.by * 0.65));

                const totalW = cw + this.pad * 2;
                const totalH = ch + this.pad * 2;
                this.canvas.style.left = (-this.pad) + 'px';
                this.canvas.style.top = (-this.pad) + 'px';
                this.canvas.style.width = totalW + 'px';
                this.canvas.style.height = totalH + 'px';

                const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
                this.dpr = dpr;
                const pw = Math.max(64, Math.round(totalW * dpr));
                const ph = Math.max(32, Math.round(totalH * dpr));
                if (this.canvas.width !== pw || this.canvas.height !== ph) {
                    this.canvas.width = pw;
                    this.canvas.height = ph;
                    if (this.useWebGL && this.gl) {
                        this.gl.viewport(0, 0, pw, ph);
                    }
                }
                this._renderFrame();
            }

            setChecked(value, emit = false) {
                if (this._destroyed) return;
                const next = Boolean(value);
                const changed = next !== this.checked;
                this.checked = next;
                this.btn.setAttribute('aria-checked', String(this.checked));
                if (changed) {
                    this.sweepDir = this.checked ? 1.0 : -1.0;
                    this.sweepT = this.reducedMotion ? -1.0 : 0.0;
                    if (this.reducedMotion) {
                        this.pos = this.checked ? 1.0 : 0.0;
                        this.vel = 0.0;
                    }
                    if (emit && this.onChange) this.onChange(this.checked);
                }
                this._wake();
            }

            toggle(emit = true) {
                if (this.disabled) return;
                this.setChecked(!this.checked, emit);
            }

            setDisabled(value) {
                this.disabled = Boolean(value);
                this.btn.disabled = this.disabled;
                if (this.disabled) {
                    this.hoverTarget = 0.0;
                    this.pressTarget = 0.0;
                    this._pointerId = null;
                    this._isDragging = false;
                }
                this._wake();
            }

            _wake() {
                if (this._destroyed || this._rafId !== null) return;
                this._lastFrame = performance.now();
                this._rafId = requestAnimationFrame((now) => this._tick(now));
            }

            _tick(now) {
                this._rafId = null;
                if (this._destroyed) return;

                const dt = Math.min(0.05, Math.max(0.001, (now - this._lastFrame) / 1000));
                this._lastFrame = now;
                this.time += dt;

                // Precision machined spring for thumb position (slight tactile settle, zero bounce chaos)
                const targetPos = this._isDragging ? this._dragPos : (this.checked ? 1.0 : 0.0);
                if (this.reducedMotion && !this._isDragging) {
                    this.pos = targetPos;
                    this.vel = 0.0;
                } else {
                    const stiff = this._isDragging ? 520.0 : 300.0;
                    const damp = this._isDragging ? 38.0 : 24.5;
                    const force = (targetPos - this.pos) * stiff;
                    this.vel += (force - this.vel * damp) * dt;
                    this.pos += this.vel * dt;
                }

                // Smooth hover & tactile press damping
                this.hoverVal += (this.hoverTarget - this.hoverVal) * Math.min(1, dt * 11.0);
                this.pressVal += (this.pressTarget - this.pressVal) * Math.min(1, dt * 18.0);

                // Advance calm outer bevel sweep
                if (this.sweepT >= 0.0) {
                    this.sweepT += dt * 1.95;
                    if (this.sweepT >= 1.0) this.sweepT = -1.0;
                }

                this._renderFrame();

                // Sleep cleanly at 0% GPU once completely settled
                const settled =
                    !this._isDragging &&
                    Math.abs(targetPos - this.pos) < 0.0005 &&
                    Math.abs(this.vel) < 0.002 &&
                    Math.abs(this.hoverTarget - this.hoverVal) < 0.002 &&
                    Math.abs(this.pressTarget - this.pressVal) < 0.002 &&
                    this.sweepT < 0.0;

                if (!settled) {
                    this._rafId = requestAnimationFrame((t) => this._tick(t));
                } else {
                    this.pos = targetPos;
                    this.vel = 0.0;
                    this.hoverVal = this.hoverTarget;
                    this.pressVal = this.pressTarget;
                    this._renderFrame();
                }
            }

            _renderFrame() {
                if (this.useWebGL && this.gl) {
                    const gl = this.gl;
                    const L = this.locs;
                    gl.clear(gl.COLOR_BUFFER_BIT);
                    gl.uniform2f(L.u_vp, this.canvas.width, this.canvas.height);
                    gl.uniform1f(L.u_dpr, this.dpr);
                    gl.uniform2f(L.u_box, this.bx, this.by);
                    gl.uniform1f(L.u_time, this.time);
                    gl.uniform1f(L.u_pos, this.pos);
                    gl.uniform1f(L.u_vel, this.vel);
                    gl.uniform1f(L.u_hover, this.hoverVal);
                    gl.uniform1f(L.u_press, this.pressVal);
                    gl.uniform2f(L.u_mouse, this.mouseX, this.mouseY);
                    gl.uniform1f(L.u_sweepT, this.sweepT);
                    gl.uniform1f(L.u_sweepDir, this.sweepDir);
                    gl.uniform1f(L.u_disabled, this.disabled ? 1.0 : 0.0);
                    gl.uniform1f(L.u_reduced, this.reducedMotion ? 1.0 : 0.0);
                    gl.drawArrays(gl.TRIANGLES, 0, 6);
                } else if (this.ctx2d) {
                    renderSculptedSwitchCanvas2D(this.ctx2d, this.canvas.width, this.canvas.height, {
                        dpr: this.dpr,
                        bx: this.bx,
                        by: this.by,
                        pos: this.pos,
                        disabled: this.disabled
                    });
                }
            }

            destroy() {
                this._destroyed = true;
                if (this._rafId !== null) {
                    cancelAnimationFrame(this._rafId);
                    this._rafId = null;
                }
                window.removeEventListener('resize', this._onResize);
                if (this._ro) this._ro.disconnect();
                if (this.mqlReduced && this._onReducedChange && typeof this.mqlReduced.removeEventListener === 'function') {
                    this.mqlReduced.removeEventListener('change', this._onReducedChange);
                }
                if (this.btn) {
                    this.btn.removeEventListener('pointerenter', this._onPointerEnter);
                    this.btn.removeEventListener('pointermove', this._onPointerMove);
                    this.btn.removeEventListener('pointerleave', this._onPointerLeave);
                    this.btn.removeEventListener('pointerdown', this._onPointerDown);
                    this.btn.removeEventListener('pointerup', this._onPointerUp);
                    this.btn.removeEventListener('pointercancel', this._onPointerCancel);
                    this.btn.removeEventListener('click', this._onClick);
                    this.btn.removeEventListener('keydown', this._onKeyDown);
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
                this.host.innerHTML = '';
            }
        }

if (typeof window !== "undefined") window.WebGLSculptedSwitch = WebGLSculptedSwitch;
})();
