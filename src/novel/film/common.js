/* Shared GLSL helpers for the Work scenes (hash, value noise, fbm, camera ray, falling snow). */
export const COMMON = /* glsl */ `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
vec3 camRay(vec2 fc, out vec3 ro){
  vec2 uv = (fc - .5 * uRes) / uRes.y;
  ro = uEye; vec3 fw = normalize(uTarget - uEye), rt = normalize(cross(fw, vec3(0, 1, 0))), up = cross(rt, fw);
  return normalize(fw + (uv.x * rt + uv.y * up) * tan(radians(uFov) * .5) * 2.);
}
// Falling snow: three depth layers of flakes, tested per ray as discs in camera-facing slabs.
float snow(vec3 ro, vec3 rd, float maxD){
  float a = 0.;
  for (int l = 0; l < 3; l++) {
    float d = 3. + float(l) * 5.;
    if (d > maxD) break;
    vec3 p = ro + rd * d;
    vec2 q = vec2(p.x + p.z * .3, p.y + uClock * (1.1 - float(l) * .2)) * (2.2 - float(l) * .5);
    vec2 c = floor(q), f = fract(q) - .5;
    vec2 o = vec2(hash(c), hash(c + 3.1)) - .5;
    float r = length(f - o * .7);
    a += (1. - smoothstep(.012, .04, r)) * step(.55, hash(c + 7.)) * (.9 - float(l) * .25);
  }
  return a;
}`

/** Slow camera sway on unrelated frequencies, so it never visibly loops. */
export const sway = t => [Math.sin(t * 0.17) * 0.04 + Math.sin(t * 0.29) * 0.02, Math.sin(t * 0.23) * 0.03 + Math.sin(t * 0.37) * 0.015]
