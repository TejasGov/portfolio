#version 300 es
// Terracotta Cinnabar Horizon · juas.dev. The supplied four presets all
// use mode 22, seed 3519, and the swirl ribbon branch of the fragment shader.
precision highp float;
precision highp int;

out vec4 fragColor;
uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_mousePosition;
uniform float u_mouseHover;
uniform vec3 u_colors[5];
uniform float u_waveFreq, u_pleatHarmonics, u_ridgeSharpness;
uniform float u_turbAmp, u_warp, u_silkSheen, u_dispersion, u_edges, u_contrast;

const float u_seed = 3519.0;
const float u_mousePush = 0.34;
const float u_mouseRadius = 0.38;
const float PI = 3.14159265359;
const float TAU = 6.28318530718;

uvec3 pcg3dHash(uvec3 v) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;
    return v;
}

vec3 toLinear(vec3 c) {
    c = max(c, 0.0);
    return c * c * (0.75 + 0.25 * c);
}

vec3 toSrgb(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    vec3 sq = sqrt(c);
    return mix(sq, sqrt(sq), 0.14);
}

float cbrtFast(float x) {
    if (x <= 0.0) return 0.0;
    float r = sqrt(x);
    float y = mix(r, sqrt(r), 0.34);
    y = (2.0 * y + x / max(y * y, 1e-6)) * 0.3333333;
    return y;
}

vec3 linearToOklab(vec3 c) {
    float l = cbrtFast(0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b);
    float m = cbrtFast(0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b);
    float s = cbrtFast(0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b);
    return vec3(
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    );
}

vec3 oklabToLinear(vec3 c) {
    float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
    float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
    float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
    l = l * l * l;
    m = m * m * m;
    s = s * s * s;
    return vec3(
        +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    );
}

// Temporal Blue Noise anti-banding dither
float blueNoise(vec2 p, float frame) {
    p += 5.588238 * mod(frame, 64.0);
    return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y));
}

// 3-directional harmonic liquidFlow wave displacement
vec2 liquidFlow(vec2 p, float t) {
    vec2 drift = vec2(p.y * 3.1 + t * 0.21, p.x * 2.7 - t * 0.17);
    vec2 q = p + 0.22 * sin(drift);
    vec2 bend = 0.22 * vec2(3.1, 2.7) * cos(drift);
    vec2 d0 = vec2(0.94, 0.342);
    vec2 d1 = vec2(-0.6, 0.8);
    vec2 d2 = vec2(0.28, 0.96);
    vec2 g = 0.38 * cos(dot(q, d0) * 10.0 - t * 0.65) * d0;
    g += 0.24 * cos(dot(q, d1) * 16.0 - t * 0.83 + 2.1) * d1;
    g += 0.12 * cos(dot(q, d2) * 23.0 - t * 1.1 + 4.3) * d2;
    return vec2(g.x + g.y * bend.y, g.y + g.x * bend.x);
}

vec3 g_stopLab[5];

vec3 paletteSmooth(float t) {
    float scaled = clamp(t, 0.0, 1.0) * 4.0;
    int idx = min(int(scaled), 3);
    float localT = clamp(scaled - float(idx), 0.0, 1.0);
    localT = localT * localT * (3.0 - 2.0 * localT);
    vec3 s0 = u_colors[idx];
    vec3 s1 = u_colors[idx + 1];
    vec3 lab0 = g_stopLab[idx];
    vec3 lab1 = g_stopLab[idx + 1];
    vec3 labMix = mix(lab0, lab1, localT);
    // Perceptual chroma preservation so complementary hue transitions stay vibrant & jewel-like
    float c0 = length(lab0.yz);
    float c1 = length(lab1.yz);
    float curC = length(labMix.yz);
    float targetC = mix(c0, c1, localT) * (1.0 + 0.22 * sin(localT * PI));
    if (curC > 0.0001) {
        labMix.yz *= mix(1.0, targetC / curC, 0.72);
    }
    vec3 mixedLin = clamp(oklabToLinear(labMix), 0.0, 1.0);
    return mix(mix(s0, s1, localT), toSrgb(mixedLin), 0.78);
}

mat2 rot2(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

float hash21(vec2 p, float seed) {
    uvec3 h = pcg3dHash(uvec3(ivec2(floor(p)) + 8192, int(abs(seed) + 17.0)));
    return float(h.x) / float(0xFFFFFFFFu);
}

float gradientoraHash2D(vec2 p) {
    uvec3 h = pcg3dHash(uvec3(uvec2(ivec2(floor(p)) + 32768), 19937u));
    return float(h.x) / float(0xFFFFFFFFu);
}

/**
 * Gradientora 3D Shader Scattered RGB Micro-Dot Channel Evaluator
 * Evaluates a rotated 2D micro-dot lattice with angular cell scatter (scatter = 1.0)
 * and perceptual dot sizing pow(channel, 1.125) so pure blacks stay 0 and highlights stay 1.
 */
float gradientoraDotChannel(vec2 fragCoord, float channelVal, float angle, float radius) {
    float c = cos(angle);
    float s = sin(angle);
    vec2 lp = mat2(c, s, -s, c) * fragCoord / radius;
    vec2 baseCell = round(lp);
    float rad = pow(clamp(channelVal, 0.0, 1.0), 1.08) * radius;
    float aa = radius * 0.86;
    float res = 0.0;
    for (int j = 0; j < 4; j++) {
        vec2 offset = vec2(float(j & 1) - 0.5, float((j >> 1) & 1) - 0.5);
        vec2 cellCenter = baseCell + offset;
        float offAngle = gradientoraHash2D(cellCenter) * TAU;
        vec2 jitter = vec2(cos(offAngle), sin(offAngle)) * 0.25;
        vec2 pt = (cellCenter + jitter) * radius;
        vec2 screenPt = mat2(c, -s, s, c) * pt;
        float d = distance(fragCoord, screenPt);
        res += clamp((rad - d) / aa, 0.0, 1.0);
    }
    return clamp(res, 0.0, 1.0);
}

/**
 * Gradientora Tactile Grain ("Adds subtle texture so gradients feel richer and less flat.")
 * Combines 3-angle scattered RGB micro-dots (15 deg R, 30 deg B, 45 deg G) with 1px triangular-PDF
 * micro-tooth, perceptual sqrt(grainAmount) blending, and dark-palette protection (luma < 0.12).
 */
vec3 applyGradientoraGrain(vec3 col, vec2 fragCoord, float grainAmt) {
    float amt = clamp(grainAmt, 0.0, 1.0);
    if (amt <= 0.001) return col;
    vec3 safeCol = clamp(col, 0.0, 1.0);
    float luma = dot(safeCol, vec3(0.2126, 0.7152, 0.0722));

    float dotRadius = 1.05;
    vec3 dotCol = vec3(
        gradientoraDotChannel(fragCoord, safeCol.r, 0.2617993878, dotRadius),
        gradientoraDotChannel(fragCoord, safeCol.g, 0.7853981634, dotRadius),
        gradientoraDotChannel(fragCoord, safeCol.b, 0.5235987756, dotRadius)
    );

    uvec3 h = pcg3dHash(uvec3(uvec2(fragCoord), uint(abs(u_seed) + 4099.0)));
    float r1 = float(h.x) / float(0xFFFFFFFFu);
    float r2 = float(h.y) / float(0xFFFFFFFFu);
    float triFine = (r1 + r2) - 1.0;

    float midtoneBell = 4.0 * luma * (1.0 - luma);
    float curve = 0.025 * amt + 0.075 * amt * sqrt(amt);
    float darkGuard = mix(0.38, 1.0, smoothstep(0.03, 0.16, luma));
    float dotBlend = curve * darkGuard * (0.42 + 0.58 * midtoneBell);

    vec3 grained = mix(safeCol, dotCol, dotBlend);
    grained += triFine * (0.026 * amt * darkGuard * (0.35 + 0.65 * midtoneBell));
    return clamp(grained, 0.0, 1.0);
}

void main() {
    vec2 uv = gl_FragCoord.xy / u_resolution;
    float aspect = u_resolution.x / u_resolution.y;
    float t = u_time * 0.78 * 1.18;
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

    // Local displacement and warm highlight fall off together.
    vec2 mPos = (u_mousePosition.xy - 0.5) * vec2(aspect, 1.0);
    vec2 mDelta = p - mPos;
    float mRad = max(u_mouseRadius, 0.12);
    float mFlare = exp(-dot(mDelta, mDelta) / (mRad * mRad * 0.45)) * u_mouseHover;
    p += mDelta * mFlare * (0.22 * u_mousePush);

    const float seedPhase = u_seed * 0.01745329;
    vec2 rp = rot2(radians(-2.0)) * (p / 0.99);
    float vortexStrength = (u_warp - 0.5) * 0.32;
    rp = rot2(vortexStrength * exp(-length(rp) * 1.1) * sin(t * 0.45 + seedPhase)) * rp;
    float extraOctaveWarp = 0.0;
    if (abs(u_pleatHarmonics - 1.0) > 0.005) {
        vec2 harmDisp = vec2(0.0);
        for (int k = 1; k <= 4; k++) {
            float fk = float(k);
            harmDisp += vec2(
                sin(fk * rp.y * 1.6 + t * 0.65 + seedPhase * fk),
                cos(fk * rp.x * 1.6 - t * 0.55 + seedPhase * 0.8 * fk)
            ) / (fk * 1.12);
        }
        extraOctaveWarp = (harmDisp.x + harmDisp.y) * 0.08 * (u_pleatHarmonics - 1.0);
    }

    for (int i = 0; i < 5; i++) g_stopLab[i] = linearToOklab(toLinear(u_colors[i]));
    vec3 c2 = u_colors[2], c3 = u_colors[3], c4 = u_colors[4];
    const float cardIdx = 4.0;
    float flowSeed = fract(0.219 + cardIdx * 0.149);
    vec2 baseP = rp * 1.36;
    vec2 flowShift = liquidFlow(baseP * 0.86 + vec2(flowSeed * 6.1, flowSeed * 9.3), t * 0.64 + flowSeed * TAU);
    vec2 w = baseP + flowShift * (0.18 + 0.14 * u_turbAmp);

    float freq = clamp(u_waveFreq * 0.86, 0.92, 2.30);
    float amp = clamp((0.72 + 0.38 * u_turbAmp), 0.48, 1.45);
    for (int i = 1; i <= 3; i++) {
        float fi = float(i);
        w += (0.24 * amp / pow(fi, 1.15)) * vec2(
            sin(fi * freq * w.y * 1.16 + t * (0.50 + 0.08 * fi) + seedPhase + fi * 1.45),
            cos(fi * freq * w.x * 1.14 - t * (0.44 + 0.07 * fi) + seedPhase * 0.88 + fi * 2.05)
        );
    }

    const float biasShift = -0.18 * 0.16;
    // Archetype 4: 3D Smooth Swirl Ribbon Vortex & Dichroic Rim
    vec2 vp = w - vec2(-0.08 * sin(seedPhase), 0.06 * cos(seedPhase));
    float r2 = dot(vp, vp);
    float swirlAngle = 1.76 * exp(-r2 * 0.74) * sin(t * 0.34 + seedPhase * 0.7) + 1.04 * exp(-r2 * 0.54);
    vec2 sv = rot2(swirlAngle) * vp;
    float spA = sin(sv.x * freq * 1.94 + sv.y * 1.64 - t * 0.46 + seedPhase);
    float spB = cos(sv.y * freq * 1.84 - sv.x * 1.44 + t * 0.38 + seedPhase * 1.4);
    float heightField = 0.60 * spA + 0.44 * spB + 0.26 * cos(sqrt(r2 + 0.08) * freq * 2.15 - t * 0.42);
    float crossField = clamp(0.48 + 0.44 * spB + 0.24 * spA, 0.04, 0.96);
    float crest = (spA - 0.18) * (2.6 * u_ridgeSharpness);
    float ribbonCrest = exp(-crest * crest);

    float rawField = clamp(0.48 + 0.48 * tanh(heightField * (1.28 + 0.18 * u_ridgeSharpness) + extraOctaveWarp * 0.55 + biasShift), 0.03, 0.97);

    // Fine Tactile Micro-Dither (Sub-pixel Bayer 4x4 + Decorrelated Blue-Noise Stipple woven smoothly into 3D gradient transitions)
    ivec2 px = ivec2(floor(gl_FragCoord.xy / 1.5)) & 3;
    int bIdx = px.y * 4 + px.x;
    const float bayer[16] = float[16](
        0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.
    );
    float bayerVal = bayer[bIdx] / 16.0;

    float bnVal = hash21(gl_FragCoord.xy + vec2(cardIdx * 13.0, cardIdx * 29.0), u_seed + 311.0);
    float ditherSignal = (mix(bnVal, bayerVal, 0.42) - 0.5) * (0.55 + 0.45 * sin(rawField * PI));
    float fieldMetric = clamp(rawField + ditherSignal * 0.065, 0.02, 0.98);

    // Compute true 3D surface normals from the smooth 3D wave heightField for rich physical silk lighting
    vec2 dH = clamp(vec2(dFdx(heightField), dFdy(heightField)) * (21.0 * max(u_ridgeSharpness, 0.45)), vec2(-1.8), vec2(1.8));
    vec3 N = normalize(vec3(-dH.x, -dH.y, 1.0));
    vec3 V = vec3(0.0, 0.0, 1.0);
    vec3 LKey = normalize(vec3(-0.52 * cos(seedPhase * 0.5), 0.64, 0.56));
    vec3 LFill = normalize(vec3(0.58, -0.52 * sin(seedPhase * 0.5 + 0.8), 0.62));
    float diffKey = clamp(dot(N, LKey) * 0.5 + 0.5, 0.0, 1.0);
    float diffFill = clamp(dot(N, LFill) * 0.5 + 0.5, 0.0, 1.0);
    float specSilk = pow(max(dot(N, normalize(LKey + V)), 0.0), 14.0 + 10.0 * u_ridgeSharpness);
    float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.4);

    vec3 primaryCol = paletteSmooth(fieldMetric);
    vec3 crossCol = paletteSmooth(clamp(crossField + ditherSignal * 0.04, 0.03, 0.96));
    vec3 wovenCol = mix(primaryCol, crossCol, 0.26);

    // Perceptual Oklch chroma enrichment & iridescent grazing sheen
    vec3 wLab = linearToOklab(toLinear(clamp(wovenCol, 0.0, 1.0)));
    float curChroma = length(wLab.yz);
    float midWindow = sin(clamp(wLab.x, 0.06, 0.94) * PI);
    if (curChroma > 0.0005) {
        float targetChroma = max(curChroma * (1.22 + 0.18 * midWindow), 0.08 * midWindow);
        wLab.yz *= mix(1.0, targetChroma / curChroma, 0.86);
    }
    wLab.yz = rot2((fresnel * 0.28 + ribbonCrest * 0.16) * (0.6 + 0.4 * u_silkSheen)) * wLab.yz;
    wLab.x = clamp(wLab.x * (0.92 + 0.14 * diffKey - 0.05 * (1.0 - diffFill)), 0.10, 0.93);
    vec3 col = toSrgb(clamp(oklabToLinear(wLab), 0.0, 1.0));

    vec3 pearlCrown = mix(c3, c4, 0.68);
    float sheenMask = clamp((pow(ribbonCrest, 1.55) * 0.38 + specSilk * 0.34 + fresnel * 0.28) * u_silkSheen, 0.0, 0.65);
    col = mix(col, pearlCrown, sheenMask);
    float ridgeGlow = (pow(ribbonCrest, 1.8) * 0.45 + specSilk * 0.32 + fresnel * 0.25) * u_silkSheen;

    if (u_dispersion > 0.01) {
        float cShift = u_dispersion * 0.12;
        vec3 dispR = paletteSmooth(clamp(fieldMetric + cShift, 0.0, 1.0));
        vec3 dispB = paletteSmooth(clamp(fieldMetric - cShift, 0.0, 1.0));
        col = mix(col, vec3(dispR.r, col.g, dispB.b), clamp(u_dispersion * 0.65, 0.0, 0.85));
    }
    float rim = (fieldMetric - 0.52) * 5.5;
    float rimEdge = exp(-rim * rim);
    // Soft highlight headroom prevents additive ridgeGlow from clipping rich specular colors into flat white
    vec3 highlightHeadroom = clamp(1.0 - col * 0.72, 0.12, 1.0);
    col += mix(c3, vec3(1.0), 0.42) * (ridgeGlow * 0.22 + rimEdge * (0.65 - 0.5) * 0.18) * highlightHeadroom;
    col += mix(c2, c4, 0.5) * mFlare * 0.22 * u_mousePush * highlightHeadroom;
    if (u_edges > 0.0) {
        // Trace the smooth wave so the narrow contours don't amplify the grain.
        float isoPhase = fract(rawField * 6.0);
        float isoWire = exp(-pow(min(isoPhase, 1.0 - isoPhase) / 0.035, 2.0));
        vec3 wireTint = mix(c4, vec3(1.0), 0.45);
        col += wireTint * isoWire * 0.28 * u_edges;
    }

    // Native Oklab Contrast, Saturation & Filmic Soft-Shoulder Exposure
    vec3 lab = linearToOklab(toLinear(clamp(col, 0.0, 1.0)));
    float centeredL = (lab.x - 0.5) * u_contrast;
    float softL = 0.5 + 0.5 * tanh(centeredL * 1.85) / tanh(0.925);
    lab.x = clamp(mix(centeredL + 0.5, softL, 0.62), 0.0, 1.0);
    lab.yz *= 1.22;
    vec3 gradedLin = max(oklabToLinear(lab) * 1.08, 0.0);
    gradedLin = gradedLin / (1.0 + max(vec3(0.0), gradedLin - 0.76) * 0.48);
    col = toSrgb(clamp(gradedLin, 0.0, 1.0));

    // The component's default chromatic split, bloom, vibrance and vignette.
    float jSplit = 0.22 * 0.14;
    vec3 jR = paletteSmooth(clamp(fieldMetric + jSplit, 0.0, 1.0));
    vec3 jB = paletteSmooth(clamp(fieldMetric - jSplit, 0.0, 1.0));
    col = mix(col, vec3(jR.r, col.g, jB.b), clamp(0.22 * 0.6, 0.0, 0.85));
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col += col * smoothstep(0.45, 0.95, luma) * 0.25 * 0.65;
    vec3 jLab = linearToOklab(toLinear(clamp(col, 0.0, 1.0)));
    jLab.yz *= 1.12;
    col = toSrgb(clamp(oklabToLinear(jLab), 0.0, 1.0));
    vec2 vuv = uv - 0.5;
    col *= exp(-dot(vuv, vuv) * 0.28 * 2.8);
    col = applyGradientoraGrain(col, gl_FragCoord.xy, 0.28 + 0.14 * 0.75);
    col += (blueNoise(gl_FragCoord.xy, floor(t * 24.0)) - 0.5) / 255.0;
    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
