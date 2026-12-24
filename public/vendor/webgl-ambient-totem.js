/* AGwargon scope wrapper */
(function(){
/**
 * WebGLAmbientTotem — Standalone Fullscreen Minimal Obsidian 2D Loader
 * Pure 2D Direct-WebGL analytical SDF hollow loader ring
 * (Caliber / Iris / Eclipse) with comet-lit vernier micro-ticks,
 * breathing liquid-titanium arc, directional mini-ASCII black
 * backdrop, Canvas 2D fallback, and zero bottom text.
 *
 * Usage (Fullscreen):
 *   const loader = new WebGLAmbientTotem({
 *     shape: "caliber",   // "caliber" | "iris" | "eclipse"
 *     accent: "silver",   // "silver" | "sage"
 *     fullscreen: true
 *   });
 *
 * Usage (Embedded Container):
 *   const loader = new WebGLAmbientTotem("#myContainer", { fullscreen: false });
 *   loader.setShape("iris");
 */

const AMBIENT_ASCII_GLYPHS = [" ",".","·",":","-","+","/","|"];

const VERTEX_SHADER_SOURCE = "attribute vec2 a_position;\nvoid main() {\n    gl_Position = vec4(a_position, 0.0, 1.0);\n}";

const FRAGMENT_SHADER_SOURCE = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n\nuniform sampler2D u_atlas;    // Procedural 8-glyph mini-ASCII atlas (256x32)\nuniform vec2  u_vp;           // Physical canvas size (px)\nuniform float u_dpr;          // Device pixel ratio\nuniform float u_time;         // Continuous animation clock (seconds)\nuniform float u_headAngle;    // Leading arc head angle (radians)\nuniform float u_span;         // Breathing arc angular span (radians)\nuniform float u_mode;         // 0 = Caliber, 1 = Iris, 2 = Eclipse\nuniform float u_breath;       // 0..1 horological surge & micro-breath envelope\nuniform float u_swapScale;    // 0.72..1.0 silky spring scale during mode change\nuniform float u_accent;       // 0 = Pure Silver, 1 = Muted Sage tint\nuniform float u_size;         // Compact visual radius of centered 2D loader (CSS px)\nuniform vec2  u_mouse;        // Pointer position in centered CSS px\nuniform float u_mouseVis;     // 0..1 damped pointer presence\nuniform vec2  u_rippleOrigin; // Last click origin in centered CSS px\nuniform float u_rippleT;      // 0..1 active radial ASCII click ripple (-1 inactive)\nuniform float u_cadenceWave;  // 0..1 quiet outward ASCII breath wave on cycle crest\nuniform float u_reduced;      // 1 = prefers-reduced-motion\n\nconst float PI  = 3.14159265359;\nconst float TAU = 6.28318530718;\n\n// Sculpted Graphite — Pitch-Black Obsidian & Machined Silver Palette\nconst vec3 COL_VOID     = vec3(0.012, 0.014, 0.018); // #030405\nconst vec3 COL_OBSIDIAN = vec3(0.035, 0.039, 0.049); // #090a0d\nconst vec3 COL_WELL     = vec3(0.055, 0.061, 0.075); // #0e1013\nconst vec3 COL_GRAPHITE = vec3(0.145, 0.158, 0.184); // #25282f\nconst vec3 COL_STEEL    = vec3(0.455, 0.486, 0.542); // #747c8a\nconst vec3 COL_SILVER   = vec3(0.805, 0.832, 0.878); // #cdd4e0\nconst vec3 COL_SPEC     = vec3(0.968, 0.978, 0.996); // #f7f9fe\nconst vec3 COL_SAGE     = vec3(0.320, 0.700, 0.490); // #52b37d\nconst vec3 COL_SAGE_LT  = vec3(0.750, 0.935, 0.830); // #bfefd4\n\nfloat hash21(vec2 p) {\n    vec3 p3 = fract(vec3(p.xyx) * 0.1031);\n    p3 += dot(p3, p3.yzx + 33.33);\n    return fract((p3.x + p3.y) * p3.z);\n}\n\n// Exact 2D line segment SDF\nfloat sdSegment(vec2 p, vec2 a, vec2 b) {\n    vec2 pa = p - a;\n    vec2 ba = b - a;\n    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.00001), 0.0, 1.0);\n    return length(pa - ba * h);\n}\n\n// Analytical anti-aliased coverage mask from signed distance\nfloat aaFill(float d, float px) {\n    return 1.0 - smoothstep(-px * 0.65, px * 0.65, d);\n}\n\n// Sample single mini-ASCII glyph cleanly with edge-bleed protection\nfloat sampleGlyph(float idx, vec2 uv) {\n    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;\n    float ci = clamp(floor(idx + 0.5), 0.0, 7.0);\n    float u = (ci + clamp(uv.x, 0.04, 0.96)) / 8.0;\n    float v = clamp(uv.y, 0.04, 0.96);\n    return texture2D(u_atlas, vec2(u, v)).a;\n}\n\n// Tapered 2D circular arc SDF returning vec2(signedDist, tailToHeadU)\n// Head sits at headAngle, tail extends counter-clockwise by span.\nvec2 sdTaperArc(vec2 p, float rad, float headAngle, float span, float thickTail, float thickHead) {\n    float r = length(p);\n    float ang = (r > 0.0001) ? atan(p.y, p.x) : 0.0;\n    float midAngle = headAngle - span * 0.5;\n    float halfSpan = max(span * 0.5, 0.002);\n    float da = mod(ang - midAngle + PI, TAU) - PI;\n    float clampedA = clamp(da, -halfSpan, halfSpan);\n    float u = clamp((da + halfSpan) / (2.0 * halfSpan), 0.0, 1.0);\n    float taper = mix(thickTail, thickHead, smoothstep(0.0, 0.88, u));\n    float aClamped = midAngle + clampedA;\n    vec2 c = vec2(cos(aClamped), sin(aClamped)) * rad;\n    return vec2(length(p - c) - taper, u);\n}\n\nvoid main() {\n    vec2 vpSafe = max(u_vp, vec2(1.0));\n    float dpr = max(u_dpr, 0.5);\n    float px = 1.0 / dpr;\n\n    // Centered CSS pixel coordinates, dead center (0, 0), +Y downward\n    vec2 cssPos = vec2(gl_FragCoord.x - 0.5 * vpSafe.x, (vpSafe.y - gl_FragCoord.y) - 0.5 * vpSafe.y) / dpr;\n    vec2 halfVp = (vpSafe * 0.5) / dpr;\n    float maxHalf = max(max(halfVp.x, halfVp.y), 160.0);\n\n    vec2 rel = cssPos;\n    float distCenter = length(rel);\n    float t = u_time;\n    float R = max(u_size * max(u_swapScale, 0.4), 12.0);\n\n    vec3 accentCol = mix(COL_SILVER, COL_SAGE, clamp(u_accent, 0.0, 1.0));\n    vec3 accentLt  = mix(COL_SPEC, COL_SAGE_LT, clamp(u_accent, 0.0, 1.0));\n\n    // Sweeping directional light vector from the rotating loader head\n    vec2 headDir = vec2(cos(u_headAngle), sin(u_headAngle));\n    // Overhead key light that shifts subtly with pointer position for real brushed sheen\n    vec2 mouseNorm = clamp(u_mouse / max(halfVp, vec2(120.0)), vec2(-1.0), vec2(1.0));\n    vec2 lightDir = normalize(vec2(-0.62, -0.78) + mouseNorm * (0.45 * u_mouseVis));\n\n    // =================================================================\n    // 1. PITCH-BLACK OBSIDIAN BACKDROP + DIRECTIONAL RING HALO\n    // =================================================================\n    float vigR = length(cssPos / max(halfVp, vec2(1.0)));\n    vec3 col = mix(COL_OBSIDIAN * 0.44, COL_VOID, smoothstep(0.0, 1.15, vigR));\n\n    // Whisper-soft ambient ring emission radiating cleanly from the hollow ring\n    float ringGlowD = abs(distCenter - R * 0.90) / (R * 1.9);\n    float ringBloom = exp(-(ringGlowD * ringGlowD) * 1.65) * (0.042 + 0.015 * u_breath);\n    vec2 headPos = headDir * (R * 0.90);\n    float headGlowD = length(rel - headPos) / (R * 1.55);\n    float headBloom = exp(-(headGlowD * headGlowD) * 1.9) * (0.068 + 0.024 * u_breath);\n    col += mix(COL_STEEL, accentCol, 0.30) * ringBloom;\n    col += mix(COL_SILVER, accentCol, 0.55) * headBloom;\n\n    // =================================================================\n    // 2. POLISHED ULTRA-SUBTLE MINI-ASCII OBSIDIAN FIELD\n    // =================================================================\n    float cellSz = 14.0;\n    vec2 gridCoord = (cssPos + halfVp) / cellSz;\n    vec2 cellId = floor(gridCoord);\n    vec2 cellUv = fract(gridCoord);\n    vec2 cellCenter = (cellId + 0.5) * cellSz - halfVp;\n    float cDist = length(cellCenter);\n\n    float hBase  = hash21(cellId + vec2(19.7, 43.3));\n    float hPhase = hash21(cellId * 1.37 + vec2(6.1, 11.3));\n\n    // Calm organic diagonal drift waves across deep black\n    float driftT = (u_reduced > 0.5) ? t * 0.12 : t * 0.38;\n    float w1 = sin(cellCenter.x * 0.010 + cellCenter.y * 0.008 - driftT * 0.90);\n    float w2 = cos(cellCenter.x * 0.006 - cellCenter.y * 0.011 + driftT * 0.68 + hPhase * 1.3);\n    float fieldWave = 0.5 + 0.5 * (w1 * 0.55 + w2 * 0.45);\n\n    // Directional lighthouse sweep: loader head gently illuminates nearby mini-ASCII cells\n    float beamWake = 0.0;\n    if (cDist > R * 1.35 && cDist < R * 9.5) {\n        vec2 cDir = cellCenter / max(cDist, 0.001);\n        float align = max(dot(cDir, headDir), 0.0);\n        float a2 = align * align;\n        float cone = a2 * a2;\n        float rd = (cDist - R * 2.8) / max(R * 2.8, 36.0);\n        float radialEnv = exp(-(rd * rd));\n        beamWake = cone * radialEnv * (0.58 + 0.22 * u_breath);\n    }\n\n    // Quiet radial breath wave emitted on cycle crest\n    float breathRing = 0.0;\n    if (u_cadenceWave >= 0.0 && u_cadenceWave < 1.0 && u_reduced < 0.5) {\n        float cw = u_cadenceWave;\n        float ringRad = mix(R * 1.75, R * 7.8, 1.0 - (1.0 - cw) * (1.0 - cw));\n        float dr = (cDist - ringRad) / max(R * 1.15, 26.0);\n        breathRing = exp(-(dr * dr)) * sin(cw * PI) * 0.65;\n    }\n\n    // Calm radial click ripple across the mini-ASCII plane\n    float clickWave = 0.0;\n    if (u_rippleT >= 0.0 && u_rippleT < 1.0 && u_reduced < 0.5) {\n        float rt = u_rippleT;\n        float rEase = 1.0 - (1.0 - rt) * (1.0 - rt) * (1.0 - rt);\n        float maxR = min(maxHalf * 1.12, 480.0);\n        float rRad = mix(10.0, maxR, rEase);\n        float dr = (length(cellCenter - u_rippleOrigin) - rRad) / 34.0;\n        clickWave = exp(-(dr * dr)) * (1.0 - smoothstep(0.35, 1.0, rt)) * 0.90;\n    }\n\n    // Soft pointer wake waking nearby micro-glyphs like brushed obsidian\n    float mDist = length(cellCenter - u_mouse) / 118.0;\n    float mouseWake = exp(-(mDist * mDist) * 1.70) * u_mouseVis * 0.65;\n\n    // Clean exclusion sanctuary right around the compact 2D loader circle\n    float centerClear = smoothstep(R * 1.48, R * 2.25, cDist);\n    float edgeFade = 1.0 - smoothstep(0.58, 1.24, length(cellCenter / max(halfVp, vec2(1.0))));\n\n    float reactive = clamp(beamWake + breathRing + clickWave + mouseWake, 0.0, 1.35);\n    float threshold = mix(0.50, 0.14, clamp(reactive, 0.0, 1.0));\n    float activeCell = smoothstep(threshold, threshold + 0.24, hBase * 0.62 + fieldWave * 0.38);\n    float intensity = activeCell * centerClear * (0.12 + 0.26 * fieldWave * edgeFade + reactive * 0.68);\n\n    if (intensity > 0.025) {\n        float slowTick = floor(t * (u_reduced > 0.5 ? 0.30 : 0.95) + hPhase * 6.0);\n        float hChar = hash21(cellId + vec2(slowTick * 0.17, 13.7));\n        float gIdx = 1.0;\n        if (reactive > 0.45 && hChar > 0.48) gIdx = (hChar > 0.80) ? 5.0 : 4.0;\n        else if (reactive > 0.20 || fieldWave > 0.74) gIdx = (hChar > 0.55) ? 3.0 : 2.0;\n        else gIdx = (hChar > 0.50) ? 2.0 : 1.0;\n\n        vec2 padUv = (cellUv - 0.5) * 1.22 + 0.5;\n        float gAlpha = sampleGlyph(gIdx, padUv);\n        float visAlpha = gAlpha * clamp(intensity * 0.24, 0.0, 0.32);\n        vec3 glyphCol = mix(COL_STEEL * 0.82, accentLt, clamp(reactive * 0.48, 0.0, 0.62));\n        col = mix(col, glyphCol, visAlpha);\n    }\n\n    // =================================================================\n    // 3. COMPACT HOLLOW PRECISION-MACHINED 2D LOADER RING\n    // =================================================================\n    if (distCenter < R * 1.65 && distCenter > R * 0.42) {\n        float r = distCenter;\n        float ang = (r > 0.0001) ? atan(rel.y, rel.x) : 0.0;\n        vec2 radDir = (r > 0.0001) ? (rel / r) : vec2(0.0, -1.0);\n        float topLight = 0.5 + 0.5 * dot(radDir, lightDir);\n        float arcR = R * 0.90;\n\n        if (u_mode < 0.5) {\n            // ---------------------------------------------------------\n            // MODE 0: CALIBER — Hollow Machined Track + Tapered Arc\n            // ---------------------------------------------------------\n            // Subtle 24 outer vernier micro-ticks lit by the sweeping head wake\n            float tickN = 24.0;\n            float sec = TAU / tickN;\n            float tIdx = floor((ang + PI) / sec + 0.5);\n            float tAng = tIdx * sec - PI;\n            float ct = cos(tAng);\n            float st = sin(tAng);\n            vec2 lp = vec2(ct * rel.x + st * rel.y, -st * rel.x + ct * rel.y);\n            float isCardinal = (mod(abs(tIdx), 6.0) < 0.5) ? 1.0 : 0.0;\n            float tIn  = R * 1.13;\n            float tOut = R * (isCardinal > 0.5 ? 1.24 : 1.19);\n            float dTick = sdSegment(lp, vec2(tIn, 0.0), vec2(tOut, 0.0)) - (isCardinal > 0.5 ? 0.44 : 0.32);\n            float tickMask = aaFill(dTick, px);\n            if (tickMask > 0.001) {\n                float behind = mod(u_headAngle - tAng, TAU);\n                float ahead  = mod(tAng - u_headAngle, TAU);\n                float wake = exp(-behind * 1.85) + exp(-ahead * 9.0) * 0.55;\n                float tickVis = (isCardinal > 0.5 ? 0.24 : 0.12) + wake * 0.66;\n                vec3 tickCol = mix(COL_STEEL, accentLt, clamp(wake * 0.82, 0.0, 1.0));\n                col = mix(col, tickCol, tickMask * clamp(tickVis, 0.0, 0.88));\n            }\n\n            // Hollow recessed circular channel with crisp 1px machined rims\n            float trackThick = max(R * 0.095, 1.85);\n            float dGroove = abs(r - arcR) - trackThick;\n            col = mix(col, COL_WELL * 0.72, aaFill(dGroove, px) * 0.68);\n            float dOuterRim = abs(r - (arcR + trackThick)) - 0.42;\n            float dInnerRim = abs(r - (arcR - trackThick)) - 0.42;\n            col = mix(col, mix(COL_GRAPHITE, COL_STEEL, topLight * 0.72), aaFill(dOuterRim, px) * 0.62);\n            col = mix(col, mix(COL_GRAPHITE, COL_STEEL, (1.0 - topLight) * 0.65), aaFill(dInnerRim, px) * 0.48);\n\n            // Single clean tapered liquid-titanium arc (no floating dot)\n            vec2 arcRes = sdTaperArc(rel, arcR, u_headAngle, u_span, max(R * 0.022, 0.45), max(R * 0.088, 1.75));\n            float dArc = arcRes.x;\n\n            // Soft specular bloom hugging the sweeping arc\n            float arcAura = exp(-max(dArc, 0.0) / max(R * 0.16, 2.8)) * (0.17 + 0.09 * u_breath);\n            col += mix(COL_SILVER, accentCol, 0.45) * arcAura;\n\n            float arcMask = aaFill(dArc, px);\n            if (arcMask > 0.001) {\n                float headRamp = smoothstep(0.04, 1.0, arcRes.y);\n                float coreRidge = clamp(1.0 - abs(r - arcR) / max(R * 0.080, 1.4), 0.0, 1.0);\n                vec3 bodyCol = mix(COL_GRAPHITE * 1.45, COL_SILVER, 0.24 + 0.76 * headRamp);\n                bodyCol = mix(bodyCol, accentLt, (headRamp * headRamp) * (0.42 + 0.30 * u_accent));\n                bodyCol += COL_SPEC * (coreRidge * coreRidge) * (0.20 + 0.34 * headRamp);\n                float tipD = length(rel - headDir * arcR) / max(R * 0.13, 2.3);\n                bodyCol += accentLt * exp(-(tipD * tipD)) * 0.52;\n                col = mix(col, bodyCol, arcMask);\n            }\n\n        } else if (u_mode < 1.5) {\n            // ---------------------------------------------------------\n            // MODE 1: IRIS — Hollow 3-Segment Breathing Machined Ring\n            // ---------------------------------------------------------\n            // Subtle hollow track hairline\n            float dTrack = abs(r - arcR) - 0.46;\n            col = mix(col, mix(COL_GRAPHITE, COL_STEEL, topLight * 0.75), aaFill(dTrack, px) * 0.50);\n\n            // 3 symmetrical tapered arcs breathing smoothly along the hollow ring\n            float segSpan = 0.62 + 0.38 * u_breath;\n            float dSegMin = 1e5;\n            float bestU = 0.0;\n            for (int k = 0; k < 3; k++) {\n                float ka = u_headAngle * 0.72 + float(k) * (TAU / 3.0);\n                vec2 sRes = sdTaperArc(rel, arcR, ka, segSpan, max(R * 0.025, 0.50), max(R * 0.082, 1.65));\n                if (sRes.x < dSegMin) {\n                    dSegMin = sRes.x;\n                    bestU = sRes.y;\n                }\n            }\n\n            float irisGlow = exp(-max(dSegMin, 0.0) / max(R * 0.18, 3.0)) * (0.15 + 0.08 * u_breath);\n            col += mix(COL_SILVER, accentCol, 0.45) * irisGlow;\n\n            float segMask = aaFill(dSegMin, px);\n            if (segMask > 0.001) {\n                float ramp = smoothstep(0.05, 1.0, bestU);\n                float coreRidge = clamp(1.0 - abs(r - arcR) / max(R * 0.075, 1.3), 0.0, 1.0);\n                vec3 segCol = mix(COL_GRAPHITE * 1.5, COL_SILVER, 0.30 + 0.70 * ramp);\n                segCol = mix(segCol, accentLt, (ramp * ramp) * (0.40 + 0.28 * u_accent));\n                segCol += COL_SPEC * (coreRidge * coreRidge) * (0.18 + 0.28 * ramp);\n                col = mix(col, segCol, segMask);\n            }\n\n        } else {\n            // ---------------------------------------------------------\n            // MODE 2: ECLIPSE — Single Hollow Orbit + Luminous Crescent\n            // ---------------------------------------------------------\n            // Single clean machined orbit hairline\n            float dOrb = abs(r - arcR) - 0.48;\n            col = mix(col, mix(COL_GRAPHITE, COL_STEEL, topLight * 0.8), aaFill(dOrb, px) * 0.54);\n\n            // Hollow sculpted luminous crescent carved cleanly along the outer rim\n            float cRad = arcR + max(R * 0.02, 0.4);\n            float cShift = R * (0.105 + 0.022 * u_breath);\n            float dOuterC = r - cRad;\n            float dInnerC = length(rel + headDir * cShift) - (cRad - max(R * 0.018, 0.45));\n            float dCrescent = max(dOuterC, -dInnerC);\n\n            float cresGlow = exp(-max(dCrescent, 0.0) / max(R * 0.20, 3.2)) * (0.20 + 0.09 * u_breath);\n            col += mix(COL_SILVER, accentCol, 0.48) * cresGlow;\n\n            float cresMask = aaFill(dCrescent, px);\n            if (cresMask > 0.001) {\n                float alignH = clamp(0.5 + 0.5 * dot(radDir, headDir), 0.0, 1.0);\n                float a2 = alignH * alignH;\n                vec3 cresCol = mix(COL_STEEL, accentLt, alignH * 0.65 + a2 * 0.35);\n                cresCol += COL_SPEC * (a2 * a2 * alignH) * 0.45;\n                col = mix(col, cresCol, cresMask);\n            }\n        }\n    }\n\n    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);\n}";

function buildAmbientAsciiAtlasCanvas() {
            const c = document.createElement('canvas');
            c.width = 256;
            c.height = 32;
            const ctx = c.getContext('2d');
            if (!ctx) return c;
            ctx.clearRect(0, 0, c.width, c.height);
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = '500 18px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
            for (let i = 0; i < AMBIENT_ASCII_GLYPHS.length; i++) {
                const ch = AMBIENT_ASCII_GLYPHS[i];
                if (ch && ch !== ' ') {
                    ctx.fillText(ch, i * 32 + 16, 16);
                }
            }
            return c;
        }

function renderAmbientTotemCanvas2D(ctx, w, h, u) {
            ctx.save();
            const dpr = Math.max(u.dpr || 1, 0.5);
            const cw = w / dpr;
            const ch = h / dpr;
            ctx.scale(dpr, dpr);

            // Pitch-black obsidian base
            ctx.fillStyle = '#030405';
            ctx.fillRect(0, 0, cw, ch);

            const cx = cw * 0.5;
            const cy = ch * 0.5;
            const R = u.size || 24;
            const arcR = R * 0.90;
            const isSage = u.accent > 0.5;
            const accentHex = isSage ? '#bfefd4' : '#e6ebf5';

            // Subtle directional halo
            const hx = cx + Math.cos(u.headAngle) * arcR;
            const hy = cy + Math.sin(u.headAngle) * arcR;
            const glow = ctx.createRadialGradient(hx, hy, 1, cx, cy, R * 3.4);
            glow.addColorStop(0, isSage ? 'rgba(82,179,125,0.10)' : 'rgba(205,212,224,0.08)');
            glow.addColorStop(1, 'rgba(3,4,5,0)');
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, cw, ch);

            // Ultra-subtle mini-ASCII sparse field
            const cell = 15;
            ctx.font = '500 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const cols = Math.ceil(cw / cell);
            const rows = Math.ceil(ch / cell);
            const glyphs = ['.', '\u00b7', ':', '-', '+'];
            const headDx = Math.cos(u.headAngle);
            const headDy = Math.sin(u.headAngle);
            for (let r = 0; r < rows; r++) {
                const py = (r + 0.5) * cell;
                for (let c = 0; c < cols; c++) {
                    const px = (c + 0.5) * cell;
                    const hVal = Math.abs(Math.sin(c * 12.9898 + r * 78.233) * 43758.5453) % 1;
                    if (hVal < 0.48) continue;
                    const dx = px - cx;
                    const dy = py - cy;
                    const d = Math.hypot(dx, dy);
                    if (d < R * 1.6) continue;
                    const wave = 0.5 + 0.5 * Math.sin(px * 0.010 + py * 0.008 - u.time * 0.38);
                    const align = Math.max(0, (dx * headDx + dy * headDy) / Math.max(d, 1));
                    const beam = Math.pow(align, 4) * Math.exp(-Math.pow((d - R * 2.8) / (R * 2.8), 2)) * 0.45;
                    const alpha = Math.min(0.24, 0.04 + 0.09 * wave + beam * 0.20);
                    const gi = Math.min(glyphs.length - 1, Math.floor((wave * 0.55 + beam) * glyphs.length));
                    ctx.fillStyle = isSage
                        ? 'rgba(150,210,178,' + alpha.toFixed(3) + ')'
                        : 'rgba(176,186,204,' + alpha.toFixed(3) + ')';
                    ctx.fillText(glyphs[gi], px, py);
                }
            }

            if (u.mode < 0.5) {
                // Caliber mode: hollow track + 24 delicate vernier ticks + single sweeping arc
                const tickN = 24;
                for (let i = 0; i < tickN; i++) {
                    const a = (i / tickN) * Math.PI * 2;
                    const behind = ((u.headAngle - a) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
                    const wake = Math.exp(-behind * 1.85);
                    const isCard = i % 6 === 0;
                    const r1 = R * 1.13;
                    const r2 = R * (isCard ? 1.24 : 1.19);
                    ctx.strokeStyle = isSage ? 'rgba(191,239,212,' + (0.14 + wake * 0.62).toFixed(2) + ')' : 'rgba(205,212,224,' + (0.14 + wake * 0.62).toFixed(2) + ')';
                    ctx.lineWidth = isCard ? 1.0 : 0.75;
                    ctx.beginPath();
                    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
                    ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
                    ctx.stroke();
                }

                // Hollow recessed channel outline
                ctx.strokeStyle = 'rgba(116,124,138,0.28)';
                ctx.lineWidth = Math.max(2.6, R * 0.16);
                ctx.beginPath();
                ctx.arc(cx, cy, arcR, 0, Math.PI * 2);
                ctx.stroke();

                // Single sweeping titanium arc
                ctx.strokeStyle = accentHex;
                ctx.lineWidth = Math.max(2.1, R * 0.13);
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.arc(cx, cy, arcR, u.headAngle - u.span, u.headAngle);
                ctx.stroke();
            } else if (u.mode < 1.5) {
                // Iris mode: hollow ring with 3 symmetrical breathing arcs
                ctx.strokeStyle = 'rgba(116,124,138,0.26)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(cx, cy, arcR, 0, Math.PI * 2);
                ctx.stroke();

                ctx.strokeStyle = accentHex;
                ctx.lineWidth = Math.max(2.0, R * 0.12);
                ctx.lineCap = 'round';
                const segSpan = 0.62 + 0.38 * (u.breath || 0);
                for (let k = 0; k < 3; k++) {
                    const ka = u.headAngle * 0.72 + (k * Math.PI * 2) / 3;
                    ctx.beginPath();
                    ctx.arc(cx, cy, arcR, ka - segSpan, ka);
                    ctx.stroke();
                }
            } else {
                // Eclipse mode: single hollow orbit + luminous crescent arc
                ctx.strokeStyle = 'rgba(130,140,158,0.34)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(cx, cy, arcR, 0, Math.PI * 2);
                ctx.stroke();

                ctx.strokeStyle = accentHex;
                ctx.lineWidth = Math.max(2.1, R * 0.13);
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.arc(cx, cy, arcR, u.headAngle - 1.1, u.headAngle + 1.1);
                ctx.stroke();
            }

            ctx.restore();
        }

class WebGLAmbientTotem {
            constructor(containerOrOptions, maybeOptions) {
                let container = null;
                let options = {};
                if (typeof containerOrOptions === 'string' || (containerOrOptions && containerOrOptions.nodeType === 1)) {
                    container = containerOrOptions;
                    options = maybeOptions || {};
                } else if (containerOrOptions && typeof containerOrOptions === 'object') {
                    options = containerOrOptions;
                }

                this.fullscreen = options.fullscreen !== undefined ? Boolean(options.fullscreen) : !container;
                this.host = container
                    ? (typeof container === 'string' ? document.querySelector(container) : container)
                    : null;
                if (!this.fullscreen && !this.host) {
                    throw new Error('WebGLAmbientTotem: container not found');
                }

                this.shape = this._normalizeShape(options.shape || 'caliber');
                this.accent = options.accent === 'sage' ? 'sage' : 'silver';
                this.maxDpr = typeof options.maxDpr === 'number' ? options.maxDpr : 1.75;
                this.zIndex = typeof options.zIndex === 'number' ? options.zIndex : 60;

                // Animation & horological kinematics state
                this.time = 0;
                this.accentVal = this.accent === 'sage' ? 1.0 : 0.0;
                this.swapScale = 1.0;
                this.swapVel = 0.0;

                // Weighted horological sweep cadence
                this._cadenceClock = 0;
                this._cadencePeriod = 3.2;
                this._lastWaveCycle = -1;
                this._cadenceWave = -1;
                this._headAngle = -Math.PI * 0.5;
                this._span = 1.25;
                this._breath = 0;
                this._nudgeBoost = 0;

                // Pointer interaction & subtle specular sheen tracking
                this.mouseX = 0;
                this.mouseY = 0;
                this.mouseTargetX = 0;
                this.mouseTargetY = 0;
                this.mouseVis = 0;
                this.mouseVisTarget = 0;

                // Click radial ASCII ripple
                this.rippleOriginX = 0;
                this.rippleOriginY = 0;
                this.rippleT = -1;

                // Layout metrics
                this.dpr = 1;
                this.cssW = 640;
                this.cssH = 380;
                this.shapeSize = 24;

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
                this.start();
            }

            _normalizeShape(s) {
                if (s === 'iris' || s === 'torus') return 'iris';
                if (s === 'eclipse' || s === 'cube') return 'eclipse';
                return 'caliber';
            }

            _injectScopedStyles() {
                if (document.getElementById('wat-totem-styles')) return;
                const style = document.createElement('style');
                style.id = 'wat-totem-styles';
                style.textContent = [
                    '.wat-root {',
                    '  position: relative; width: 100%; height: 100%;',
                    '  overflow: hidden; background: #030405;',
                    '  user-select: none; -webkit-tap-highlight-color: transparent;',
                    '}',
                    '.wat-root.wat-fullscreen {',
                    '  position: fixed; inset: 0; width: 100vw; height: 100vh;',
                    '}',
                    '.wat-canvas {',
                    '  position: absolute; inset: 0; width: 100%; height: 100%;',
                    '  display: block; background: #030405;',
                    '}'
                ].join('\n');
                document.head.appendChild(style);
            }

            _mountDOM() {
                this.root = document.createElement('div');
                this.root.className = this.fullscreen ? 'wat-root wat-fullscreen' : 'wat-root';
                if (this.fullscreen) {
                    this.root.style.zIndex = String(this.zIndex);
                }

                this.canvas = document.createElement('canvas');
                this.canvas.className = 'wat-canvas';
                this.canvas.setAttribute('aria-hidden', 'true');

                this.root.appendChild(this.canvas);

                if (this.fullscreen) {
                    document.body.appendChild(this.root);
                } else {
                    this.host.innerHTML = '';
                    this.host.appendChild(this.root);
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
                        alpha: false,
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

                    const atlasCanvas = buildAmbientAsciiAtlasCanvas();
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
                    gl.clearColor(0.012, 0.014, 0.018, 1.0);

                    this.gl = gl;
                    this.program = program;
                    this.buffer = buffer;
                    this.atlasTex = atlasTex;
                    this.locs = {
                        u_atlas:        gl.getUniformLocation(program, 'u_atlas'),
                        u_vp:           gl.getUniformLocation(program, 'u_vp'),
                        u_dpr:          gl.getUniformLocation(program, 'u_dpr'),
                        u_time:         gl.getUniformLocation(program, 'u_time'),
                        u_headAngle:    gl.getUniformLocation(program, 'u_headAngle'),
                        u_span:         gl.getUniformLocation(program, 'u_span'),
                        u_mode:         gl.getUniformLocation(program, 'u_mode'),
                        u_breath:       gl.getUniformLocation(program, 'u_breath'),
                        u_swapScale:    gl.getUniformLocation(program, 'u_swapScale'),
                        u_accent:       gl.getUniformLocation(program, 'u_accent'),
                        u_size:         gl.getUniformLocation(program, 'u_size'),
                        u_mouse:        gl.getUniformLocation(program, 'u_mouse'),
                        u_mouseVis:     gl.getUniformLocation(program, 'u_mouseVis'),
                        u_rippleOrigin: gl.getUniformLocation(program, 'u_rippleOrigin'),
                        u_rippleT:      gl.getUniformLocation(program, 'u_rippleT'),
                        u_cadenceWave:  gl.getUniformLocation(program, 'u_cadenceWave'),
                        u_reduced:      gl.getUniformLocation(program, 'u_reduced')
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
                fresh.className = 'wat-canvas';
                fresh.setAttribute('aria-hidden', 'true');
                if (oldCanvas && oldCanvas.parentNode) {
                    oldCanvas.parentNode.replaceChild(fresh, oldCanvas);
                } else {
                    this.root.appendChild(fresh);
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
                if (!this.fullscreen && typeof ResizeObserver !== 'undefined' && this.host) {
                    this._ro = new ResizeObserver(this._onResize);
                    this._ro.observe(this.host);
                }

                this._onVisibility = () => {
                    if (document.hidden) {
                        this.stop();
                    } else if (!this._destroyed) {
                        this.start();
                    }
                };
                document.addEventListener('visibilitychange', this._onVisibility);

                this._onPointerMove = (e) => {
                    const rect = this.root.getBoundingClientRect();
                    if (rect.width <= 0 || rect.height <= 0) return;
                    this.mouseTargetX = e.clientX - (rect.left + rect.width * 0.5);
                    this.mouseTargetY = e.clientY - (rect.top + rect.height * 0.5);
                    this.mouseVisTarget = 1.0;
                };

                this._onPointerLeave = () => {
                    this.mouseVisTarget = 0.0;
                };

                this._onPointerDown = (e) => {
                    if (e.button !== 0) return;
                    const rect = this.root.getBoundingClientRect();
                    if (rect.width <= 0 || rect.height <= 0) return;
                    this.pulse(
                        e.clientX - (rect.left + rect.width * 0.5),
                        e.clientY - (rect.top + rect.height * 0.5)
                    );
                };

                this.root.addEventListener('pointermove', this._onPointerMove);
                this.root.addEventListener('pointerleave', this._onPointerLeave);
                this.root.addEventListener('pointerdown', this._onPointerDown);

                if (this.mqlReduced) {
                    this._onReducedChange = (e) => { this.reducedMotion = Boolean(e.matches); };
                    if (typeof this.mqlReduced.addEventListener === 'function') {
                        this.mqlReduced.addEventListener('change', this._onReducedChange);
                    }
                }
            }

            _resize() {
                const rect = this.fullscreen
                    ? { width: window.innerWidth, height: window.innerHeight }
                    : this.root.getBoundingClientRect();
                const cw = Math.max(120, rect.width || 640);
                const ch = Math.max(120, rect.height || 380);
                this.cssW = cw;
                this.cssH = ch;

                // Intentionally small and jewel-like on fullscreen (~42–50px total diameter)
                const minDim = Math.min(cw, ch);
                this.shapeSize = this.fullscreen
                    ? Math.max(18, Math.min(24, minDim * 0.030))
                    : Math.max(25, Math.min(31, minDim * 0.082));

                const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
                this.dpr = dpr;
                const pw = Math.max(120, Math.round(cw * dpr));
                const ph = Math.max(120, Math.round(ch * dpr));
                if (this.canvas.width !== pw || this.canvas.height !== ph) {
                    this.canvas.width = pw;
                    this.canvas.height = ph;
                    if (this.useWebGL && this.gl) {
                        this.gl.viewport(0, 0, pw, ph);
                    }
                }
            }

            _modeIndex() {
                if (this.shape === 'iris') return 1.0;
                if (this.shape === 'eclipse') return 2.0;
                return 0.0;
            }

            setShape(shape) {
                const valid = this._normalizeShape(shape);
                if (valid === this.shape) return;
                this.shape = valid;
                this.swapScale = 0.78;
                this.swapVel = 2.4;
                this._cadenceWave = this.reducedMotion ? -1 : 0.0;
            }

            setAccent(accent) {
                this.accent = accent === 'sage' ? 'sage' : 'silver';
            }

            pulse(relX = 0, relY = 0) {
                if (this.reducedMotion) return;
                this.rippleOriginX = relX;
                this.rippleOriginY = relY;
                this.rippleT = 0.0;
                this._nudgeBoost = Math.min(1.0, this._nudgeBoost + 0.55);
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

            // Compute weighted horological 2D loader kinematics
            _updateKinematics(dt) {
                const speed = this.reducedMotion ? 0.25 : 1.0;
                // Gentle click-boost decay
                this._nudgeBoost *= Math.exp(-dt * 2.8);

                this._cadenceClock += dt * speed * (1.0 + this._nudgeBoost * 0.75);
                const cycle = this._cadenceClock / this._cadencePeriod;
                const cycleIdx = Math.floor(cycle);
                const frac = cycle - cycleIdx;

                // Quintic smooth S-curve surge for weighted horological sweep
                const u = Math.max(0, Math.min(1, frac));
                const ease = u * u * u * (u * (u * 6 - 15) + 10);
                // Smooth bell peaking mid-sweep
                const surgeBell = Math.sin(u * Math.PI);
                this._breath = this.reducedMotion ? 0.18 : surgeBell;

                // Emit a quiet radial ASCII breath wave once per revolution crest
                if (!this.reducedMotion && u > 0.48 && this._lastWaveCycle !== cycleIdx) {
                    this._lastWaveCycle = cycleIdx;
                    this._cadenceWave = 0.0;
                }

                // Continuous orbital flow + weighted surge per revolution
                const TAU = Math.PI * 2;
                this._headAngle = -Math.PI * 0.5 + (cycleIdx + 0.42 * frac + 0.58 * ease) * TAU;
                // Breathing arc span: stretches gracefully during surge, tightens at glide
                this._span = 0.85 + 1.15 * surgeBell;
            }

            _tick(now) {
                this._rafId = null;
                if (this._destroyed) return;

                const dt = Math.min(0.05, Math.max(0.001, (now - this._lastFrame) / 1000));
                this._lastFrame = now;
                this.time += dt;

                // Smooth accent & pointer damping
                const targetAccent = this.accent === 'sage' ? 1.0 : 0.0;
                this.accentVal += (targetAccent - this.accentVal) * Math.min(1, dt * 6.5);

                this.mouseVis += (this.mouseVisTarget - this.mouseVis) * Math.min(1, dt * 5.0);
                this.mouseX += (this.mouseTargetX - this.mouseX) * Math.min(1, dt * 7.5);
                this.mouseY += (this.mouseTargetY - this.mouseY) * Math.min(1, dt * 7.5);

                // Silky spring settle for mode swap scale
                const sForce = (1.0 - this.swapScale) * 210.0;
                this.swapVel += (sForce - this.swapVel * 19.0) * dt;
                this.swapScale += this.swapVel * dt;

                // Advance quiet radial waves
                if (this.rippleT >= 0) {
                    this.rippleT += dt * 0.92;
                    if (this.rippleT >= 1.0) this.rippleT = -1;
                }
                if (this._cadenceWave >= 0) {
                    this._cadenceWave += dt * 0.58;
                    if (this._cadenceWave >= 1.0) this._cadenceWave = -1;
                }

                this._updateKinematics(dt);

                const breathScale = this.swapScale * (1.0 + this._breath * 0.022);

                if (this.useWebGL && this.gl) {
                    const gl = this.gl;
                    const L = this.locs;
                    gl.uniform2f(L.u_vp, this.canvas.width, this.canvas.height);
                    gl.uniform1f(L.u_dpr, this.dpr);
                    gl.uniform1f(L.u_time, this.time);
                    gl.uniform1f(L.u_headAngle, this._headAngle);
                    gl.uniform1f(L.u_span, this._span);
                    gl.uniform1f(L.u_mode, this._modeIndex());
                    gl.uniform1f(L.u_breath, this._breath);
                    gl.uniform1f(L.u_swapScale, breathScale);
                    gl.uniform1f(L.u_accent, this.accentVal);
                    gl.uniform1f(L.u_size, this.shapeSize);
                    gl.uniform2f(L.u_mouse, this.mouseX, this.mouseY);
                    gl.uniform1f(L.u_mouseVis, this.mouseVis);
                    gl.uniform2f(L.u_rippleOrigin, this.rippleOriginX, this.rippleOriginY);
                    gl.uniform1f(L.u_rippleT, this.rippleT);
                    gl.uniform1f(L.u_cadenceWave, this._cadenceWave);
                    gl.uniform1f(L.u_reduced, this.reducedMotion ? 1.0 : 0.0);
                    gl.drawArrays(gl.TRIANGLES, 0, 6);
                } else if (this.ctx2d) {
                    renderAmbientTotemCanvas2D(this.ctx2d, this.canvas.width, this.canvas.height, {
                        dpr: this.dpr,
                        time: this.time,
                        headAngle: this._headAngle,
                        span: this._span,
                        breath: this._breath,
                        mode: this._modeIndex(),
                        accent: this.accentVal,
                        size: this.shapeSize * breathScale
                    });
                }

                this._rafId = requestAnimationFrame((t) => this._tick(t));
            }

            destroy() {
                this._destroyed = true;
                this.stop();
                window.removeEventListener('resize', this._onResize);
                document.removeEventListener('visibilitychange', this._onVisibility);
                if (this._ro) this._ro.disconnect();
                if (this.mqlReduced && this._onReducedChange && typeof this.mqlReduced.removeEventListener === 'function') {
                    this.mqlReduced.removeEventListener('change', this._onReducedChange);
                }
                if (this.root) {
                    this.root.removeEventListener('pointermove', this._onPointerMove);
                    this.root.removeEventListener('pointerleave', this._onPointerLeave);
                    this.root.removeEventListener('pointerdown', this._onPointerDown);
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
                if (this.root && this.root.parentNode) {
                    this.root.parentNode.removeChild(this.root);
                }
            }
        }

if (typeof window !== "undefined") window.WebGLAmbientTotem = WebGLAmbientTotem;
})();
