import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { loadTraveller, alohaLinear } from './films/kit'

/*
 * Chapter Five, world 4: Godzilla vs. Kong over Hong Kong at night, a fan's homage (not a copy of any shot).
 * A harbour city of glass towers under a deep blue night: white neon outlines, generic signs (no brands, no
 * real lettering), streets of moving light, smoke and fires round his feet, green lasers crossing the sky.
 * Godzilla stands in a cleared, burning block on the left; Kong holds a tower top on the right with his axe;
 * he stands, small and real, on a helipad between them. Godzilla and the axe are ray-marched SDFs (an impostor
 * box each, written into the depth buffer so they sit among the towers and behind him): built from round
 * cones, capsules and ellipsoids, posed by joint positions passed as uniforms. Kong is a rigged mesh
 * (public/cinema/kong/kong.glb) posed by hand with IK, his fingers bent round the haft and his jaw hinged in
 * the vertex shader, furred with shells.
 * Beats in p (all derived from p and t, so it scrubs both ways):
 *   0    .10  out of the FLASH's whiteout into the white-blue glow of the charging breath: the camera is
 *             in his throat and pulls back out of his mouth, between the teeth
 *   .10  .245 it rises over him: looking down at him roaring up into the camera, mouth blazing, his plates
 *             lighting tail to head, the city far below (smoke, fire, streets of light, green lasers)
 *   .245 .31  the helipad: behind him, small in the frame, Godzilla across the city lowering his head on Kong
 *   .31  .38  low on Kong at the tower top: he roars, raises the axe and brings it across to guard
 *   .38  .52  wide: the breath fires (.38) straight across the skyline and strikes the axe (.395), sparks
 *   .52  .60  the helipad: him lit cyan by the beam, hair and shirt blown, an arm up against the glare
 *   .60  .76  low angle: Kong lifted off the tower into the night sky, the axe against the beam, the
 *             towers below in white neon outlines, the truss tower beyond; the breath ends (.745 .. .765)
 *   .76  .86  Kong falls onto a lower tower top (lands .80) with the axe glowing, charged
 *   .86  1    he rises and roars, the glowing axe raised at Godzilla; him small on the helipad; the BATS
 *             close over .91 .. 1
 *
 * CONTRACT (world.js, timeline.js and movies.js rely on it; do not change the export or its signature)
 *   export function createKong(renderer, { loader, normalize, mobile }) -> { scene, camera, update, built }
 *   As vault.js's: update(state, t, aspect) -> { here, dream, grade }, state.p 0..1 (320 svh of scroll; the
 *   FLASH cover opens over p 0..~0.09, the BATS close over ~0.91..1), state.still (no shake or drift; the beats
 *   still follow p), state.portrait (a phone's frame: each shot has its own phone framing), state.cover.
 *   Units: metres, y up, the street at y = 0; he is 1.72 m tall, Godzilla about 100 m, Kong 65 m.
 *   Colour: no sRGB encode after tone mapping. Built in ~4 ms steps (`built`).
 *   GPU memory: everything is reachable from `scene`, no render targets.
 */
const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b)
const lerp = THREE.MathUtils.lerp
const clamp = THREE.MathUtils.clamp
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const UP = V(0, 1, 0)

// ------------------------------------------------------------ the set (world space)
const GZ = V(-150, 0, -100) // Godzilla: between his feet
const KT = { x: 150, z: -175, h: 95, w: 46 } // Kong's tower
const KT2 = { x: 255, z: -150, h: 62, w: 44 } // the lower tower he lands on
const PAD = { x: 40, z: 160, h: 100, w: 38 } // his helipad tower
const BOC = { x: 250, z: -330, w: 54 } // the truss tower, behind Kong
const AV = V(PAD.x - 3, PAD.h + 0.35, PAD.z - 14.5) // where he stands, near the deck's edge
const KONG_H = 65 // Kong's height (m): the mesh is scaled to it
const AXS = 1.35, HAFT_R = 1.4, HAFT_L = 42 // the axe: its blade's scale, the haft's radius and length (m)
const PITCH = 64, STREET = 14 // the street grid: blocks between streets on multiples of PITCH
const HARBOUR = [-600, -340] // z: the water between the two shores
const MOON = V(-0.45, 0.62, -0.64).normalize()

// ------------------------------------------------------------ GLSL shared by every surface
const LIGHT_U = /* glsl */ `
uniform float uTime, uBeamOn, uCharge, uAxeGlow, uPx;
uniform vec3 uBeamA, uBeamB, uMouth, uAxe, uMoon;
uniform vec4 uFire[6];
`
const NOISE = /* glsl */ `
#define ZERO min(int(uTime), 0)
float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float h31(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float vn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float fbm2(vec2 p) { float s = 0., a = .5; for (int i = ZERO; i < 4; i++) { s += a * vn2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; } return s; }
`
const LIGHT_FN = /* glsl */ `
const vec3 BEAM = vec3(.42, .82, 1.6);
// the breath as a line light: irradiance from its nearest point, wrapped a little round the form
vec3 beamLight(vec3 p, vec3 n) {
  vec3 ab = uBeamB - uBeamA; float h = clamp(dot(p - uBeamA, ab) / max(dot(ab, ab), 1.), 0., 1.);
  vec3 d = uBeamA + ab * h - p; float r2 = dot(d, d);
  return BEAM * uBeamOn * max(dot(n, d) * inversesqrt(r2 + 1.) * .75 + .25, 0.) * 5200. / (r2 + 900.);
}
vec3 pointGlow(vec3 p, vec3 n, vec3 at, vec3 c, float k) { vec3 d = at - p; float r2 = dot(d, d); return c * max(dot(n, d) * inversesqrt(r2 + 1.) * .8 + .2, 0.) * k / (r2 + 100.); }
vec3 fireLight(vec3 p, vec3 n) {
  vec3 s = vec3(0.);
  if (length(p.xz - uFire[0].xz) > 280.) return s; // the fires are all round his feet
  for (int i = ZERO; i < 6; i++) {
    vec4 f = uFire[i]; vec3 d = f.xyz - p; float r2 = dot(d, d);
    float fl = .75 + .25 * sin(uTime * 9. + f.x) * sin(uTime * 13.7 + f.z);
    s += vec3(1., .42, .12) * f.w * fl * max(dot(n, d) * inversesqrt(r2 + 1.) * .8 + .2, 0.) * 1400. / (r2 + 300.);
  }
  return s;
}
vec3 skyLight(vec3 n) { return mix(vec3(.15, .05, .12), vec3(.03, .05, .1), n.y * .5 + .5); } // the city's magenta glow from below, night blue above
vec3 moonLight(vec3 n) { return vec3(.26, .34, .55) * max(dot(n, uMoon), 0.); }
// height fog: thick and lit magenta-violet low over the streets, a clear deep blue higher up
vec3 fogged(vec3 col, vec3 ro, vec3 rd, float t) {
  float b = .0042, k = t * rd.y * b;
  float g = abs(k) < 1e-3 ? 1. - .5 * k : (1. - exp(-k)) / k;
  float f = 1. - exp(-.0021 * exp(-ro.y * b) * t * g);
  vec3 hz = mix(vec3(.12, .065, .17), vec3(.025, .045, .11), clamp(ro.y / 500. + rd.y * 1.2, 0., 1.));
  return mix(col, hz, f);
}
`
const HEAD = LIGHT_U + NOISE + LIGHT_FN

// ------------------------------------------------------------ the creatures: one ray march, two maps
const SDF = /* glsl */ `
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float sdCap(vec3 p, vec3 a, vec3 b, float r) { vec3 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)) - r; }
float sdEll(vec3 p, vec3 r) { float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.) / max(k1, 1e-5); }
// a round cone between two points (iq)
float sdRC(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 ba = b - a; float l2 = dot(ba, ba), rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1. / l2;
  vec3 pa = p - a; float y = dot(pa, ba), z = y - l2;
  vec3 xv = pa * l2 - ba * y; float x2 = dot(xv, xv), y2 = y * y * l2, z2 = z * z * l2;
  float k = sign(rr) * rr * rr * x2;
  if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
  if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
  return (sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}
float sdTri(vec2 p, vec2 p0, vec2 p1, vec2 p2) {
  vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2, v0 = p - p0, v1 = p - p1, v2 = p - p2;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0., 1.);
  vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0., 1.);
  vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0., 1.);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)), vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))), vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
`
const MARCH = steps => /* glsl */ `
void main() {
  vec3 ro = cameraPosition, rd = normalize(vW - ro);
  vec3 ta = (uLo - ro) / rd, tb = (uHi - ro) / rd, tn = min(ta, tb), tf = max(ta, tb);
  float t0 = max(max(tn.x, tn.y), max(tn.z, 0.)), t1 = min(tf.x, min(tf.y, tf.z));
  if (t0 >= t1) discard;
  float t = t0, d = 1e9; bool hit = false;
  for (int i = ZERO; i < ${steps}; i++) {
    if (i >= uSteps) break;
    d = map(ro + rd * t);
    if (d < max(.003, t * uPx * .5)) { hit = true; break; }
    t += d * (d > 2. ? .95 : .8);
    if (t > t1) break;
  }
  if (!hit && (t > t1 || d > .4)) discard; // a ray that ran out of steps grazing a surface is taken as on it
  vec3 p = ro + rd * t;
  float id = gId, aux = gAux; vec3 up = gUp;
  // the normal (four tetrahedron taps) and two occlusion taps in one loop, so map() is inlined twice in all
  float e = max(.006, t * uPx), o1 = 0., ao = 1.;
  vec3 n = vec3(0.);
  for (int i = ZERO; i < 6; i++) {
    if (i >= uTaps) break;
    vec3 k = 2. * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.;
    if (i == 4) n = normalize(n);
    float dd = map(i < 4 ? p + k * e : p + n * (i == 4 ? 1.2 : 4.5));
    if (i < 4) n += k * dd;
    else if (i == 4) o1 = dd;
    else ao = clamp(.3 + .7 * (o1 / 1.2 + dd / 4.5) * .5, 0., 1.);
  }
  n = normalize(n);
  vec3 col = shade(p, n, rd, t, id, aux, up, ao);
  vec4 clip = projectionMatrix * viewMatrix * vec4(p, 1.);
  gl_FragDepth = clip.z / clip.w * .5 + .5;
  gl_FragColor = vec4(col, 1.);
}`

// Godzilla. The dorsal line runs head to tail tip (uSp: point, radius; uSu: the back's "up" there, arc length
// from the head); uJ: 0 belly, 1/2 hips, 3/4 knees, 5/6 ankles, 7/8 toes, 9/10 shoulders, 11/12 elbows, 13/14
// hands. The head's frame uHd (columns: side, up, forward) sits on the jaw's hinge uHg.
const GODZILLA = /* glsl */ `
uniform vec4 uSp[12], uSu[12], uTail;
uniform vec3 uJ[15];
uniform mat3 uHd; uniform vec3 uHg;
uniform float uJaw, uWave, uPlate, uArcT;
float gId, gAux; vec3 gUp;
float plateH(float s) { return 3.6 + 12.5 * smoothstep(3., 28., s) * (1. - .78 * smoothstep(46., uArcT, s)); }
// a plate: a maple leaf swept back toward the tail, a lobe forward and one behind, notched edges; thick at its root
float leaf(vec2 pl, float cs, float hk, float k) {
  float d2 = sdTri(pl, vec2(-.5 * hk, -3.), vec2(.48 * hk, -3.), vec2(.24 * hk, hk));
  d2 = min(d2, sdTri(pl, vec2(-.42 * hk, -2.), vec2(.04 * hk, .3 * hk), vec2(-.62 * hk, .62 * hk)));
  d2 = min(d2, sdTri(pl, vec2(.1 * hk, -2.), vec2(.55 * hk, .05 * hk), vec2(.62 * hk, .5 * hk)));
  d2 += .045 * hk * abs(sin(pl.y / hk * 10. + pl.x / hk * 5. + k * 1.7));
  float th = .1 * hk * (1. - clamp(pl.y / hk, 0., 1.)) + .2;
  return max(d2, abs(cs) - th);
}
// the rows of plates along one segment of the back: the big middle row and two smaller side rows half a step out of
// time, leaning out; each cell and its nearer neighbour, so a broad leaf is never cut at its cell's edge
float plates(vec3 p, int i) {
  vec4 A = uSp[i], B = uSp[i + 1], S = uSu[i];
  vec3 ab = B.xyz - A.xyz; float L = length(ab); vec3 dz = ab / L, sd = cross(dz, S.xyz);
  vec3 q = p - A.xyz;
  float al = dot(q, dz), hy = dot(q, S.xyz), c = dot(q, sd);
  float r = mix(A.w, B.w, clamp(al / L, 0., 1.));
  // a bound: the plates stand on the back, within a slab over the dorsal line (cheap, and it skips the throat side)
  float slab = max(r * .3 - 4. - hy, abs(c) - r * .55 - 3.);
  if (slab > .5) return slab;
  float s = S.w + al, H = plateH(s), best = 1e9;
  for (int j = ZERO; j < 4; j++) {
    float fr = float(j >> 1), Hr = H * (1. - .42 * fr), sp = max(Hr * .78, 2.4);
    float s2 = s + fr * sp * .5, k = floor(s2 / sp + .5);
    float x = s2 - k * sp;
    if ((j & 1) == 1) { float o = x > 0. ? 1. : -1.; k += o; x -= o * sp; }
    float cs = fr < .5 ? c : abs(c) - r * .38;
    float yy = hy - r * (fr < .5 ? .84 : .66);
    if (fr > .5) { float ys = yy * .8 + cs * .6; cs = cs * .8 - yy * .6; yy = ys; } // the side rows fan out, ~37 degrees
    vec2 pl = vec2(x, yy);
    float hk = Hr * (.82 + .36 * h21(vec2(k, fr + 3.)));
    best = min(best, leaf(pl, cs, hk, k));
  }
  return max(best, max(-s - 1., s - uArcT)); // none past the head or the tail's tip
}
float rimW(float z) { return mix(3.7, 1.5, clamp((z - 3.) / 11.5, 0., 1.)); }
float teeth(vec3 q, float sg) { // sg -1: the upper row, pointing down; +1: the lower, pointing up
  float sp = 1.12, z0 = 3.9 + max(sg, 0.) * .5;
  float k = clamp(floor((q.z - z0) / sp + .5), 0., 9.);
  float sd = q.x > 0. ? 1. : 2.;
  float h1 = h21(vec2(k, sg * 3. + sd)), h2 = h21(vec2(k + 7.1, sg + sd * 5.)), h3 = h21(vec2(k * 1.7 + sd, sg - 2.));
  float zc = z0 + k * sp + (h2 - .5) * .35;
  float hl = (1. + 2. * h1 * h1) * (1.1 - k * .05) * (h2 < .1 ? .35 : 1.);
  vec3 b = vec3(rimW(zc) - .55 - .2 * h3, -.3, zc);
  // flattened across the jaw, like a blade, a little hooked back
  vec3 tq = vec3(b.x + (abs(q.x) - b.x) * 1.5, q.y, q.z);
  vec3 tip = b + vec3(-.2 + .3 * h3, hl * sg, .3 + .45 * h1);
  return sdRC(tq, b - vec3(0., .55 * sg, 0.), tip, .52 + .22 * h2, .03) * .72;
}
float map(vec3 p) {
  gId = 0.;
  float d = 1e9, dn = 1e9; int bi = 0;
  for (int i = ZERO; i < 5; i++) { // the neck and the body
    float di = sdRC(p, uSp[i].xyz, uSp[i + 1].xyz, uSp[i].w, uSp[i + 1].w);
    if (di < dn) { dn = di; bi = i; }
    d = smin(d, di, 5.);
  }
  if (length(p - uTail.xyz) - uTail.w < d) for (int i = ZERO + 5; i < 11; i++) { // the tail, only near its bounding sphere
    float di = sdRC(p, uSp[i].xyz, uSp[i + 1].xyz, uSp[i].w, uSp[i + 1].w);
    if (di < dn) { dn = di; bi = i; }
    d = smin(d, di, 5.);
  }
  d = smin(d, length(p - uJ[0]) - 15.5, 9.);
  for (int k = ZERO; k < 2; k++) {
    vec3 hp = uJ[1 + k], kn = uJ[3 + k], an = uJ[5 + k], to = uJ[7 + k];
    if (sdCap(p, hp, an, 16.) < d) {
      float dl = sdRC(p, hp, kn, 12.5, 8.5);
      dl = smin(dl, sdRC(p, kn, an, 8.5, 5.2), 3.);
      dl = smin(dl, sdRC(p, an, to, 5.4, 2.6), 3.);
      d = smin(d, dl, 6.);
    }
    vec3 sh = uJ[9 + k], el = uJ[11 + k], ha = uJ[13 + k];
    d = smin(d, length(p - sh) - 8., 6.); // the shoulder's mass
    if (sdCap(p, sh, ha, 14.) < d) {
      float da = sdRC(p, sh, el, 6.8, 5.);
      da = smin(da, sdRC(p, el, ha, 5., 3.6), 1.5);
      vec3 hf = normalize(ha - el), hs = normalize(cross(hf, vec3(0., 1., 0.))), hd = cross(hs, hf);
      float dc = 1e9;
      for (int f = ZERO; f < 4; f++) { // fingers fanned, each with a hooked claw
        float a = (float(f) - 1.5) * .5;
        vec3 fd = normalize(hf * cos(a) + hs * sin(a) * 1.2 - hd * .25);
        vec3 tip = ha + fd * 6.;
        da = smin(da, sdRC(p, ha, tip, 1.7, .85), .8);
        dc = min(dc, sdRC(p, tip - fd * .4, tip + fd * 2.2 - hd * 1.5, .8, .05));
      }
      d = smin(d, da, 4.);
      if (dc < d) gId = 5.;
      d = min(d, dc);
    }
  }
  // the hide's big crags and folds
  if (d < 3.) d += (vn3(p * .3) - .5) * 1.3;
  // the head: cranium, heavy cheeks, brows, a long snout down to a ridged palate; the lower jaw on its hinge with
  // a tongue on its floor; the throat hollowed into the neck; irregular teeth along both rims
  vec3 q = (p - uHg) * uHd;
  if (length(q - vec3(0., 1., 7.5)) - 14. < d + 3.) {
    vec3 qm = vec3(abs(q.x), q.yz);
    float up = sdEll(q - vec3(0., 2.4, 3.2), vec3(5.1, 4.4, 6.6));
    up = smin(up, sdEll(qm - vec3(3.7, .5, 3.), vec3(2.6, 3.1, 4.3)), 2.);            // the cheeks
    up = smin(up, sdRC(q, vec3(0., 1.6, 6.), vec3(0., .85, 15.4), 3.7, 1.9), 2.3);     // the snout
    up = smin(up, sdCap(qm, vec3(2.2, 4.7, 3.4), vec3(4.25, 3.75, 8.1), 1.15), 1.);    // the brows
    up = smax(up, -(length(qm - vec3(.95, 1.8, 15.2)) - .28), .15);                   // the nostrils
    float rug = step(abs(q.x), rimW(q.z) - .7) * (.2 * pow(abs(sin(q.z * 1.9 + abs(q.x) * .45)), 3.) - .12 * exp(-q.x * q.x * 3.));
    up = smax(up, -(q.y + .3 + rug), .45);                                             // the palate, ridged
    float ca = cos(uJaw), sa = sin(uJaw);
    vec3 j = vec3(q.x, ca * q.y + sa * q.z, -sa * q.y + ca * q.z);
    float lo = sdRC(j, vec3(0., -2.1, 2.5), vec3(0., -1.3, 14.8), 3.7, 1.55);
    lo = smin(lo, sdEll(vec3(abs(j.x), j.yz) - vec3(2., -2.8, 3.), vec3(3.4, 3.3, 5.6)), 2.);
    lo = smax(lo, j.y + .3, .5);
    float tg = sdRC(j * vec3(1., 1.9, 1.), vec3(0., -1.2, 2.5), vec3(0., -1.1, 11.), 1.9, .9) / 1.9; // the tongue
    d = smin(d, min(up, lo), 3.);
    d = smax(d, -sdCap(q, vec3(0., -.9, 3.), vec3(0., -3.5, -18.), 2.7), 1.2);
    if (tg < d) gId = 3.;
    d = smin(d, tg, .4);
    if (min(abs(q.y + .3), abs(j.y + .3)) < 3.5 && q.z > 2.) { // the teeth, only near the rims
      float te = min(teeth(q, -1.), teeth(j, 1.));
      if (te < d) gId = 2.;
      d = min(d, te);
    }
    float ey = length(qm - vec3(4.1, 3., 7.9)) - .7;
    if (ey < d) gId = 4.;
    d = min(d, ey);
  }
  if (dn < 19.) {
    float dp = plates(p, bi);
    if (dp < d) gId = 1.;
    d = smin(d, dp, .6);
  }
  vec3 ab = uSp[bi + 1].xyz - uSp[bi].xyz;
  gAux = uSu[bi].w + dot(p - uSp[bi].xyz, ab) / length(ab);
  gUp = uSu[bi].xyz;
  return d;
}
float gCrack;
// bark: ridged plates of hide, pebbles on them, deep cracks between (gCrack, 0..1)
float peb(vec3 p) {
  vec3 w = p + 2.2 * vec3(vn3(p * .12), vn3(p * .12 + 7.1), vn3(p * .12 + 13.3));
  float r = 1. - abs(vn3(w * .55) * 2. - 1.);
  gCrack = 1. - smoothstep(0., .06, abs(vn3(w * .3 + 4.) - .5));
  return r * r * .5 + vn3(w * 2.4) * .4 - gCrack * .55;
}
vec3 shade(vec3 p, vec3 n, vec3 rd, float t, float id, float s, vec3 up, float ao) {
  vec3 q = (p - uHg) * uHd;
  float ca = cos(uJaw), sa = sin(uJaw);
  vec3 j = vec3(q.x, ca * q.y + sa * q.z, -sa * q.y + ca * q.z);
  float fd = clamp(2. - t * uPx * 5., 0., 1.), pb = .5;
  float crack = 0.;
  float inMouth = step(q.y, .2) * step(-.5, j.y) * step(abs(q.x), rimW(q.z) - .2) * step(q.z, 14.6);
  if ((id < 1.5 || id > 4.5) && fd > 0. && (inMouth < .5 || id > .5)) { // the bark-like hide (and grain on the plates), as a bump
    float e = .16; pb = peb(p); crack = gCrack;
    vec3 g = vec3(peb(p + vec3(e, 0., 0.)), peb(p + vec3(0., e, 0.)), peb(p + vec3(0., 0., e))) - pb;
    n = normalize(n - g / e * (id > .5 && id < 1.5 ? .2 : .5) * fd);
  }
  float u = 1. - clamp(s / uArcT, 0., 1.);
  float on = smoothstep(u - .02, u + .06, uWave) * uPlate;
  float fl = .72 + .28 * sin(uTime * 15. - u * 46.) * sin(uTime * 4.1 + u * 11.);
  vec3 alb = vec3(.055, .056, .062) * (.5 + 1.1 * pb) * (1. - .8 * crack * fd), em = vec3(0.);
  float spec = .4 * (1. - crack), gl = 28.;
  // inside the mouth: between the jaws and down the throat, glowing white-blue as the breath charges
  float inside = step(q.y, .2) * step(-.5, j.y) * step(abs(q.x), rimW(q.z) - .2) * step(q.z, 14.6);
  inside = max(inside, step(length(vec2(q.x, q.y + 1.5)), 3.6) * step(q.z, 4.));
  float deep = smoothstep(7., -10., q.z);
  if (id > .5 && id < 1.5) { // a plate: bone grey, lit from within along its edges and its cracks
    alb = vec3(.075, .08, .09) * (.6 + .8 * pb);
    float edge = pow(1. - abs(dot(n, rd)), 2.);
    float crack = smoothstep(.5, .85, vn3(p * .8 + 3.));
    em = vec3(.22, .75, 1.7) * on * fl * (1.4 + 3.5 * edge + 2.5 * crack);
    em += vec3(1.1, 1.2, 1.3) * on * fl * (crack * 1.6 + edge * .8);
  } else if (id > 1.5 && id < 2.5) {
    alb = vec3(.42, .39, .33); spec = .7; gl = 50.;
    em = BEAM * uCharge * (.04 + 1.4 * deep) * pow(1. - abs(dot(n, rd)), 2.) * 2.;
  } else if (id > 4.5) { // a claw
    alb = vec3(.035, .032, .03) * (.7 + pb); spec = 1.; gl = 60.;
  } else if (id > 3.5) {
    alb = vec3(.02); spec = 3.; gl = 300.; em = vec3(.9, .5, .12) * .25;
  } else if (id > 2.5) {
    alb = vec3(.06, .028, .032); spec = .8; gl = 60.;
    em = BEAM * uCharge * (.03 + .4 * deep);
  } else if (inside > .5) {
    alb = vec3(.05, .035, .04);
    float ridge = .7 + .3 * sin(q.z * 2.6 + abs(q.x) * .8);
    em = vec3(.3, .75, 1.6) * uCharge * (.1 + 7. * deep * deep) * ridge + vec3(1.) * uCharge * 6. * smoothstep(-2., -12., q.z);
  }
  vec3 L = skyLight(n) * ao * 2.2 + moonLight(n) * 1.3 + beamLight(p, n) + fireLight(p, n) * ao
         + pointGlow(p, n, uMouth, BEAM, uCharge * 700.) + pointGlow(p, n, uAxe, BEAM, uAxeGlow * 900.);
  L += vec3(.25, .7, 1.5) * on * fl * 1.6 * smoothstep(-.1, .9, dot(n, up)) * ao; // the plates' glow on his back
  vec3 h = normalize(uMoon - rd);
  vec3 sp = vec3(.26, .34, .55) * pow(max(dot(n, h), 0.), gl) * spec;
  vec3 ab = uBeamB - uBeamA; vec3 bp = uBeamA + ab * clamp(dot(p - uBeamA, ab) / max(dot(ab, ab), 1.), 0., 1.) - p;
  float br = dot(bp, bp);
  sp += BEAM * uBeamOn * pow(max(dot(n, normalize(normalize(bp) - rd)), 0.), gl) * spec * 9000. / (br + 900.);
  float wet = (inside > .5 || (id > 1.5 && id < 3.5)) ? 1. : 0.;
  vec3 md = uMouth - p; float mr = dot(md, md);
  sp += BEAM * uCharge * wet * pow(max(dot(n, normalize(normalize(md) - rd)), 0.), 90.) * 70. / (mr + 40.);
  float fr = pow(1. - max(dot(n, -rd), 0.), 4.);
  vec3 rim = fr * mix(vec3(.55, .13, .45), vec3(.12, .38, .7), n.y * .5 + .5) * .5;
  float nearHead = 1. - smoothstep(14., 22., length(q - vec3(0., 1., 7.)));
  rim += BEAM * uCharge * pow(1. - max(dot(n, -rd), 0.), 4.) * nearHead * (1. - inside) * .7; // the glow wraps the snout and jaws
  vec3 col = alb * L + sp + rim * (.4 + pb) * ao + em;
  return fogged(col, cameraPosition, rd, t);
}
`

// The axe, ray-marched like the creatures: a capsule haft from its butt uAxA to its head uAxB, a fan blade toward uAxU,
// rough bone and steel, its veins glowing cyan once it has drunk the breath. Sizes are written at 1 / AXS.
const AXE = /* glsl */ `
#define AXS ${AXS.toFixed(3)}
uniform vec3 uAxA, uAxB, uAxU;
float gId, gAux; vec3 gUp;
float axe(vec3 p) {
  vec3 ad = normalize(uAxB - uAxA), sd = cross(ad, uAxU), q = p - uAxB;
  vec3 l = vec3(dot(q, ad), dot(q, uAxU), dot(q, sd)) / AXS; // along the haft, out to the edge, across
  float r = length(vec2(l.x + 1.2, l.y));
  float fan = max(max(r - 10.5, abs(l.x + 1.2) - 1.7 - l.y * .64), .8 - l.y);
  fan = max(fan, -(length(vec2(l.x + 1.2, l.y - 13.5)) - 5.2)); // the edge swept into two horns
  fan += (vn3(l * .9) - .5) * .5 * smoothstep(9., 10.5, r);   // a chipped, uneven edge
  float th = .14 + .6 * clamp(1. - l.y / 10., 0., 1.);
  float bl = max(fan, abs(l.z) - th);
  bl = min(bl, sdRC(l, vec3(0., -.4, 0.), vec3(.6, -4.8, 0.), 1.1, .12)); // a spike out the back
  bl = min(bl, sdRC(l, vec3(0.), vec3(3.4, .2, 0.), .95, .2));          // and one off the top
  bl = min(bl, sdRC(l, vec3(-1.5, 0., 0.), vec3(1.5, 0., 0.), 1.25, 1.25)); // the collar where it meets the haft
  return bl * AXS;
}
float map(vec3 p) {
  gId = 6.; gAux = 0.; gUp = vec3(0., 1., 0.);
  vec3 ad = normalize(uAxB - uAxA);
  float hf = sdCap(p, uAxA, uAxB, ${HAFT_R.toFixed(2)} - .12 * sin(dot(p - uAxA, ad) * 1.3)); // wrapped in ridges of hide
  float ax = axe(p);
  if (ax < hf) gId = 7.;
  return min(hf, ax);
}
vec3 shade(vec3 p, vec3 n, vec3 rd, float t, float id, float aux, vec3 up, float ao) {
  vec3 alb = vec3(.06, .05, .045), em = vec3(0.);
  float spec = .5, gl = 30.;
  float nz = vn3(p / AXS * 1.4);
  if (id > 6.5) {
    // the blade: a dorsal plate turned weapon, bone pitted with steel; once it has drunk the breath its veins glow
    alb = mix(vec3(.16, .15, .14), vec3(.1, .11, .13), nz) * (.7 + .5 * vn3(p / AXS * 4.));
    spec = 1.2; gl = 70.;
    float vein = 1. - smoothstep(0., .07, abs(vn3(p / AXS * .35) - .5));
    em = BEAM * uAxeGlow * (vein * 4. + .5) + vec3(1.) * uAxeGlow * vein * 1.5;
    em += vec3(1.2, 1.3, 1.5) * uBeamOn * 6. * exp(-dot(p - uAxe, p - uAxe) / (30. * AXS * AXS));
  } else alb *= .7 + .6 * nz;
  vec3 L = skyLight(n) * ao * 1.6 + moonLight(n) * 1.3 + beamLight(p, n) + fireLight(p, n) + pointGlow(p, n, uAxe, BEAM, uAxeGlow * (1. - uBeamOn) * 400.);
  vec3 h = normalize(uMoon - rd);
  vec3 sp = vec3(.26, .34, .55) * pow(max(dot(n, h), 0.), gl) * spec;
  float fr = pow(1. - max(dot(n, -rd), 0.), 3.);
  vec3 col = alb * L + sp + fr * BEAM * (uAxeGlow * (1. - uBeamOn) + uBeamOn) * .5 + em;
  return fogged(col, cameraPosition, rd, t);
}
`
const BOX_V = 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }'

// ------------------------------------------------------------ the city's shaders
// Towers on instanced unit boxes (base at y = 0): aPos the base's centre, aSize, aStyle (x: kind of facade, y: neon
// kind 0 none, 1 white outline, 2 outline and bands, 3 LED stripes, 5 a ruin; z: neon colour; w: seed).
const TOWER_V = /* glsl */ `
attribute vec3 aPos, aSize; attribute vec4 aStyle;
varying vec3 vW, vL, vN, vSz; varying vec4 vS;
void main() {
  vec3 l = position * aSize;
  vL = l + vec3(aSize.x * .5, 0., aSize.z * .5);
  vW = aPos + l; vN = normal; vS = aStyle; vSz = aSize;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.);
}`
const TOWER_F = /* glsl */ `
${HEAD}
varying vec3 vW, vL, vN, vSz; varying vec4 vS;
vec3 neonCol(float h) { return h < .72 ? vec3(1.05, 1.08, 1.15) : h < .88 ? vec3(.3, 1.05, 1.5) : vec3(1.5, .28, .95); }
void main() {
  vec3 ro = cameraPosition, dv = vW - ro; float t = length(dv); vec3 rd = dv / t, n = vN;
  float px = t * uPx;
  float st = vS.x, kind = vS.y, seed = vS.w, H = vSz.y, y = vL.y;
  bool side = abs(n.y) < .5;
  float u = abs(n.x) > .5 ? vL.z : vL.x, fw = abs(n.x) > .5 ? vSz.z : vSz.x;
  vec3 alb = vec3(.035, .037, .045), em = vec3(0.);
  float glass = 0.;
  if (kind > 4.5) { // a ruin: broken, dark, scorched
    alb = vec3(.03, .028, .026) * (.5 + vn2(vL.xy * .3 + seed * 9.));
  } else if (side) {
    // floors and windows: dense flats (small windows, warm and mixed), offices (ribbons, cool, whole floors lit), glass
    // towers; lit a room (a bay of windows) at a time, curtains in some; far off, the pattern fades to its mean
    float fh = st < .4 ? 2.9 : 3.7, ww = st < .4 ? 1.25 : st < .72 ? 1.5 : 1.35;
    vec2 g = vec2(u / ww, y / fh), id = floor(g), f = fract(g);
    float win = st < .4 ? step(.18, f.x) * step(f.x, .82) * step(.22, f.y) * step(f.y, .82) : step(.05, f.x) * step(f.x, .95) * step(.16, f.y) * step(f.y, .9);
    float aa = clamp(1.4 - 1.6 * max(fwidth(g.x), fwidth(g.y)), 0., 1.);
    win = mix(st < .4 ? .38 : .72, win, aa);
    vec2 room = vec2(floor(id.x / (st < .4 ? 2. : 4.)), id.y);
    float hs = h21(room + seed * 91.7);
    float lit = step(st < .4 ? .6 : st < .72 ? .7 : .62, hs);
    lit = max(lit, step(.9, h21(vec2(id.y, seed * 13.1))) * step(.4, st));
    float tint = h21(room.yx + seed);
    vec3 lc = st < .4 ? (tint < .45 ? vec3(1., .72, .45) : tint < .8 ? vec3(1., .88, .72) : vec3(.78, .9, 1.)) : (tint < .75 ? vec3(.82, .9, 1.) : vec3(1., .9, .76));
    float lum = (.1 + .4 * h21(room * 1.37 + seed)) * (.65 + .35 * f.y);
    lum *= 1. - .65 * step(.6, h21(room + 4.2)) * step(.5, f.y);
    float on = mix(st < .4 ? .2 : .2, lit * lum, max(aa, .3));
    em = lc * on * win * (st < .4 ? 1. : 1.25);
    glass = win * (st < .4 ? .35 : 1.);
    alb = mix(st < .4 ? vec3(.07, .065, .062) : vec3(.04, .045, .055), vec3(.008, .012, .02), win);
    // shopfronts at the street: lit glass and a glow under the awnings
    if (y < 6.) em += vec3(1., .72, .5) * step(.2, h21(vec2(floor(u / 6.), seed))) * smoothstep(.5, 1.5, y) * (1. - smoothstep(4.2, 4.6, y)) * 1.4;
  } else {
    alb = vec3(.03, .032, .036) * (.6 + .8 * vn2(vL.xz * .2 + seed));
  }
  // neon: white (or cyan, magenta) tubes up the corners and round the crown; bands; LED stripes
  if (kind > .5 && kind < 4.5) {
    float w = .32, a = px * 1.5 + .01;
    float ex = side ? min(u, fw - u) : min(min(vL.x, vSz.x - vL.x), min(vL.z, vSz.z - vL.z));
    float ln = 1. - smoothstep(w, w + a, ex);
    if (side) ln = max(ln, 1. - smoothstep(w, w + a, abs(H - .7 - y)));
    if (kind > 1.5 && kind < 2.5 && side) ln = max(ln, 1. - smoothstep(w, w + a, abs(mod(y, 22.) - 11.)));
    if (kind > 2.5 && side) ln = max(ln * .7, step(.55, fract(u / 3.2)) * (.5 + .5 * sin(y * .045 - uTime * 1.7 + seed * 10.)) * .35);
    em += neonCol(vS.z) * ln * 3.2 * clamp(2.5 * w / (px + 1e-3), 0., 1.);
  }
  // red aviation lights on the tall ones' corners
  if (H > 110. && !side) em += vec3(3., .2, .1) * step(.5, fract(uTime * .5 + seed)) * (1. - smoothstep(.8, 1.2 + px, length(vec2(min(vL.x, vSz.x - vL.x), min(vL.z, vSz.z - vL.z)))));
  vec3 L = skyLight(n) + moonLight(n) + beamLight(vW, n) + fireLight(vW, n) + pointGlow(vW, n, uMouth, BEAM, uCharge * 2500.) + pointGlow(vW, n, uAxe, BEAM, uAxeGlow * 1500.);
  vec3 col = alb * L * 2.2 + alb * vec3(1., .6, .42) * 1.4 * exp(-y / 22.) + em; // and the street's glow up the lower floors
  // glass reflects the night and the city's glow (and the breath)
  vec3 r = reflect(rd, n);
  float fres = .04 + .96 * pow(1. - abs(dot(rd, n)), 5.);
  vec3 sky = mix(vec3(.12, .06, .16), vec3(.02, .035, .09), smoothstep(-.1, .4, r.y));
  vec3 ab = uBeamB - uBeamA; vec3 bp = uBeamA + ab * clamp(dot(vW - uBeamA, ab) / max(dot(ab, ab), 1.), 0., 1.) - vW;
  sky += BEAM * uBeamOn * pow(max(dot(r, normalize(bp)), 0.), 30.) * 4.;
  col += sky * fres * glass * .9;
  gl_FragColor = vec4(fogged(col, ro, rd, t), 1.);
}`
// The street: the grid's roads with moving car lights and lamps, the blocks between, the harbour's water.
const GROUND_F = /* glsl */ `
${HEAD}
uniform float uHarbour0, uHarbour1;
varying vec3 vW;
void main() {
  vec3 ro = cameraPosition, dv = vW - ro; float t = length(dv); vec3 rd = dv / t;
  vec2 w = vW.xz; float px = t * uPx;
  vec3 col;
  float water = smoothstep(uHarbour0 - 6., uHarbour0 + 6., w.y) * (1. - smoothstep(uHarbour1 - 6., uHarbour1 + 6., w.y));
  vec3 n = vec3(0., 1., 0.);
  if (water < .99) {
    vec2 g = w / ${PITCH.toFixed(1)}, id = floor(g + .5), c = (g - id) * ${PITCH.toFixed(1)}; // c: metres from the nearest junction
    float hw = ${(STREET / 2).toFixed(1)};
    float inX = 1. - smoothstep(hw - .5, hw + .5, abs(c.y)), inZ = 1. - smoothstep(hw - .5, hw + .5, abs(c.x)); // a road along x, along z
    col = vec3(.012, .012, .016) * (.6 + .8 * vn2(w * .15));
    vec3 e = vec3(0.);
    // blocks: courtyards and low roofs, scattered lights
    vec2 cell = floor(w / 3.);
    e += mix(vec3(1., .7, .4), vec3(.7, .85, 1.), h21(cell + 3.)) * step(.985, h21(cell)) * .5 * (1. - max(inX, inZ));
    // traffic: two lanes each way, head- and tail-lights streaming in pairs; a glow of lamps along every road
    for (int k = ZERO; k < 2; k++) {
      float along = k == 0 ? w.x : w.y, across = k == 0 ? c.y : c.x, road = k == 0 ? inX : inZ;
      float lane = sign(across), off = abs(across);
      float sid = k == 0 ? id.y : id.x;
      float speed = 10. + 6. * h21(vec2(sid, float(k)));
      float s = along * .17 - lane * uTime * speed * .17 + h21(vec2(sid, lane)) * 9.;
      float has = step(.42, h21(vec2(floor(s), sid + lane * 7.)));
      float fx = (fract(s) - .5) * 5.9; // metres along from the car's middle
      float ln = min(abs(off - 2.), abs(off - 4.9));
      float dot2 = exp(-(fx * fx + (ln - .8) * (ln - .8)) / (.09 + px * px)) + exp(-(fx * fx + (ln + .8) * (ln + .8)) / (.09 + px * px));
      vec3 lc = lane > 0. ? vec3(1.5, 1.35, 1.1) : vec3(1.8, .14, .08);
      e += lc * dot2 * has * road * 2.6 * min(1., .5 / (px + .05));
      float lamp = exp(-(pow(fract(along / 22.) * 22. - 11., 2.) + pow(off - (hw - .8), 2.)) / 9.);
      e += vec3(1., .66, .36) * (lamp * .6 + .07) * road;
    }
    col += e;
  }
  if (water > .01) {
    // dark water, rippled; the far shore's lights and the breath in long reflected streaks
    vec2 r = vec2(vn2(w * vec2(.02, .25) + vec2(0., uTime * .2)), vn2(w * vec2(.05, .6) - vec2(uTime * .1, 0.)));
    vec3 wc = vec3(.004, .008, .018);
    float streak = smoothstep(.55, .95, vn2(vec2(w.x * .08, r.x * 3.)));
    vec3 tint = mix(vec3(1.4, .35, 1.), vec3(.35, 1., 1.4), vn2(vec2(w.x * .01, 2.)));
    wc += tint * streak * .35 * (.4 + .6 * r.y) * smoothstep(uHarbour1 + 40., uHarbour0 + 20., w.y);
    vec3 m = reflect(rd, n);
    wc += vec3(.4, .5, .7) * pow(max(dot(m, uMoon), 0.), 200.) * 4. * r.y;
    wc += vec3(.12, .07, .2) * pow(1. - abs(rd.y), 5.) * .6;
    col = mix(col, wc, water);
    n = normalize(vec3(r.x - .5, 6., r.y - .5));
  }
  col += vec3(.015, .015, .02) * (skyLight(n) + moonLight(n) + beamLight(vW, n) + fireLight(vW, n)) * 6.;
  col += pointGlow(vW, n, uMouth, BEAM, uCharge * 2500.) * .1;
  gl_FragColor = vec4(fogged(col, ro, rd, t), 1.);
}`

const SKY_F = /* glsl */ `
${HEAD}
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir); float y = d.y;
  vec3 c = mix(vec3(.11, .065, .17), vec3(.03, .05, .13), smoothstep(-.03, .22, y));
  c = mix(c, vec3(.007, .013, .045), smoothstep(.22, .9, y));
  // a broken overcast, lit from beneath by the city
  if (y > -.02) {
    vec2 q = d.xz / (y + .1) * 1.3 + vec2(uTime * .006, 0.);
    float cl = smoothstep(.42, .82, fbm2(q * .7));
    vec3 cc = mix(vec3(.2, .09, .22), vec3(.05, .07, .14), smoothstep(0., .45, y));
    c = mix(c, cc, cl * (.85 - .5 * smoothstep(.3, 1., y)));
    // stars in the clear patches, high up
    vec2 sq = d.xz / (y + .3) * 300.;
    c += vec3(.8, .85, 1.) * step(.9996, h21(floor(sq))) * (1. - cl) * smoothstep(.35, .7, y) * .35; // a few, through the city's glow
  }
  float m = max(dot(d, uMoon), 0.);
  c += vec3(.55, .65, .85) * (smoothstep(.99988, .99992, m) * 6. + pow(m, 300.) * .25 + pow(m, 12.) * .05);
  // the breath's glow on the overcast
  vec3 bd = normalize(mix(uBeamA, uBeamB, .5) - cameraPosition);
  c += BEAM * uBeamOn * pow(max(dot(d, bd), 0.), 6.) * .12 * step(-.05, y);
  gl_FragColor = vec4(c, 1.);
}`

// Signs: generic neon on dark boards, characters made of random strokes on a three by three lattice (no
// real writing). aPos the centre, aAxis (x, z: the board's horizontal direction; w, h), aSt (colour, seed, -, -).
const SIGN_V = /* glsl */ `
attribute vec3 aPos; attribute vec4 aAxis, aSt;
varying vec2 vUv; varying vec4 vSt; varying vec3 vW; varying vec2 vSz;
void main() {
  vec3 r = vec3(aAxis.x, 0., aAxis.y);
  vW = aPos + r * position.x * aAxis.z + vec3(0., position.y * aAxis.w, 0.);
  vUv = position.xy + .5; vSt = aSt; vSz = aAxis.zw;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.);
}`
const SIGN_F = /* glsl */ `
${HEAD}
varying vec2 vUv; varying vec4 vSt; varying vec3 vW; varying vec2 vSz;
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)); }
void main() {
  vec3 ro = cameraPosition; float t = length(vW - ro); vec3 rd = (vW - ro) / t;
  float px = t * uPx;
  vec2 m = vUv * vSz; // metres across and up the board
  bool tall = vSz.y > vSz.x;
  float cs = tall ? vSz.x : vSz.y; // a character's cell
  vec2 g = m / cs, id = floor(g), f = fract(g) * 1.3 - .15;
  float seed = vSt.y;
  float dd = 9.;
  // a character: some of the twelve strokes of a three by three lattice
  for (int i = ZERO; i < 12; i++) {
    float on = step(.52, h21(id * 7.31 + float(i) * 1.73 + seed * 31.));
    vec2 a = i < 6 ? vec2(float(i / 3) * .5 + .0, float(i - i / 3 * 3) * .5) : vec2(float((i - 6) / 2) * .5, float(i - 6 - (i - 6) / 2 * 2) * .5);
    vec2 b = i < 6 ? a + vec2(.5, 0.) : a + vec2(0., .5);
    a = a * .7 + .15; b = b * .7 + .15;
    if (on > .5) dd = min(dd, seg(f, a, b));
  }
  float border = min(min(m.x, vSz.x - m.x), min(m.y, vSz.y - m.y));
  float tube = .07 * cs / 1.;
  float aa = px / cs * 1.3 + .01;
  float lines = 1. - smoothstep(tube / cs, tube / cs + aa, dd);
  float edge = 1. - smoothstep(.12, .12 + px * 1.2, abs(border - .25));
  vec3 c = vSt.x < .3 ? vec3(1.6, .25, .9) : vSt.x < .55 ? vec3(.3, 1.2, 1.6) : vSt.x < .75 ? vec3(1.7, .25, .15) : vSt.x < .9 ? vec3(1.6, 1., .3) : vec3(1.3, 1.3, 1.35);
  float flick = 1. - step(.985, h21(vec2(floor(uTime * 9.), seed * 17.))) * step(.6, seed);
  float energy = clamp(2.2 * tube / (px + 1e-3), .25, 1.);
  vec3 col = vec3(.015, .012, .02) + c * (lines * 3. + edge * 2.2) * flick * energy + c * .06;
  gl_FragColor = vec4(fogged(col, ro, rd, t), 1.);
}`

// A green laser: a thin core and a wide haze glow, swept slowly from a tower top. aO the origin; aP: yaw, pitch,
// sweep, speed.
const LASER_V = /* glsl */ `
uniform float uTime;
uniform float uExtra, uBase;
attribute vec3 aO; attribute vec4 aP;
varying vec3 vW; varying float vAl; varying vec3 vO, vD; varying float vK;
void main() {
  float yaw = aP.x + aP.z * sin(uTime * aP.w + aP.x * 3.), pit = aP.y + .06 * sin(uTime * aP.w * .7 + aP.y * 5.);
  vec3 d = vec3(cos(pit) * sin(yaw), sin(pit), cos(pit) * cos(yaw));
  vec3 sx = normalize(cross(d, vec3(0., 1., 0.) + vec3(.001))), sy = cross(sx, d);
  vec3 w = aO + d * position.y * 2600. + (sx * position.x + sy * position.z) * 6.;
  vW = w; vAl = position.y; vO = aO; vD = d; vK = float(gl_InstanceID) >= uBase ? uExtra : 1.;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
}`
const LASER_F = /* glsl */ `
varying vec3 vW; varying float vAl; varying vec3 vO, vD; varying float vK;
void main() {
  if (vK < .01) discard;
  // the view ray's nearest distance to the laser's axis
  vec3 ro = cameraPosition, rd = normalize(vW - ro), w0 = ro - vO;
  float b = dot(rd, vD), dn = 1. - b * b;
  float sc = dn > 1e-5 ? (b * dot(vD, w0) - dot(rd, w0)) / dn : 0., tc = dn > 1e-5 ? (dot(vD, w0) - b * dot(rd, w0)) / dn : 0.;
  float r = length(w0 + rd * sc - vD * tc);
  float tt = max(sc, 1.);
  float px = tt * .0011;
  float core = exp(-r * r / (.25 + px * px * 4.)) * min(1., .5 / (px + .2));
  float glow = .05 / (1. + r * r * .25);
  float fade = exp(-tc / 1500.) * smoothstep(0., 30., tc);
  gl_FragColor = vec4(vec3(.25, 1.5, .4) * (core * 1.2 + glow * .7) * fade * vK, 1.);
}`

// Camera-facing billboards, instanced: fire (additive) and smoke (blended). aPos, aSz (w, h, seed, rise speed).
const BILL_V = /* glsl */ `
uniform float uTime;
attribute vec3 aPos; attribute vec4 aSz;
varying vec2 vUv; varying vec4 vSz; varying vec3 vW; varying float vAge;
void main() {
  vec3 rt = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(0., 1., 0.);
  float age = fract(aSz.z * 7.13 + uTime * aSz.w);
  vAge = aSz.w > 0. ? age : 0.;
  float grow = aSz.w > 0. ? .55 + age * .9 : 1.;
  vec3 c = aPos + vec3(sin(aSz.z * 40.) * 6. * age, aSz.w > 0. ? age * aSz.y * 1.6 : 0., cos(aSz.z * 31.) * 6. * age);
  vW = c + rt * position.x * aSz.x * grow + up * position.y * aSz.y * grow;
  vUv = position.xy + .5; vSz = aSz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.);
}`
const FIRE_F = /* glsl */ `
${HEAD}
varying vec2 vUv; varying vec4 vSz; varying vec3 vW; varying float vAge;
void main() {
  vec2 p = vUv; float s = vSz.z * 13.;
  float n = fbm2(vec2(p.x * 3. + s, p.y * 2.5 - uTime * 2.2));
  float shape = smoothstep(.5, .1, abs(p.x - .5) * (1.4 + p.y * 1.3) + p.y * .55 - n * .5);
  vec3 c = mix(vec3(1.6, .35, .06), vec3(2.6, 1.6, .5), smoothstep(.3, .9, shape * (1. - p.y)));
  gl_FragColor = vec4(c * shape * 1.4, 1.);
}`
const SMOKE_F = /* glsl */ `
${HEAD}
varying vec2 vUv; varying vec4 vSz; varying vec3 vW; varying float vAge;
void main() {
  vec2 p = vUv - .5; float s = vSz.z * 17.;
  float n = fbm2(p * 2.6 + vec2(s, -uTime * .05 + s));
  float a = smoothstep(.5, .1, length(p) + (n - .5) * .55) * (.55 + .45 * n);
  a *= smoothstep(0., .15, vAge) * (1. - smoothstep(.55, 1., vAge)) * .78;
  vec3 nrm = normalize(vec3(p.x, p.y + .3, .5));
  vec3 L = skyLight(nrm) * .7 + moonLight(nrm) * .6 + beamLight(vW, nrm) * .5 + fireLight(vW, vec3(0., -1., 0.)) * 1.6 + pointGlow(vW, nrm, uMouth, BEAM, uCharge * 1500.);
  vec3 c = vec3(.09, .085, .095) * (.5 + .8 * n) * L;
  vec3 ro = cameraPosition; float t = length(vW - ro);
  c = fogged(c, ro, (vW - ro) / t, t);
  gl_FragColor = vec4(c * a, a);
}`

// Particles (instanced points): the breath's streaming sparks, and the sparks off the axe.
const STREAM_V = /* glsl */ `
uniform float uTime, uOn, uScale;
uniform vec3 uA, uB;
attribute vec4 aSeed;
varying float vA; varying float vHot;
void main() {
  vec3 ab = uB - uA; float L = max(length(ab), 1.); vec3 dz = ab / L;
  vec3 sx = normalize(cross(dz, abs(dz.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), sy = cross(dz, sx);
  float f = fract(aSeed.x + uTime * aSeed.w / L);
  float an = aSeed.z * 6.283 + uTime * (2. + aSeed.y) + f * 9.;
  float r = (1.5 + aSeed.y * 9.) * (.7 + f * .5);
  vec3 w = uA + ab * f + (sx * cos(an) + sy * sin(an)) * r;
  vec4 mv = viewMatrix * vec4(w, 1.);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uOn > .01 ? clamp(uScale * (.35 + .25 * aSeed.y) / -mv.z, 1., 40.) : 0.;
  vA = uOn * smoothstep(0., .05, f) * (1. - smoothstep(.85, 1., f));
  vHot = 1. - aSeed.y;
}`
const SPARK_V = /* glsl */ `
uniform float uTime, uOn, uScale;
uniform vec3 uC, uDir;
attribute vec4 aSeed;
varying float vA; varying float vHot;
void main() {
  float age = fract(aSeed.x + uTime * .7);
  vec3 sx = normalize(cross(uDir, vec3(0., 1., 0.))), sy = cross(sx, uDir);
  float a = aSeed.y * 6.283, c = .3 + .7 * aSeed.z;
  vec3 v = normalize(-uDir * (1. - c) * .6 + (sx * cos(a) + sy * sin(a)) * c + vec3(0., .25, 0.));
  vec3 w = uC + v * aSeed.w * age + vec3(0., -30. * age * age, 0.);
  vec4 mv = viewMatrix * vec4(w, 1.);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uOn > .01 ? clamp(uScale * (.6 + .6 * (1. - age)) / -mv.z, 1., 36.) : 0.;
  vA = uOn * (1. - age) * step(aSeed.x, uOn * 2.);
  vHot = 1. - age;
}`
const POINT_F = /* glsl */ `
varying float vA; varying float vHot;
void main() {
  vec2 c = gl_PointCoord - .5;
  float k = exp(-dot(c, c) * 18.);
  vec3 col = mix(vec3(.4, .85, 1.7), vec3(1.8, 1.9, 2.), vHot * .7);
  gl_FragColor = vec4(col * k * vA * 2., 1.);
}`
// The breath itself: the view ray's nearest distance to the beam's axis, a white-hot core in a cyan sheath and a
// wide glow, with energy streaming along it.
const BEAM_F = /* glsl */ `
${HEAD}
uniform vec3 uA, uB; uniform float uOn, uR;
varying vec3 vW;
void main() {
  vec3 ro = cameraPosition, rd = normalize(vW - ro);
  vec3 ab = uB - uA; float L = length(ab); vec3 dz = ab / L, w0 = ro - uA;
  float b = dot(rd, dz), dn = max(1. - b * b, 1e-5);
  float sc = max((b * dot(dz, w0) - dot(rd, w0)) / dn, 0.), tc = clamp((dot(dz, w0) - b * dot(rd, w0)) / dn, 0., L);
  vec3 cp = uA + dz * tc;
  float r = length(ro + rd * max(dot(cp - ro, rd), 0.) - cp);
  // ends: rounded off by the distance past them
  float px = max(sc, 1.) * uPx;
  float rc = uR * (.9 + .25 * sin(tc * .08 - uTime * 40.) + .3 * smoothstep(30., 0., tc));
  vec3 sx = normalize(cross(dz, vec3(0., 1., 0.))), sy = cross(dz, sx);
  vec3 off = ro + rd * max(dot(cp - ro, rd), 0.) - cp;
  float ang = atan(dot(off, sy), dot(off, sx));
  float flow = vn2(vec2(tc * .035 - uTime * 9., ang * 1.5)) * vn2(vec2(tc * .011 - uTime * 4., ang * .8 + 3.));
  float core = exp(-r * r / (rc * rc * .18 + px * px));
  float sheath = exp(-r * r / (rc * rc * 1.1 + px * px)) * (.6 + 1.6 * flow);
  float glow = 1. / (1. + r * r / (rc * rc * 5.));
  vec3 c = vec3(2.2, 2.5, 2.8) * core * 3. + vec3(.35, .95, 2.) * sheath * 1.8 + BEAM * glow * .35;
  gl_FragColor = vec4(c * uOn, 1.);
}`
// A soft glow for the mouth and the strike: a camera-facing disc with a long anamorphic streak.
const GLOW_F = /* glsl */ `
uniform vec3 uCol; uniform float uK, uStreak;
varying vec2 vUv;
void main() {
  vec2 p = vUv - .5;
  float k = exp(-dot(p, p) * 30.) * .8 + exp(-dot(p, p) * 140.) * 1.8;
  k += uStreak * exp(-p.y * p.y * 4000.) * exp(-abs(p.x) * 5.) * .9;
  gl_FragColor = vec4(uCol * k * uK, 1.);
}`
const GLOW_V = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * (modelViewMatrix * vec4(0., 0., 0., 1.) + vec4(position.xy * vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz)), 0., 0.)); }'

// ------------------------------------------------------------ the creatures' poses (their own frames: x to the side, y up, z forward)
// Godzilla: 0 pelvis, 1 chest, 2 neck0, 3 neck1, 4 hinge, 5 belly, 6/7 hips, 8/9 knees, 10/11 ankles, 12/13 toes,
// 14/15 shoulders, 16/17 elbows, 18/19 hands, 20..26 the tail.
const G_ROAR = [
  [0, 44, -2], [0, 66, 4], [0, 78, 2], [0, 87, -3], [0, 94, -5], [0, 53, 10],
  [13, 43, -2], [-13, 43, -2], [16, 23, 9], [-16, 23, 9], [14, 5, -2], [-14, 5, -2], [15, 1.5, 10], [-15, 1.5, 10],
  [15, 70, 9], [-15, 70, 9], [27, 66, 13], [-27, 66, 13], [36, 63, 19], [-36, 63, 19],
  [0, 38, -18], [0, 31, -36], [4, 22, -54], [10, 13, -71], [17, 6, -88], [24, 2.5, -105], [30, 1.2, -122],
]
const G_AIM = [
  [0, 42, 0], [0, 61, 14], [0, 71, 23], [0, 79, 33], [0, 84, 42], [0, 49, 15],
  [13, 41, 0], [-13, 41, 0], [16, 22, 17], [-15, 21, 2], [15, 5, 11], [-14, 5, -12], [16, 1.5, 21], [-15, 1.5, -2],
  [13, 64, 22], [-13, 64, 22], [19, 53, 26], [-19, 53, 26], [17, 46, 34], [-17, 46, 34],
  [0, 39, -16], [0, 34, -34], [-3, 27, -52], [-8, 20, -70], [-14, 14, -87], [-20, 9, -104], [-26, 6, -120],
]
const G_RAD = [5.4, 8.6, 12.5, 16, 18.5, 15.5, 12.5, 10, 7.6, 5.3, 3.4, 1.6] // the dorsal line, head to tail tip
// Kong's poses, in metres in his own frame (x his left, y up, z toward Godzilla), for the 65 m mesh: p the pelvis, n the
// neck's base (the spine is aimed at it), fL/fR the feet, kL/kR the knees' poles, gR the right hand's grip on the haft,
// gL the left's (or hL, a free left hand), d the haft's direction (two hands: from the left grip to the right), up the
// blade's way, ahead how far the axe's head is past the right grip, pitch the head's, jaw.
const K_POSE = {
  roar: { p: [0, 29.5, -1], n: [0, 49.5, -3.5], fL: [7, 0, 1], fR: [-7, 0, 1], kL: [10, 15, 12], kR: [-10, 15, 12], gR: [-12, 57, 4], hL: [21, 36, 9], d: [-0.12, 1, 0.12], up: [0, 0.2, 1], ahead: 22, pitch: 0.5, jaw: 0.85 },
  guard: { p: [0, 25, -3], n: [0, 44.5, 3], fL: [8, 0, 7], fR: [-7, 0, -9], kL: [10, 13, 16], kR: [-9, 13, 2], gR: [-9, 43, 11], gL: [-2, 31, 12], up: [0, 0.1, 1], ahead: 17, pitch: -0.05, jaw: 0.45 },
  brace: { p: [0, 23, -6], n: [0, 42, -1], fL: [8, 0, 9], fR: [-8, 0, -13], kL: [10, 12, 18], kR: [-9, 12, -2], gR: [-9, 41, 9], gL: [-2, 30, 10], up: [0, 0.15, 1], ahead: 17, pitch: 0.05, jaw: 0.75 },
  air: { p: [0, 30, -2], n: [0, 50, 0], fL: [5, 1.5, 0], fR: [-5, 2.5, -2], kL: [7, 15, 12], kR: [-7, 15, 12], gR: [-1.5, 64, 7], gL: [1.5, 55, 6], up: [0, 0.25, 1], ahead: 15, pitch: 0.35, jaw: 0.65 },
  land: { p: [0, 15, -3], n: [0, 32, 7], fL: [9, 0, 3], fR: [-9, 0, 1], kL: [12, 10, 13], kR: [-12, 10, 12], gR: [-13, 17, 9], hL: [13, 10, 13], d: [0.1, 1, 0.45], up: [0, 0.3, 1], ahead: 26, pitch: 0, jaw: 0.35 },
  rise: { p: [0, 29.5, -1], n: [0, 49.5, -3], fL: [7, 0, 1], fR: [-7, 0, 1], kL: [10, 15, 12], kR: [-10, 15, 12], gR: [-12, 70, 2], gL: [11, 70, 2], up: [0, 1, 0.25], ahead: 13, pitch: 0.22, jaw: 0.75 }, // the axe level overhead, arms wide, his head clear between them
}

// ------------------------------------------------------------ solved each frame (pure functions of p and t)
const S = {
  g: Array.from({ length: 27 }, () => V()), gF: V(), gU: V(), gS: V(), jaw: 0.8, mouth: V(), hinge: V(), head: V(),
  k: Array.from({ length: 16 }, () => V()), kF: V(), kU: V(), kS: V(), kHF: V(), kHU: V(), kJaw: 0.4, kFree: 0, kAxD: V(), root: V(),
  axA: V(), axB: V(), axU: V(), contact: V(), beamA: V(), beamB: V(), beamOn: 0, charge: 0, wave: 0, plate: 0, axeGlow: 0,
}
const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _f = V()
const GF = V(KT.x - GZ.x, 0, KT.z - GZ.z).normalize() // Godzilla faces Kong's tower
const GS = V().crossVectors(UP, GF)
const toG = (out, x, y, z) => out.copy(GZ).addScaledVector(GS, x).addScaledVector(UP, y).addScaledVector(GF, z)
function kongRoot(p, out) {
  const roof = _a.set(KT.x, KT.h, KT.z)
  const back = _b.set(KT.x - GZ.x, 0, KT.z - GZ.z).normalize()
  out.copy(roof).addScaledVector(back, -4 + 9 * ss(0.4, 0.58, p))
  if (p > 0.585) {
    // lifted on the beam (.585 .. .745) to an apex over and behind the tower, then dropped onto the lower tower
    const up = ss(0.585, 0.745, p), apex = _c.set(KT.x + 58, KT.h + 92, KT.z - 30)
    out.lerp(apex, up * (2 - up))
    if (p > 0.745) {
      const f = clamp((p - 0.745) / 0.055, 0, 1), land = _d.set(KT2.x, KT2.h, KT2.z)
      out.lerpVectors(apex, land, f)
      out.y = lerp(apex.y, land.y, f * f) + 30 * f * (1 - f)
    }
  }
  return out
}
function solveKong(p, t, still) {
  // the blend of poses: roar (.31 .. .35), guard (.345 ..), braced against the breath (.395 ..), lifted (.585 ..), landed
  // (.78 ..), roaring with the axe overhead (.835 ..)
  const w = [['roar', 1], ['guard', ss(0.345, 0.375, p)], ['brace', ss(0.395, 0.43, p)], ['air', ss(0.585, 0.63, p)], ['land', ss(0.78, 0.805, p)], ['rise', ss(0.83, 0.87, p)]]
  const root = kongRoot(p, S.root)
  const kF = S.kF.set(GZ.x - root.x, 0, GZ.z - root.z).normalize()
  const kS = S.kS.crossVectors(UP, kF)
  // leaning back into the push while lifted
  const lean = 0.3 * ss(0.585, 0.64, p) * (1 - ss(0.745, 0.79, p))
  const kU = S.kU.copy(UP).multiplyScalar(Math.cos(lean)).addScaledVector(kF, -Math.sin(lean))
  const fw = _f.crossVectors(kS, kU)
  const breath = still ? 0 : Math.sin(t * 1.3) * 0.35
  const toW = (v, out) => out.copy(root).addScaledVector(kS, v.x).addScaledVector(kU, v.y).addScaledVector(fw, v.z)
  const J = S.k
  // blend a vector field of the poses (local), then place it in the world
  const blend = (key, out, fallback) => {
    let first = true
    for (const [name, k] of w) {
      const v = K_POSE[name][key] ?? K_POSE[name][fallback]
      if (first) { out.set(v[0], v[1], v[2]); first = false } else out.lerp(_d.set(v[0], v[1], v[2]), k)
    }
    return out
  }
  const num = key => { let v = 0, first = true; for (const [name, k] of w) { const x = K_POSE[name][key]; if (first) { v = x; first = false } else v = lerp(v, x, k) } return v }
  const free = (() => { let v = 0, first = true; for (const [name, k] of w) { const x = K_POSE[name].gL ? 0 : 1; if (first) { v = x; first = false } else v = lerp(v, x, k) } return v })()
  toW(blend('p', _e), J[0])
  toW(blend('n', _e).setY(_e.y + breath), J[2])
  J[1].lerpVectors(J[0], J[2], 0.72)
  toW(blend('fL', _e), J[14]); toW(blend('fR', _e), J[15])
  toW(blend('kL', _e), J[12]); toW(blend('kR', _e), J[13])
  toW(blend('gR', _e), J[9])
  toW(blend('gL', _e, 'hL'), J[8])
  // the haft: two hands set its line (right grip from the left); one hand, the pose's own direction
  const two = _a.subVectors(J[9], J[8]).normalize()
  const one = (() => { let first = true; const o = _c.set(0, 1, 0); for (const [name, k] of w) { const v = K_POSE[name].d; if (!v) continue; if (first) { o.set(v[0], v[1], v[2]); first = false } else o.lerp(_d.set(v[0], v[1], v[2]), k) } return _b.set(0, 0, 0).addScaledVector(kS, o.x).addScaledVector(kU, o.y).addScaledVector(fw, o.z).normalize() })()
  const ad = S.kAxD.copy(one).lerp(two, 1 - free).normalize()
  S.axB.copy(J[9]).addScaledVector(ad, num('ahead'))
  S.axA.copy(S.axB).addScaledVector(ad, -HAFT_L)
  blend('up', _e)
  S.axU.set(0, 0, 0).addScaledVector(kS, _e.x).addScaledVector(kU, _e.y).addScaledVector(fw, _e.z)
  S.axU.addScaledVector(ad, -S.axU.dot(ad)).normalize()
  // the left hand: on the haft where it grips (its nearest point there), else free
  if (free < 1) {
    const t0 = _c.subVectors(J[8], S.axA).dot(ad)
    J[8].lerp(_d.copy(S.axA).addScaledVector(ad, t0), 1 - free)
  }
  S.kFree = free
  let pitch = num('pitch'), jaw = num('jaw')
  if (!still) jaw += 0.05 * Math.sin(t * 2.1)
  S.kHF.copy(fw).multiplyScalar(Math.cos(pitch)).addScaledVector(kU, Math.sin(pitch))
  S.kHU.copy(kU).multiplyScalar(Math.cos(pitch)).addScaledVector(fw, -Math.sin(pitch))
  S.kJaw = jaw
  J[3].copy(J[2]).addScaledVector(kU, 9).addScaledVector(S.kHF, 3)
  // the contact: the blade's face, where the breath strikes
  S.contact.copy(S.axB).addScaledVector(S.axU, 5.5 * AXS).addScaledVector(ad, -1.2 * AXS)
}
// a two-bone reach: the elbow (or knee) for a hand at `end` from `root`, bending toward `pole`
const _rd = V(), _rh = V()
function reach(root, end, l1, l2, pole, out) {
  const d = _rd.subVectors(end, root), len = clamp(d.length(), Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.999)
  d.normalize()
  const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - x * x))
  _rh.subVectors(pole, root)
  _rh.addScaledVector(d, -_rh.dot(d)).normalize()
  return out.copy(root).addScaledVector(d, x).addScaledVector(_rh, h)
}
function solveGodzilla(p, t, still) {
  const aim = ss(0.245, 0.34, p) * (1 - 0.35 * ss(0.78, 0.86, p))
  const g = S.g
  const sway = still ? 0 : 1
  for (let i = 0; i < 27; i++) {
    const a = G_ROAR[i], b = G_AIM[i]
    let x = lerp(a[0], b[0], aim), y = lerp(a[1], b[1], aim), z = lerp(a[2], b[2], aim)
    if (i >= 20) { x += sway * Math.sin(t * 0.45 + i * 0.7) * (i - 19) * 0.9; y += sway * Math.sin(t * 0.3 + i) * (i - 19) * 0.25 }
    if (i === 1 || i === 2 || i === 5) y += sway * Math.sin(t * 0.8) * 0.5
    toG(g[i], x, y, z)
  }
  // the head: roaring straight up into the camera, then turned onto the axe; the bite of the breath
  const roarF = _a.set(0, 0, 0).addScaledVector(UP, 0.97).addScaledVector(GF, 0.24).normalize()
  const target = _b.copy(S.contact)
  const aimF = _c.subVectors(target, g[4]).normalize()
  S.gF.copy(roarF).lerp(aimF, ss(0.26, 0.36, p)).normalize()
  if (!still) S.gF.addScaledVector(GS, Math.sin(t * 0.7) * 0.03 * (1 - ss(0.36, 0.4, p))).normalize()
  // up: the top of his skull (back toward his tail while he roars up)
  S.gU.copy(UP).addScaledVector(GF, -2.2 * (1 - ss(0.26, 0.36, p))).addScaledVector(S.gF, -0).normalize()
  S.gU.addScaledVector(S.gF, -S.gU.dot(S.gF)).normalize()
  S.gS.crossVectors(S.gU, S.gF)
  // the hinge sits back a little from the neck's end
  S.hinge.copy(g[4])
  let jaw = lerp(0.62, 0.95, ss(0.03, 0.2, p))
  jaw = lerp(jaw, 0.5, ss(0.25, 0.3, p))
  jaw = lerp(jaw, 0.85, ss(0.355, 0.385, p))
  jaw = lerp(jaw, 0.25, ss(0.77, 0.82, p))
  jaw = lerp(jaw, 0.9, ss(0.87, 0.93, p))
  if (!still) jaw += 0.03 * Math.sin(t * 7) * ss(0.38, 0.4, p) * (1 - ss(0.74, 0.76, p))
  S.jaw = jaw
  // the mouth: between the jaws, on the bisector of their opening
  S.mouth.copy(S.hinge).addScaledVector(S.gF, 9 * Math.cos(jaw / 2)).addScaledVector(S.gU, -9 * Math.sin(jaw / 2) - 0.3)
  S.head.copy(S.hinge).addScaledVector(S.gF, 5).addScaledVector(S.gU, 2)
  // the breath: charging (the plates light tail to head), firing .38 .. .765, then a new charge at the end
  S.wave = ss(0.0, 0.2, p) * 1.15 + 1.2 * ss(0.3, 0.37, p) - 1.2 * ss(0.8, 0.86, p) + ss(0.86, 0.96, p) * 1.2
  S.wave = clamp(S.wave, 0, 1.2) - (p > 0.8 && p < 0.86 ? 1.2 * ss(0.8, 0.86, p) : 0)
  S.plate = lerp(1, 0.75, ss(0.24, 0.3, p)) + 0.6 * ss(0.33, 0.38, p) - 1.1 * ss(0.765, 0.84, p) + 1.1 * ss(0.86, 0.95, p)
  S.charge = lerp(1.4, 1, ss(0.08, 0.2, p)) - 0.55 * ss(0.24, 0.3, p) + 0.85 * ss(0.3, 0.38, p) - 1.15 * ss(0.765, 0.8, p) + 0.8 * ss(0.88, 0.96, p)
  // the beam's ends
  const front = ss(0.38, 0.395, p), tail = ss(0.745, 0.765, p)
  S.beamOn = p > 0.38 && p < 0.765 ? 1 : 0
  S.beamA.copy(S.mouth).lerp(S.contact, tail)
  S.beamB.copy(S.mouth).lerp(S.contact, front)
  S.axeGlow = ss(0.45, 0.76, p)
}
function solve(p, t, still) {
  solveKong(p, t, still)
  solveGodzilla(p, t, still)
}

// ------------------------------------------------------------ the shots
// Each: [p0, wide, tall]; a shot sets the camera (_cam) and what it looks at (_look) for e (0..1 through it) and
// returns its fov. Hard cuts between them, a slow move within each.
const _cam = V(), _look = V(), _q = V(), _r = V()
const towardFight = (k = 0.5) => _q.copy(S.head).lerp(S.root, k).sub(AV).setY(0).normalize()
const SHOTS = [
  [0, (e, still) => mouthShot(e, still, 48), (e, still) => mouthShot(e, still, 62)],
  [0.245, e => padShot(e, 3.8, 1.25, 1.7, 0.36), e => padShot(e, 4.2, 1.2, 0.9, 0.05, 52, false, 0)],
  [0.31, e => {
    _cam.set(KT.x - 70, 52 + 6 * e, KT.z + 58).lerp(_r.set(KT.x - 62, 58, KT.z + 50), e)
    _look.copy(S.k[1]).lerp(S.axB, 0.3)
    return 46
  }, e => {
    _cam.set(KT.x - 60, 50 + 6 * e, KT.z + 62)
    _look.copy(S.k[1]).lerp(S.k[3], 0.5)
    return 60
  }],
  [0.38, e => {
    _cam.set(60 - 30 * e, 160, 340 - 10 * e)
    _look.set(5 - 10 * e, 92, -150)
    return 38
  }, e => {
    // the phone: over his shoulder, the plates below, the breath running away up the tall frame to Kong
    toG(_cam, -38 - 4 * e, 150 - 6 * e, -70 + 6 * e)
    _look.copy(S.contact).lerp(S.head, 0.35)
    return 58
  }],
  [0.52, e => {
    const f = towardFight(), sd = _r.crossVectors(f, UP)
    // over his right shoulder, three-quarter behind: his cheek and blown hair, the breath beyond
    _cam.copy(AV).addScaledVector(sd, 0.9 - 0.05 * e).addScaledVector(f, -1.35 + 0.15 * e).add(_c.set(0, 1.6, 0))
    _look.copy(AV).add(_c.set(0, 1.5, 0)).addScaledVector(f, 8).addScaledVector(sd, -1.2)
    return 46
  }, e => {
    const f = towardFight(), sd = _r.crossVectors(f, UP)
    _cam.copy(AV).addScaledVector(sd, 1.1).addScaledVector(f, -1.4).add(_c.set(0, 1.75 - 0.1 * e, 0))
    _look.copy(AV).add(_c.set(0, 1.2, 0)).addScaledVector(f, 5).addScaledVector(sd, -1.2)
    return 60
  }],
  [0.6, e => {
    _cam.set(KT.x - 36, 48 + 34 * e, KT.z + 80)
    _look.copy(S.k[1]).lerp(S.axB, 0.3)
    return 30
  }, e => {
    _cam.set(KT.x - 30, 44 + 30 * e, KT.z + 82)
    _look.copy(S.k[1]).lerp(S.axB, 0.3)
    return 64
  }],
  [0.76, e => {
    _cam.set(KT2.x - 115, KT2.h + 52 - 6 * e, KT2.z + 120)
    _look.copy(S.root).add(_c.set(0, 24, 0))
    return 40
  }, e => {
    _cam.set(KT2.x - 110, KT2.h + 34, KT2.z + 130)
    _look.copy(S.root).add(_c.set(0, 26, 0))
    return 60
  }],
  [0.84, e => padShot(e, 3.6, -1.1, 1.75, 0, 15 - 1.5 * e, true), e => padShot(e, 4.2, -0.6, 1.5, 0.0, 34, true)],
  [0.87, e => faceShot(e, 42, -10, -4, 1, 32), e => faceShot(e, 46, -6, -5, 1, 48)],
]
// a close-up on his roaring face: three-quarter, from a little below (along his look, to his side, down; the look's lift)
function faceShot(e, along, side, down, lift, fov) {
  _cam.copy(S.k[3]).addScaledVector(S.kF, along - 3 * e).addScaledVector(S.kS, side).addScaledVector(UP, down)
  _look.copy(S.k[3]).addScaledVector(UP, lift)
  return fov
}
function mouthShot(e, still, fov) {
  // in the throat, then back out along the mouth's opening, between the teeth; rising, the look turns down onto him
  const jaw = S.jaw
  const open = _q.copy(S.gF).multiplyScalar(Math.cos(jaw / 2)).addScaledVector(S.gU, -Math.sin(jaw / 2)).normalize()
  const throat = _r.copy(S.hinge).addScaledVector(S.gF, 0.5).addScaledVector(S.gU, -1.2)
  const dist = 1.2 + 15 * ss(0.04, 0.42, e) + 58 * Math.pow(ss(0.4, 1, e), 1.2)
  const dir = _c.copy(open).lerp(UP, ss(0.3, 1, e) * 0.35).normalize()
  _cam.copy(throat).addScaledVector(dir, dist)
  if (!still) _cam.x += Math.sin(e * 3) * 1.5 * ss(0.4, 1, e)
  _cam.addScaledVector(GS, 4 * ss(0.4, 1, e)).addScaledVector(GF, 3 * ss(0.4, 1, e))
  _look.copy(throat).lerp(_d.copy(S.hinge).addScaledVector(S.gF, 3).lerp(S.g[1], 0.3), ss(0.3, 1, e))
  return lerp(fov + 10, fov + 4, ss(0, 0.5, e)) + 6 * ss(0.6, 1, e)
}
function padShot(e, back, side, up, lookSide, fov = 40, kong = false, mix = 0.35) {
  // behind him on the deck, looking past him at the fight
  const f = towardFight(kong ? 0.85 : 0.5), sd = _r.crossVectors(f, UP)
  _cam.copy(AV).addScaledVector(f, -back - 0.6 * e).addScaledVector(sd, side).add(_c.set(0, up, 0))
  const subject = kong ? _d.copy(S.k[1]).lerp(S.axB, 0.3) : _d.copy(S.head).lerp(S.root, mix)
  _look.copy(subject).addScaledVector(sd, lookSide * 60)
  _look.y = lerp(_look.y, AV.y + 6, kong ? 0.15 : 0.55)
  return fov
}

// ------------------------------------------------------------ the city plan
function plan(mobile) {
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const list = [] // [x, z, w, d, h, style, kind, hue, seed]
  // the special towers' footprints: nothing else stands there
  const keep = [[KT.x, KT.z, KT.w], [KT2.x, KT2.z, KT2.w], [PAD.x, PAD.z, PAD.w], [BOC.x, BOC.z, BOC.w + 8]]
  // where the cameras stand or look through (x, z, radius, max height)
  const clear = [[KT.x - 70, KT.z + 58, 26, 40], [KT.x - 48, KT.z + 92, 22, 26], [KT2.x - 112, KT2.z + 125, 24, 70], [60, 340, 40, 120], [40, 430, 40, 140]]
  const gA = V().copy(GZ).addScaledVector(GF, -135), gB = V().copy(GZ).addScaledVector(GF, 40)
  const segD = (x, z, a, b) => {
    const abx = b.x - a.x, abz = b.z - a.z, h = clamp(((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz), 0, 1)
    return Math.hypot(x - a.x - abx * h, z - a.z - abz * h)
  }
  const beam0 = V(GZ.x + 40, 0, GZ.z - 8), beam1 = V(KT.x + 60, 0, KT.z - 30)
  // the shots' sightlines: [from, to, half width]; a tower in one stands below it
  const eye = V().copy(AV).setY(AV.y + 1.6)
  const sights = [
    [V(60, 160, 340), V(GZ.x, 5, GZ.z), 45], [V(60, 160, 340), V(KT.x, 70, KT.z), 40], [V(40, 175, 430), V(-40, 60, -140), 50],
    [eye, V(GZ.x, 30, GZ.z), 10, 0.3], [eye, V(KT.x, 70, KT.z), 10, 0.3], [eye, V(KT2.x, 50, KT2.z), 10, 0.3],
    [V(KT.x - 70, 52, KT.z + 58), V(KT.x, 120, KT.z), 14], [V(KT.x - 48, 34, KT.z + 92), V(KT.x + 58, 187, KT.z - 30), 22],
    [V(KT2.x - 115, KT2.h + 30, KT2.z + 120), V(KT2.x, KT2.h + 15, KT2.z), 18],
  ]
  const underSights = (x, z, r, h) => {
    for (const [a, b, hw, spread = 0] of sights) {
      const abx = b.x - a.x, abz = b.z - a.z, f = ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz)
      if (f <= 0.02 || f >= 1) continue
      if (Math.hypot(x - a.x - abx * f, z - a.z - abz * f) < hw + spread * f * Math.hypot(abx, abz) + r) h = Math.min(h, a.y + (b.y - a.y) * f - 6)
    }
    return h
  }
  const R = mobile ? 15 : 20
  for (let gx = -R; gx < R; gx++) for (let gz = -18; gz < 9; gz++) {
    const x0 = gx * PITCH + STREET / 2, z0 = gz * PITCH + STREET / 2, B = PITCH - STREET
    const cx = x0 + B / 2, cz = z0 + B / 2
    if (cz > HARBOUR[0] - 30 && cz < HARBOUR[1] + 20) continue
    const far = cz < HARBOUR[0]
    const dist = Math.hypot(cx - 40, (cz + 150) * 1.3)
    if (mobile && dist > 900 && rnd() < 0.45) continue
    const n = rnd() < 0.42 ? 1 : 2
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const lw = B / n
      let w = lw - 2 - rnd() * 6, d = lw - 2 - rnd() * 6
      const x = x0 + lw * (i + 0.5) + (rnd() - 0.5) * 2, z = z0 + lw * (j + 0.5) + (rnd() - 0.5) * 2
      if (keep.some(([kx, kz, kw]) => Math.abs(x - kx) < (kw + w) / 2 + 4 && Math.abs(z - kz) < (kw + d) / 2 + 4)) continue
      let h = 16 + 60 * rnd() ** 2
      const core = Math.exp(-((x - 60) ** 2 + (z + 220) ** 2) / 380 ** 2) // the business district round the fight's far side
      if (rnd() < 0.12 + 0.5 * core || (far && rnd() < 0.35)) h = 90 + 170 * rnd() ** 1.4 + 60 * core
      if (far) h = Math.max(h, 30 + 40 * rnd())
      if (dist > 1300) h *= 0.6
      let style = rnd(), kind = 0
      // where he stands: cleared, a field of burnt-out stubs
      if (segD(x, z, gA, gB) < 42 + Math.max(w, d) / 2) {
        if (rnd() < 0.55) continue
        h = 3 + 12 * rnd(); kind = 5; w *= 0.7; d *= 0.7
      } else if (segD(x, z, gA, gB) < 70 + Math.max(w, d) / 2) h = Math.min(h, 40 + 20 * rnd())
      if (segD(x, z, beam0, beam1) < 34 + Math.max(w, d) / 2) h = Math.min(h, 72)
      for (const [qx, qz, r, mh] of clear) if (Math.hypot(x - qx, z - qz) < r + Math.max(w, d) / 2) h = Math.min(h, mh)
      h = underSights(x, z, Math.max(w, d) / 2, h)
      if (h < 4) continue
      if (kind !== 5) {
        const r = rnd()
        if (h > 100) kind = r < 0.28 ? 1 : r < 0.34 ? 2 : r < 0.4 ? 3 : 0
        else kind = r < 0.06 ? 1 : 0
        if (h > 100) style = 0.45 + 0.55 * style
      }
      list.push([x, z, w, d, h, style, kind, rnd(), rnd()])
    }
  }
  // the special towers: Kong's (white outline), the lower one, his helipad's (plain flats with a crown)
  list.push([KT.x, KT.z, KT.w, KT.w, KT.h, 0.8, 1, 0.2, 0.31], [KT2.x, KT2.z, KT2.w, KT2.w, KT2.h, 0.6, 2, 0.6, 0.77], [PAD.x, PAD.z, PAD.w, PAD.w, PAD.h, 0.3, 1, 0.9, 0.53])
  // the neon-outlined towers round the low camera under Kong (white, and one magenta at the frame's edge)
  list.push([KT.x - 12, KT.z + 112, 26, 24, 72, 0.9, 1, 0.1, 0.12], [KT.x + 50, KT.z + 70, 30, 26, 90, 0.8, 2, 0.2, 0.41], [KT.x - 95, KT.z + 92, 22, 22, 64, 0.5, 1, 0.95, 0.66])
  return list
}

// ------------------------------------------------------------ the world
export function createKong(renderer, { loader, mobile = false } = {}) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0.02, 0.03, 0.08)
  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 6000)
  scene.add(camera)
  const here = V().copy(AV)
  const grade = { bloom: 1.0, threshold: 0.6 }
  const out = { here, dream: 0, grade }
  const aim = (p, portrait, t, still) => {
    let i = 0
    while (i + 1 < SHOTS.length && p >= SHOTS[i + 1][0]) i++
    const p0 = SHOTS[i][0], p1 = i + 1 < SHOTS.length ? SHOTS[i + 1][0] : 1
    const e = clamp((p - p0) / (p1 - p0), 0, 1)
    const fov = SHOTS[i][portrait ? 2 : 1](e, still)
    if (!still && i !== 0) {
      // a held camera's breath; a shake while the breath strikes
      const k = 0.15 + 0.6 * S.beamOn * (i === 3 || i === 5 ? 1 : 0.3)
      _cam.x += Math.sin(t * 0.53) * k + Math.sin(t * 23) * 0.08 * S.beamOn
      _cam.y += Math.sin(t * 0.71 + 1) * k * 0.6 + Math.sin(t * 19 + 2) * 0.08 * S.beamOn
    }
    camera.position.copy(_cam)
    camera.lookAt(_look)
    camera.fov = fov
    if (!still && i === 8) { // the roar shakes the lens
      const r = 0.35 * clamp((S.kJaw - 0.45) / 0.3, 0, 1)
      _c.set(Math.sin(t * 31) * Math.sin(t * 7.3), Math.sin(t * 27 + 1) * Math.sin(t * 5.1), 0).multiplyScalar(r)
      camera.position.add(_c)
    }
    camera.near = i === 0 ? 0.08 : i === 4 ? 0.1 : i === 1 || i === 7 ? 0.25 : i === 8 ? 0.5 : 1
    camera.updateProjectionMatrix()
    return i
  }
  const frame = (state, aspect) => {
    const p = state.p ?? 0
    camera.aspect = aspect
    solve(p, 0, true)
    aim(p, !!state.portrait, 0, true)
    return out
  }
  let run = null

  ;(async () => {
    let t0 = performance.now()
    const step = async () => {
      if (performance.now() - t0 < 4) return
      await new Promise(r => setTimeout(r))
      t0 = performance.now()
    }
    const loads = loadTraveller(loader)
    loads.catch(() => {})
    const kongLoad = loader.loadAsync('/cinema/kong/kong.glb')
    kongLoad.catch(() => {})
    const shellIdx = fetch('/cinema/kong/shells.idx').then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null) // a 20k-triangle simplification of his index (meshopt), for the shells
    // the uniforms every surface shares
    const U = {
      uTime: { value: 0 }, uBeamOn: { value: 0 }, uCharge: { value: 1 }, uAxeGlow: { value: 0 }, uPx: { value: 0.001 },
      uBeamA: { value: V() }, uBeamB: { value: V() }, uMouth: { value: V() }, uAxe: { value: V() }, uMoon: { value: MOON.clone() },
      uFire: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
    }
    const shader = (vertexShader, fragmentShader, own = {}, opts = {}) => new THREE.ShaderMaterial({ uniforms: { ...U, ...own }, vertexShader, fragmentShader, ...opts })
    const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }

    // ---- the sky
    const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), shader('varying vec3 vDir; void main() { vDir = position; gl_Position = (projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.)).xyww; }', SKY_F, {}, { side: THREE.BackSide, depthWrite: false }))
    sky.frustumCulled = false
    sky.renderOrder = -10
    const fires = [[-35, 22], [38, -24], [8, 52], [-48, -42], [62, 30], [-18, -80]].map(([x, z]) => V(GZ.x + x, 7, GZ.z + z))
    fires.forEach((f, i) => U.uFire.value[i].set(f.x, f.y, f.z, 0.8 + 0.4 * ((i * 7) % 3) / 2))
    // ---- the ground and the harbour
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), shader('varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }', GROUND_F, { uHarbour0: { value: HARBOUR[0] }, uHarbour1: { value: HARBOUR[1] } }))
    scene.add(sky, ground)
    await step()

    // ---- the towers
    const list = plan(mobile)
    {
      const g = new THREE.InstancedBufferGeometry()
      const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
      g.index = box.index
      g.setAttribute('position', box.attributes.position)
      g.setAttribute('normal', box.attributes.normal)
      const n = list.length, P = new Float32Array(n * 3), Sz = new Float32Array(n * 3), St = new Float32Array(n * 4)
      list.forEach(([x, z, w, d, h, style, kind, hue, sd], i) => {
        P.set([x, 0, z], i * 3)
        Sz.set([w, h, d], i * 3)
        St.set([style, kind, hue, sd], i * 4)
      })
      g.setAttribute('aPos', new THREE.InstancedBufferAttribute(P, 3))
      g.setAttribute('aSize', new THREE.InstancedBufferAttribute(Sz, 3))
      g.setAttribute('aStyle', new THREE.InstancedBufferAttribute(St, 4))
      g.instanceCount = n
      const towers = new THREE.Mesh(g, shader(TOWER_V, TOWER_F))
      towers.frustumCulled = false
      scene.add(towers)
    }
    await step()

    // ---- the truss tower: four triangular shafts of different heights, each topped by a slope, X-braced in white neon
    {
      const W = BOC.w / 2, hs = [205, 245, 285, 318], pos = [], uvs = []
      const C = [[W, W], [-W, W], [-W, -W], [W, -W]]
      const tri = (a, b, c, ua, ub, uc) => { pos.push(...a, ...b, ...c); uvs.push(...ua, ...ub, ...uc) }
      for (let q = 0; q < 4; q++) {
        const [ax, az] = C[q], [bx, bz] = C[(q + 1) % 4], H = hs[q], He = H - W * 0.9
        // the outer face (u across it in metres, v up), the top slope down to the outer edge, the two inner faces
        const A0 = [ax, 0, az], B0 = [bx, 0, bz], A1 = [ax, He, az], B1 = [bx, He, bz], T = [0, H, 0], O = [0, 0, 0]
        tri(A0, B0, B1, [0, 0], [2 * W, 0], [2 * W, He]); tri(A0, B1, A1, [0, 0], [2 * W, He], [0, He])
        tri(A1, B1, T, [0, He], [2 * W, He], [W, H]); tri(O, A0, A1, [-1, 0], [-1, 0], [-1, He]); tri(O, A1, T, [-1, 0], [-1, He], [-1, H])
        tri(O, T, B1, [-1, 0], [-1, H], [-1, He]); tri(O, B1, B0, [-1, 0], [-1, He], [-1, 0])
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
      g.computeVertexNormals()
      const m = shader(
        'varying vec3 vW, vN; varying vec2 vUv; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv; gl_Position = projectionMatrix * viewMatrix * w; }',
        /* glsl */ `${HEAD}
        varying vec3 vW, vN; varying vec2 vUv;
        void main() {
          vec3 ro = cameraPosition, dv = vW - ro; float t = length(dv); vec3 rd = dv / t, n = normalize(vN);
          float px = t * uPx, W = ${(BOC.w).toFixed(1)};
          vec3 col = vec3(.01, .016, .03);
          vec3 r = reflect(rd, n);
          col += mix(vec3(.12, .06, .16), vec3(.02, .035, .09), smoothstep(-.1, .4, r.y)) * (.1 + .9 * pow(1. - abs(dot(rd, n)), 4.));
          col += vec3(.7, .85, 1.) * step(.8, h21(floor(vUv / vec2(1.6, 3.8)))) * .25 * step(0., vUv.x);
          if (vUv.x >= 0.) {
            // the braces: an X in each panel as high as the face is wide, a chord at every panel, the corners
            vec2 g = vUv / W; vec2 f = fract(g);
            float dx = min(abs(f.x - f.y), abs(f.x + f.y - 1.)) * W * .7071;
            float dh = min(f.y, 1. - f.y) * W, dc = min(vUv.x, W - vUv.x);
            float w = .45, a = px * 1.5 + .01;
            float ln = max(max(1. - smoothstep(w, w + a, dx), 1. - smoothstep(w, w + a, dh)), 1. - smoothstep(w, w + a, dc));
            col += vec3(1.1, 1.15, 1.25) * ln * 3. * clamp(2.5 * w / (px + 1e-3), 0., 1.);
          }
          col += vec3(.01) * (skyLight(n) + moonLight(n)) * 3. + vec3(.02) * beamLight(vW, n);
          gl_FragColor = vec4(fogged(col, ro, rd, t), 1.);
        }`,
      )
      const boc = new THREE.Mesh(g, m)
      boc.position.set(BOC.x, 0, BOC.z)
      boc.rotation.y = 0.35
      // two masts
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.2, 50, 6).translate(0, 25, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.05, 0.07) }))
      mast.position.set(BOC.x, 318, BOC.z)
      scene.add(boc, mast)
    }
    await step()

    // ---- the hills across the harbour: a ragged ring, dark, a few lights
    {
      const N = 220, pos = [], idx = []
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2, r = 2300 + 200 * Math.sin(a * 5)
        const x = Math.sin(a) * r, z = -Math.cos(a) * r
        const h = 180 + 260 * Math.abs(Math.sin(a * 2.3 + 1)) * (0.6 + 0.4 * Math.sin(a * 9.7)) + 90 * Math.sin(a * 17)
        pos.push(x, -20, z, x, h, z)
        if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setIndex(idx)
      const hills = new THREE.Mesh(g, shader('varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        /* glsl */ `${HEAD} varying vec3 vW;
        void main() { vec3 ro = cameraPosition, dv = vW - ro; float t = length(dv);
          vec3 c = vec3(.01, .012, .02) + vec3(1., .8, .6) * step(.993, h21(floor(vW.xy / 6.) + floor(vW.z / 6.))) * smoothstep(250., 60., vW.y) * .8;
          gl_FragColor = vec4(fogged(c, ro, dv / t, t * 1.15), 1.); }`, {}, { side: THREE.DoubleSide }))
      scene.add(hills)
    }
    await step()

    // ---- signs on the low buildings near the fight
    {
      let sd = 11
      const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647
      const signs = []
      for (const [x, z, w, d, h, , kind] of list) {
        if (kind === 5 || h > 80 || Math.abs(x) > 700 || z < HARBOUR[1] || z > 500) continue
        const k = 1 + Math.floor(rnd() * 2.6)
        for (let i = 0; i < k; i++) {
          const face = Math.floor(rnd() * 4), tall = rnd() < 0.6
          const sw = tall ? 2.6 + rnd() * 2.4 : 8 + rnd() * 12, sh = tall ? 9 + rnd() * 16 : 2.6 + rnd() * 2.6
          const y = 6 + sh / 2 + rnd() * Math.max(0, h - sh - 10)
          const nx = [1, -1, 0, 0][face], nz = [0, 0, 1, -1][face]
          const along = (rnd() - 0.5) * ((nx ? d : w) - sw) * 0.9
          const ax = nz ? 1 : 0, az = nx ? 1 : 0
          signs.push([x + nx * (w / 2 + 0.5) + ax * along, y, z + nz * (d / 2 + 0.5) + az * along, ax, az, sw, sh, rnd(), rnd()])
        }
      }
      // the big magenta one at the edge of the low shot under Kong
      signs.push([KT.x - 95 + 11.6, 40, KT.z + 92 + 4, 0, 1, 4.5, 30, 0.1, 0.5], [KT.x - 95 + 11.6, 30, KT.z + 92 - 6, 0, 1, 4, 22, 0.5, 0.2])
      const g = new THREE.InstancedBufferGeometry()
      const pl = new THREE.PlaneGeometry(1, 1)
      g.index = pl.index
      g.setAttribute('position', pl.attributes.position)
      const n = signs.length, P = new Float32Array(n * 3), A = new Float32Array(n * 4), St = new Float32Array(n * 4)
      signs.forEach(([x, y, z, ax, az, w, h, c, s], i) => { P.set([x, y, z], i * 3); A.set([ax, az, w, h], i * 4); St.set([c, s, 0, 0], i * 4) })
      g.setAttribute('aPos', new THREE.InstancedBufferAttribute(P, 3))
      g.setAttribute('aAxis', new THREE.InstancedBufferAttribute(A, 4))
      g.setAttribute('aSt', new THREE.InstancedBufferAttribute(St, 4))
      g.instanceCount = n
      const m = new THREE.Mesh(g, shader(SIGN_V, SIGN_F, {}, { side: THREE.DoubleSide }))
      m.frustumCulled = false
      scene.add(m)
    }
    await step()

    // ---- green lasers from the tall towers' tops, crossing
    const laserU = { uExtra: { value: 1 }, uBase: { value: 1 } }
    {
      const tops = list.filter(b => b[4] > 150 && b[1] > -900 && b[1] < 100).sort((a, b) => b[4] - a[4]).slice(0, 1)
      const O = [], Pp = []
      tops.forEach(([x, z, , , h], i) => {
        O.push(x, h + 2, z)
        Pp.push((i % 2 ? 1 : -1) * (0.4 + 0.25 * i) + (x > 0 ? Math.PI : 0) * 0.3, 0.32 + 0.06 * (i % 3), 0.25 + 0.1 * (i % 2), 0.12 + 0.05 * i)
      })
      // two more, from far towers, aimed to cross just over his roaring head
      const far = list.filter(b => b[4] > 120 && Math.hypot(b[0] - GZ.x, b[1] - GZ.z) > 350).sort((a, b) => b[4] - a[4])
      ;[[far[0], V(GZ.x + 14, 142, GZ.z + 8)], [far[3] ?? far[1], V(GZ.x - 10, 150, GZ.z - 14)]].forEach(([b, T]) => {
        if (!b) return
        const dx = T.x - b[0], dy = T.y - b[4] - 2, dz = T.z - b[1]
        O.push(b[0], b[4] + 2, b[1])
        Pp.push(Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz)), 0.01, 0.15)
      })
      const g = new THREE.InstancedBufferGeometry()
      const cyl = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0)
      g.index = cyl.index
      g.setAttribute('position', cyl.attributes.position)
      g.setAttribute('aO', new THREE.InstancedBufferAttribute(new Float32Array(O), 3))
      g.setAttribute('aP', new THREE.InstancedBufferAttribute(new Float32Array(Pp), 4))
      g.instanceCount = O.length / 3
      laserU.uBase.value = tops.length
      const lasers = new THREE.Mesh(g, shader(LASER_V, LASER_F, laserU, { ...additive, side: THREE.DoubleSide }))
      lasers.frustumCulled = false
      scene.add(lasers)
    }
    await step()

    // ---- fire and smoke round his feet
    const bill = (frag, items, opts) => {
      const g = new THREE.InstancedBufferGeometry()
      const pl = new THREE.PlaneGeometry(1, 1)
      g.index = pl.index
      g.setAttribute('position', pl.attributes.position)
      g.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap(i => i.slice(0, 3))), 3))
      g.setAttribute('aSz', new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap(i => i.slice(3))), 4))
      g.instanceCount = items.length
      const m = new THREE.Mesh(g, shader(BILL_V, frag, {}, opts))
      m.frustumCulled = false
      return m
    }
    {
      let sd = 5
      const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647
      const flames = [], puffs = []
      fires.forEach((f, i) => {
        for (let k = 0; k < 3; k++) flames.push([f.x + (rnd() - 0.5) * 14, 0, f.z + (rnd() - 0.5) * 14, 10 + rnd() * 10, 14 + rnd() * 16, rnd(), 0])
        for (let k = 0; k < (mobile ? 3 : 5); k++) puffs.push([f.x + (rnd() - 0.5) * 10, 8, f.z + (rnd() - 0.5) * 10, 40 + rnd() * 30, 40 + rnd() * 30, rnd() + i, 0.035 + rnd() * 0.02])
      })
      // a few far columns of smoke over the city
      for (const [x, z] of [[-420, -260], [120, 60], [380, -80], [-260, 160]]) for (let k = 0; k < 4; k++) puffs.push([x + (rnd() - 0.5) * 20, 20, z + (rnd() - 0.5) * 20, 60 + rnd() * 40, 60 + rnd() * 40, rnd() + 9, 0.02 + rnd() * 0.01])
      const fire = bill(FIRE_F, flames, { ...additive })
      const smoke = bill(SMOKE_F, puffs, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })
      smoke.renderOrder = 2
      scene.add(fire, smoke)
    }
    await step()

    // ---- the creatures: an impostor box each, ray-marched
    const steps = mobile ? 72 : 112
    const marchSteps = { value: steps }, marchTaps = { value: 6 }
    const gU = {
      uSteps: marchSteps, uTaps: marchTaps, uLo: { value: V() }, uHi: { value: V() }, uSp: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) }, uSu: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) },
      uJ: { value: Array.from({ length: 15 }, () => V()) }, uTail: { value: new THREE.Vector4() }, uHd: { value: new THREE.Matrix3() }, uHg: { value: V() }, uJaw: { value: 0.8 }, uWave: { value: 0 }, uPlate: { value: 1 }, uArcT: { value: 200 },
    }
    const aU = { uSteps: marchSteps, uTaps: marchTaps, uLo: { value: V() }, uHi: { value: V() }, uAxA: { value: V() }, uAxB: { value: V() }, uAxU: { value: V(0, 0, 1) } }
    const creature = (decl, own) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), shader(BOX_V, `${HEAD}\nuniform mat4 projectionMatrix;\nuniform int uSteps, uTaps;\nuniform vec3 uLo, uHi;\nvarying vec3 vW;\n${SDF}\n${decl}\n${MARCH(steps)}`, own, { side: THREE.BackSide }))
      m.frustumCulled = false
      scene.add(m)
      return m
    }
    const godzilla = creature(GODZILLA, gU)
    await step()
    const axeMesh = creature(AXE, aU)
    // In the opening Godzilla fills the frame under the breath's glow: he is marched at half resolution into a target of
    // his own (made on first use) and laid back into the frame by a full-screen quad that writes his depth.
    let halfRT = null
    const quadU = { tC: { value: null }, tD: { value: null } }
    const halfQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: quadU,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: 'uniform sampler2D tC, tD; varying vec2 vUv; void main() { vec4 c = texture2D(tC, vUv); if (c.a < .5) discard; gl_FragDepth = texture2D(tD, vUv).r; gl_FragColor = vec4(c.rgb, 1.); }',
    }))
    halfQuad.frustumCulled = false
    scene.add(halfQuad)
    const clearCol = new THREE.Color()
    await step()

    // ---- the breath, its streaming sparks, the strike's sparks, the glows
    const beamU = { uA: { value: V() }, uB: { value: V(0, 0, -1) }, uOn: { value: 0 }, uR: { value: 3.2 } }
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 16, 1, true), shader(BOX_V, BEAM_F, beamU, { ...additive, side: THREE.BackSide }))
    beam.frustumCulled = false
    const pts = (n, vs, own) => {
      const g = new THREE.BufferGeometry()
      let sd = 3 + n
      const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3))
      g.setAttribute('aSeed', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 === 3 ? (vs === STREAM_V ? 160 + rnd() * 160 : 40 + rnd() * 110) : rnd())), 4))
      const m = new THREE.Points(g, shader(vs, POINT_F, own, additive))
      m.frustumCulled = false
      return m
    }
    const streamU = { uA: beamU.uA, uB: beamU.uB, uOn: { value: 0 }, uScale: { value: 400 } }
    const sparkU = { uC: { value: V() }, uDir: { value: V(1, 0, 0) }, uOn: { value: 0 }, uScale: { value: 400 } }
    const stream = pts(mobile ? 700 : 1600, STREAM_V, streamU)
    const sparks = pts(mobile ? 500 : 1200, SPARK_V, sparkU)
    const glow = (col) => {
      const u = { uCol: { value: new THREE.Color(...col) }, uK: { value: 0 }, uStreak: { value: 0 } }
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: u, vertexShader: GLOW_V, fragmentShader: GLOW_F, ...additive }))
      m.frustumCulled = false
      m.renderOrder = 5
      return { m, u }
    }
    const mouthGlow = glow([0.5, 0.9, 1.6]), hitGlow = glow([0.8, 1.1, 1.6]), axeGlow = glow([0.3, 0.8, 1.6]), haze = glow([0.3, 0.14, 0.42]), vapour = glow([0.5, 0.62, 0.75])
    scene.add(beam, stream, sparks, mouthGlow.m, hitGlow.m, axeGlow.m, haze.m, vapour.m)
    await step()

    // ---- his helipad: a deck with its circle and H, perimeter lights, a rail; his blob of shadow; lights for him
    const deckU = { uAv: { value: V().copy(AV) } }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(PAD.w - 4, 0.7, PAD.w - 4).translate(0, 0, 0), shader(
      'varying vec3 vW, vN; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normal; gl_Position = projectionMatrix * viewMatrix * w; }',
      /* glsl */ `${HEAD}
      uniform vec3 uAv;
      varying vec3 vW, vN;
      void main() {
        vec3 ro = cameraPosition, dv = vW - ro; float t = length(dv); vec3 rd = dv / t, n = normalize(vN);
        vec2 q = vW.xz - vec2(${PAD.x.toFixed(1)}, ${PAD.z.toFixed(1)});
        float px = t * uPx + .002;
        vec3 alb = vec3(.07, .07, .075) * (.75 + .5 * vn2(vW.xz * 1.3)) * (.85 + .3 * vn2(vW.xz * 9.));
        float r = length(q);
        // the circle, the H, the edge stripes: worn paint
        float paint = 1. - smoothstep(.35, .35 + px, abs(r - 11.));
        vec2 hq = abs(q);
        paint = max(paint, step(hq.x, 3.2) * step(hq.y, 4.6) * (step(2.2, hq.x) + step(hq.y, .5)));
        paint *= .6 + .4 * vn2(vW.xz * 4.);
        alb = mix(alb, vec3(.7, .66, .5), paint * step(.5, n.y));
        // his shadow: soft, under his feet
        float sh = 1. - .7 * exp(-dot(vW.xz - uAv.xz, vW.xz - uAv.xz) / .18);
        // the edge lights: green round the touchdown circle, white along the deck's edge
        vec3 em = vec3(0.);
        float a = atan(q.y, q.x) / 6.2832 * 24.;
        em += vec3(.3, 1.6, .5) * .7 * (1. - smoothstep(.05, .08 + px, length(vec2((fract(a) - .5) * 11. * 6.2832 / 24., r - 12.)))) * step(.5, n.y);
        vec2 eq = vec2(${((PAD.w - 4) / 2).toFixed(1)}) - hq;
        em += vec3(1.6, 1.5, 1.2) * .7 * (1. - smoothstep(.05, .08 + px, length(vec2(min(eq.x, eq.y) - .4, (fract((hq.x > hq.y ? q.y : q.x) / 4.) - .5) * 4.)))) * step(.5, n.y);
        vec3 L = skyLight(n) * 1.5 + moonLight(n) + beamLight(vW, n) + fireLight(vW, n) + pointGlow(vW, n, uAxe, BEAM, uAxeGlow * 1500.) + vec3(1.2, .3, .8) * .12;
        vec3 col = alb * L * sh + em;
        // wet: the breath and the neon in it
        vec3 rf = reflect(rd, n);
        vec3 ab = uBeamB - uBeamA; vec3 bp = uBeamA + ab * clamp(dot(vW - uBeamA, ab) / max(dot(ab, ab), 1.), 0., 1.) - vW;
        col += (BEAM * uBeamOn * pow(max(dot(rf, normalize(bp)), 0.), 40.) * 2. + vec3(.14, .06, .16) * .3) * (.3 + .7 * vn2(vW.xz * .7)) * step(.5, n.y);
        gl_FragColor = vec4(fogged(col, ro, rd, t), 1.);
      }`, deckU))
    deck.position.set(PAD.x, PAD.h + 0.35 - 0.35, PAD.z)
    // the rail round the roof, posts and a top tube, and some rooftop plant
    const railMat = new THREE.MeshStandardMaterial({ color: '#2a2d33', roughness: 0.5, metalness: 0.6 })
    const rails = new THREE.Group()
    {
      const L = PAD.w - 1
      for (let s = 0; s < 4; s++) {
        const a = (s * Math.PI) / 2
        const bar = new THREE.Mesh(new THREE.BoxGeometry(L, 0.06, 0.06), railMat)
        bar.position.set(Math.sin(a) * L / 2, 1.1, Math.cos(a) * L / 2)
        bar.rotation.y = a + Math.PI / 2
        rails.add(bar)
      }
      const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 1.1, 0.06).translate(0, 0.55, 0), railMat, 60)
      const m4 = new THREE.Matrix4()
      for (let i = 0; i < 60; i++) {
        const s = Math.floor(i / 15), k = ((i % 15) / 15 - 0.5) * L, a = (s * Math.PI) / 2
        posts.setMatrixAt(i, m4.makeTranslation(Math.sin(a) * L / 2 + Math.cos(a) * k, 0, Math.cos(a) * L / 2 - Math.sin(a) * k))
      }
      rails.add(posts)
      const unit = new THREE.Mesh(new THREE.BoxGeometry(3, 2.2, 5), new THREE.MeshStandardMaterial({ color: '#3b3f46', roughness: 0.7, metalness: 0.3 }))
      unit.position.set(13, 1.1, 13)
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 3.2, 16), unit.material)
      tank.position.set(-13, 1.6, 14)
      rails.add(unit, tank)
      rails.position.set(PAD.x, PAD.h, PAD.z)
    }
    scene.add(deck, rails)
    const hemi = new THREE.HemisphereLight(new THREE.Color(0.28, 0.38, 0.62), new THREE.Color(0.32, 0.14, 0.3), 0.75)
    const moonL = new THREE.DirectionalLight(new THREE.Color(0.55, 0.65, 0.95), 0.6)
    moonL.position.copy(MOON).multiplyScalar(50)
    const beamL = new THREE.PointLight(new THREE.Color(0.45, 0.85, 1.6), 0, 0, 0)
    const neonL = new THREE.PointLight(new THREE.Color(1.6, 0.3, 1.0), 22, 24, 2)
    neonL.position.set(AV.x - 6, AV.y + 2, AV.z + 5)
    const axeL = new THREE.PointLight(new THREE.Color(0.4, 0.85, 1.6), 0, 0, 0)
    const fillL = new THREE.PointLight(new THREE.Color(0.35, 0.6, 1.2), 1.2, 0, 0) // the plates' and the city's cool glow from the fight
    fillL.position.set(-60, 110, -60)
    scene.add(hemi, moonL, moonL.target, beamL, neonL, axeL, fillL)
    moonL.target.position.copy(AV)
    await step()

    // ---- him: his own head and clothes, posed by hand; the blast in his hair and shirt
    const B = {}, restB = [], restQ = []
    let you = null
    const wind = { uWindT: { value: 0 }, uWind: { value: V(0, 0, -1) }, uGust: { value: 0 } }
    try {
      const tr = await loads
      you = tr.make({ look: 'pbr' })
      you.root.traverse(o => {
        if (!o.isSkinnedMesh) return
        o.material.map = alohaLinear()
        const names = o.skeleton.bones.map(b => b.name)
        const idx = n => names.indexOf(n)
        const shirt = ['Spine02', 'Spine01', 'Spine', 'LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm'].map(idx)
        o.material.onBeforeCompile = sh => {
          Object.assign(sh.uniforms, wind)
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float uWindT, uGust; uniform vec3 uWind;')
            .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
              {
                float bi = skinIndex.x, bw = skinWeight.x;
                if (skinWeight.y > bw) { bw = skinWeight.y; bi = skinIndex.y; }
                if (skinWeight.z > bw) { bw = skinWeight.z; bi = skinIndex.z; }
                if (skinWeight.w > bw) bi = skinIndex.w;
                int b = int(bi + .5);
                // hair: the head's top and back; the shirt: the torso, its hem most, and the sleeves
                float hair = b == ${idx('Head')} ? smoothstep(1.6, 1.68, position.y) * (1. - smoothstep(.06, .11, position.z)) + smoothstep(.02, -.06, position.z) * smoothstep(1.5, 1.62, position.y) : 0.;
                float sh = (${shirt.map(i => `b == ${i}`).join(' || ')}) ? 1. : 0.;
                sh = max(sh, b == ${idx('Hips')} ? smoothstep(.9, 1., position.y) : 0.);
                sh *= .4 + .6 * smoothstep(1.3, .95, position.y);
                float ph = dot(position, vec3(23., 17., 29.));
                float flap = sin(uWindT * 19. + ph) * .5 + sin(uWindT * 31. + ph * 1.7) * .3 + .6;
                transformed += uWind * uGust * (min(hair, 1.) * .03 * (.7 + .5 * sin(uWindT * 23. + ph * 2.)) + sh * .014 * flap);
                transformed.y += uGust * min(hair, 1.) * .012 * sin(uWindT * 17. + ph);
              }`)
        }
        o.material.customProgramCacheKey = () => 'kong-wind'
      })
      for (const n of ['Hips', 'Spine01', 'Spine', 'neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot']) B[n] = you.bone(n)
      you.root.traverse(o => { if (o.isBone) { restB.push(o); restQ.push(o.quaternion.clone()) } })
      you.root.position.copy(AV)
      scene.add(you.root)
    } catch (e) {
      console.warn('kong: the traveller did not load', e)
      you = null
    }
    await step()

    // ---- posing him (as vault.js: rest pose, then bends and two-bone reaches to targets)
    const _pq = new THREE.Quaternion(), _qq = new THREE.Quaternion(), _qa = new THREE.Quaternion()
    const _A = V(), _B = V(), _C = V(), _D = V(), _P = V(), _E = V(), _T = V(), _w = V(), _x = V()
    const turn = (bone, q) => {
      bone.parent.getWorldQuaternion(_pq)
      _qa.copy(_pq).invert().multiply(q).multiply(_pq)
      bone.quaternion.premultiply(_qa)
      bone.updateMatrixWorld(true)
    }
    const bend = (bone, axis, angle) => turn(bone, _qq.setFromAxisAngle(axis, angle))
    const point = (bone, child, target) => {
      bone.getWorldPosition(_A)
      child.getWorldPosition(_B)
      _B.sub(_A).normalize()
      _T.copy(target).sub(_A).normalize()
      turn(bone, _qq.setFromUnitVectors(_B, _T))
    }
    const ik = (up, mid, end, target, pole) => {
      up.getWorldPosition(_A)
      mid.getWorldPosition(_B)
      end.getWorldPosition(_C)
      const a = _A.distanceTo(_B), b = _B.distanceTo(_C)
      _D.subVectors(target, _A)
      const d = clamp(_D.length(), Math.abs(a - b) + 1e-3, (a + b) * 0.998)
      _D.normalize()
      const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x))
      _P.subVectors(pole, _A)
      _P.addScaledVector(_D, -_P.dot(_D)).normalize()
      _E.copy(_A).addScaledVector(_D, x).addScaledVector(_P, h)
      point(up, mid, _E)
      _E.copy(_A).addScaledVector(_D, d)
      point(mid, end, _E)
    }
    const L = (v, x, y, z) => v.set(x, y, z).applyMatrix4(you.root.matrixWorld)
    const tL = V(), tR = V(), pL = V(), pR = V(), side = V(), fwd = V()

    const _m4 = new THREE.Matrix4(), _m3 = new THREE.Matrix3()
    const lo = V(), hi = V()
    const bounds = (pts, pad, n = pts.length) => {
      lo.set(1e9, 1e9, 1e9); hi.set(-1e9, -1e9, -1e9)
      for (let i = 0; i < n; i++) { lo.min(pts[i]); hi.max(pts[i]) }
      lo.subScalar(pad); hi.addScalar(pad)
    }
    const place = (mesh, own, hide) => {
      own.uLo.value.copy(lo); own.uHi.value.copy(hi)
      mesh.position.addVectors(lo, hi).multiplyScalar(0.5)
      mesh.scale.subVectors(hi, lo)
      if (hide) mesh.scale.setScalar(1e-4)
    }
    const size = new THREE.Vector2()
    const beamDir = V(), _y = V()

    // ---- Kong: the rigged mesh (public/cinema/kong/kong.glb: Meshy's humanoid rig, no finger or jaw bones), shell fur.
    // The jaw opens by a hinge in the vertex shader (bind space); the fingers wrap the haft after skinning (each hand's
    // vertices past the palm's crease are bent round the haft's axis); the fur is shells pushed out along the skinned
    // normal, combed by gravity (and the breath's push), cut into strands that thin toward their tips.
    const KB = {}, kRestB = [], kRestQ = [], kShells = []
    let kong = null, kongMesh = null, jawPivot = null, mouthC = null, snarlLip = null, saliva = []
    const kongU = {
      uJaw: { value: 0 }, uHinge: { value: V(0, 1.735, 0.1) }, uHand: { value: new THREE.Vector2() }, uHeadB: { value: V() },
      uGO: { value: [V(), V()] }, uGA: { value: [V(0, 1, 0), V(0, 1, 0)] }, uGF: { value: [V(0, 0, 1), V(0, 0, 1)] }, uGN: { value: [V(1, 0, 0), V(1, 0, 0)] },
      uGR: { value: 0.1 }, uCurl: { value: new THREE.Vector2() }, uComb: { value: V(0, -1, 0) }, uFurLen: { value: 0.028 }, uBack: { value: new THREE.Color() }, uFill: { value: new THREE.Color(0.1, 0.1, 0.13) }, uSnarl: { value: 0 },
    }
    const KONG_V = /* glsl */ `
      uniform float uJaw, uGR, uFurLen, uH, uSnarl; uniform vec3 uHinge, uComb, uHeadB; uniform vec2 uHand, uCurl;
      uniform vec3 uGO[2], uGA[2], uGF[2], uGN[2];
      attribute vec3 aKong; varying float vFur; varying vec2 vKong, vMouth; varying vec3 vBind; // aKong: fur, grey, bare face
      float boneW(float bi) {
        return (abs(skinIndex.x - bi) < .5 ? skinWeight.x : 0.) + (abs(skinIndex.y - bi) < .5 ? skinWeight.y : 0.)
             + (abs(skinIndex.z - bi) < .5 ? skinWeight.z : 0.) + (abs(skinIndex.w - bi) < .5 ? skinWeight.w : 0.);
      }`
    const KONG_JAW = /* glsl */ `
      {
        float wh = boneW(uHeadB.x) + boneW(uHeadB.y) + boneW(uHeadB.z);
        vec3 b0 = transformed;
        vBind = b0;
        // the snarl: the upper lip drawn up off the teeth, the brow pulled down and in, the nostrils flared
        float front = smoothstep(.2, .28, b0.z) * wh;
        float lip = front * smoothstep(uHinge.y - .002, uHinge.y + .008, b0.y) * (1. - smoothstep(uHinge.y + .014, uHinge.y + .045, b0.y)) * (1. - smoothstep(.07, .1, abs(b0.x)));
        transformed.y += uSnarl * .02 * lip;
        transformed.z -= uSnarl * .008 * lip;
        float brow = front * smoothstep(1.885, 1.905, b0.y) * (1. - smoothstep(1.94, 1.98, b0.y));
        transformed.y -= uSnarl * .012 * brow; transformed.z += uSnarl * .006 * brow; transformed.x *= 1. - uSnarl * .1 * brow;
        float nose = front * smoothstep(1.775, 1.79, b0.y) * (1. - smoothstep(1.83, 1.85, b0.y)) * smoothstep(.015, .04, abs(b0.x));
        transformed.x *= 1. + uSnarl * .18 * nose;
        float ky = smoothstep(uHinge.y + .004, uHinge.y - .014, b0.y), kx = 1. - smoothstep(.12, .19, abs(b0.x));
        float k = wh * ky * smoothstep(uHinge.z - .02, uHinge.z + .09, b0.z) * kx;
        vMouth = vec2(ky, wh * kx * smoothstep(.22, .26, b0.z) * (1. - smoothstep(.07, .1, abs(b0.x))));
        float a = uJaw * k, c = cos(a), sn = sin(a);
        vec3 r = transformed - uHinge;
        transformed = uHinge + vec3(r.x, c * r.y - sn * r.z, sn * r.y + c * r.z);
      }`
    const KONG_GRIP = /* glsl */ `
      for (int h = 0; h < 2; h++) {
        float w = boneW(h == 0 ? uHand.x : uHand.y) * (h == 0 ? uCurl.x : uCurl.y);
        if (w > .01) {
          vec3 r = transformed - uGO[h];
          float u = dot(r, uGF[h]);
          if (u > 0.) {
            float v = dot(r, uGN[h]), ta = dot(r, uGA[h]);
            float rr = max(-v, uGR * .62), ph = min(u / rr, 3.6); // round the haft at its own radius, never inside it
            vec3 bent = uGO[h] + uGA[h] * ta + rr * (sin(ph) * uGF[h] - cos(ph) * uGN[h]);
            transformed = mix(transformed, bent, min(w, 1.));
          }
        }
      }
      vFur = aKong.x; vKong = aKong.yz;
      #ifdef SHELL
      transformed += (normalize(objectNormal) * uH + uComb * uH * uH) * uFurLen * aKong.x;
      #endif`
    const WRINKLES = /* glsl */ `
      uniform float uSnarl; varying vec3 vBind; float gCrease;
      // the face's creases (bind space): across the nose's bridge and round the nostrils, deeper in the snarl; above the brow
      float wrinkles(vec3 b) {
        float face = smoothstep(.18, .24, b.z);
        float bridge = (1. - smoothstep(.035, .055, abs(b.x))) * smoothstep(1.8, 1.815, b.y) * (1. - smoothstep(1.865, 1.88, b.y));
        float wob = sin(b.x * 140. + b.y * 90.) * .6 + sin(b.x * 310. - b.y * 50.) * .3; // the creases wander, uneven
        float w = bridge * pow(abs(sin((b.y - 1.8) * 300. + b.x * 40. + wob)), 10.) * (.25 + .6 * uSnarl) * (.5 + .5 * sin(b.x * 90. + 1.3));
        float nr = length(vec2(abs(b.x) - .033, b.y - 1.79));
        w += smoothstep(.04, .02, nr) * smoothstep(.012, .02, nr) * pow(abs(sin(nr * 420. + wob)), 10.) * (.2 + .6 * uSnarl);
        float fore = smoothstep(1.94, 1.95, b.y) * (1. - smoothstep(1.99, 2.01, b.y)) * (1. - smoothstep(.07, .1, abs(b.x)));
        w += fore * pow(abs(sin(b.y * 380. + sin(b.x * 60.) * 1.5 + wob)), 10.) * .5;
        return w * face;
      }`
    const KONG_F = /* glsl */ `
      // his colour lifted toward a dark warm brown, greying on the back and arms
      diffuseColor.rgb = pow(diffuseColor.rgb, vec3(.8)) * vec3(1.8, 1.55, 1.38);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.36))) * 1.3, vKong.x * .55);
      // the face: charcoal-black leathery skin, its scars kept; creased by the snarl; darker round the deep-set eyes
      gCrease = wrinkles(vBind) * vKong.y;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.055, .05, .048) + diffuseColor.rgb * .25, vKong.y);
      diffuseColor.rgb *= 1. - .7 * gCrease;
      diffuseColor.rgb *= 1. - .6 * smoothstep(.034, .014, length(vec2(abs(vBind.x) - .05, vBind.y - 1.895))) * step(.17, vBind.z);
      #ifdef SHELL
      {
        // strands: a cell of the texture's space each, its own length; thinner toward the tip
        vec2 g = vMapUv * 1300., id = floor(g), f = fract(g) - .5;
        float r1 = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453), r2 = fract(sin(dot(id, vec2(39.35, 11.13))) * 24634.63);
        float len = .3 + .7 * r1;
        f += (vec2(r2, r1) - .5) * .35;
        if (vFur < .05 || uH > len * min(vFur, 1.3) || length(f) > .5 * (1. - uH / (len * min(vFur, 1.3)))) discard;
        diffuseColor.rgb *= mix(.4, 1.15, uH);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.34, .32, .3), .35 * uH * step(.86, r2));
      }
      #endif`
    const kongMaterial = (base, shell, h) => {
      const m = new THREE.MeshStandardMaterial({ map: base.map, normalMap: shell ? null : base.normalMap, roughnessMap: base.roughnessMap, roughness: 1, metalness: 0 })
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, kongU, { uH: { value: h } })
        const def = shell ? '#define SHELL\n' : ''
        sh.vertexShader = def + sh.vertexShader
          .replace('#include <common>', '#include <common>\n' + KONG_V)
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + KONG_JAW)
          .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n' + KONG_GRIP)
        sh.fragmentShader = def + sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uH, uJaw; uniform vec3 uBack, uFill; varying float vFur; varying vec2 vKong, vMouth;' + WRINKLES)
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            {
              // the creases as grooves: a bump from the screen-space derivatives of their depth
              vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
              float det = dot(sx, r1);
              vec2 dh = -clamp(vec2(dFdx(gCrease), dFdy(gCrease)), -.3, .3) * .03;
              normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2));
            }`)
          .replace('#include <opaque_fragment>', '// on him the grade is warmer and quieter: the skin stays dark\noutgoingLight = mix(vec3(dot(outgoingLight, vec3(.3, .59, .11))), outgoingLight, .72) * vec3(1.07, 1., .9);\n#include <opaque_fragment>')
          .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (uJaw > .1 && vMouth.y > .5 && vMouth.x > .12 && vMouth.x < .88) discard; // the skin stretched across the open mouth')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .4, vKong.y); // leathery: a sheen on the face')
          .replace('#include <map_fragment>', '#include <map_fragment>\n' + KONG_F)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            totalEmissiveRadiance += uBack * pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.) * ${shell ? 'uH * .8' : '.3'} * clamp(vFur + .25, 0., 1.);
            totalEmissiveRadiance += diffuseColor.rgb * uFill * (.7 + .3 * normal.y) * (1. - .7 * vKong.y); // a fill: the form reads, not only the silhouette (less on the face: the skin stays dark)`)
      }
      m.customProgramCacheKey = () => (shell ? 'kong-shell' : 'kong-body')
      return m
    }
    try {
      const gltf = await kongLoad
      const model = gltf.scene
      model.traverse(o => { if (o.isSkinnedMesh) kongMesh = o })
      const geo = kongMesh.geometry
      geo.computeBoundingBox()
      model.scale.setScalar(KONG_H / (geo.boundingBox.max.y - geo.boundingBox.min.y))
      kong = new THREE.Group()
      kong.add(model)
      kong.updateMatrixWorld(true)
      const names = kongMesh.skeleton.bones.map(b => b.name)
      for (const b of kongMesh.skeleton.bones) KB[b.name] = b
      model.traverse(o => { if (o.isBone) { kRestB.push(o); kRestQ.push(o.quaternion.clone()) } })
      for (const b of kongMesh.skeleton.bones) b.userData.rest = b.position.clone()
      kongU.uHand.value.set(names.indexOf('LeftHand'), names.indexOf('RightHand'))
      kongU.uHeadB.value.set(names.indexOf('Head'), names.indexOf('headfront'), names.indexOf('neck'))
      // each hand's bind frame: the way it points (on from the forearm) and its palm's normal (down, in the bind's T-pose)
      for (const side of ['Left', 'Right']) {
        const h = KB[side + 'Hand'], q = h.getWorldQuaternion(new THREE.Quaternion()).invert()
        const dir = h.getWorldPosition(V()).sub(KB[side + 'ForeArm'].getWorldPosition(V())).normalize().applyQuaternion(q)
        const palm = V(0, -1, 0).applyQuaternion(q)
        palm.addScaledVector(dir, -palm.dot(dir)).normalize()
        h.userData.dir = dir
        h.userData.palm = palm
      }
      await step()
      // fur or skin, per vertex, from where it is in the bind pose: bare face, chest, palms and soles; long on the arms and back
      {
        const P = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, fur = new Float32Array(P.count * 3)
        const ss2 = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k) }
        for (let i = 0; i < P.count; i++) {
          let bi = si.getX(i), bw = sw.getX(i)
          if (sw.getY(i) > bw) { bw = sw.getY(i); bi = si.getY(i) }
          if (sw.getZ(i) > bw) { bw = sw.getZ(i); bi = si.getZ(i) }
          if (sw.getW(i) > bw) bi = si.getW(i)
          const n = names[bi], x = P.getX(i), y = P.getY(i), z = P.getZ(i)
          let f = 1
          if (n === 'headfront') f = 0
          else if (n === 'Head') f = 1 - ss2(0.08, 0.16, z) * (1 - ss2(1.98, 2.05, y)) // the face bare, the crown and the back of the head furred
          else if (n === 'Spine' || n === 'Spine01' || n === 'Spine02') f = 1 - ss2(0.1, 0.2, z) * (1 - ss2(0.2, 0.3, Math.abs(x))) * ss2(1.33, 1.4, y) * (1 - ss2(1.66, 1.72, y)) // the chest's bare pectorals
          else if (n.endsWith('Hand')) f = 0.15
          else if (n.endsWith('Foot') || n.endsWith('ToeBase')) f = y < 0.04 ? 0 : 0.2
          if (n.endsWith('Arm') || n.endsWith('Shoulder')) f *= 1.3 // long hair on the arms
          if (z < -0.12 && n.startsWith('Spine')) f *= 1.15
          const grey = (n.startsWith('Spine') && z < -0.05 ? ss2(-0.05, -0.2, z) : 0) + (n.endsWith('Arm') || n.endsWith('Shoulder') ? 0.6 : 0)
          const face = n === 'headfront' || (n === 'Head' && z > 0.12 && y < 2.0) ? 1 : 0
          fur[i * 3] = f; fur[i * 3 + 1] = Math.min(grey, 1); fur[i * 3 + 2] = face
        }
        geo.setAttribute('aKong', new THREE.BufferAttribute(fur, 3))
      }
      const base = kongMesh.material
      // maps within the budget: the colour at 2048 (1024 on a phone), the normal and roughness maps at 1024
      if (mobile) base.normalMap = null // a phone: no normal map
      for (const [tex, size] of [[base.map, 1024], [base.normalMap, 1024], [base.roughnessMap, 1024]]) {
        if (!tex?.image || tex.image.width <= size) continue
        const c = document.createElement('canvas')
        c.width = c.height = size
        c.getContext('2d').drawImage(tex.image, 0, 0, size, size)
        tex.image = c
        tex.needsUpdate = true
        await step()
      }
      kongMesh.material = kongMaterial(base, false, 0)
      kongMesh.frustumCulled = false
      const shells = mobile ? 2 : 5
      // the shells draw a 20k-triangle simplification of his index over the same vertices (the body keeps all 60k)
      const idx = await shellIdx
      let sgeo = geo
      if (idx) {
        sgeo = new THREE.BufferGeometry()
        for (const [k, a] of Object.entries(geo.attributes)) sgeo.setAttribute(k, a)
        sgeo.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1))
      }
      for (let i = 1; i <= shells; i++) {
        const sh = new THREE.SkinnedMesh(sgeo, kongMaterial(base, true, i / shells))
        kShells.push(sh)
        sh.bind(kongMesh.skeleton, kongMesh.bindMatrix)
        sh.frustumCulled = false
        kongMesh.parent.add(sh)
      }
      {
        // At load his group is at the origin with the model scaled, so the bind pose's mesh coordinates times the scale
        // are world coordinates: everything is placed there, then attached to the head (or to the jaw's pivot on it).
        const sc = KONG_H / (geo.boundingBox.max.y - geo.boundingBox.min.y)
        const mm = (x, y, z) => V(x * sc, y * sc, z * sc)
        const HY = 1.735, HZ = 0.1 // the jaw's hinge (see uHinge)
        let sd = 17
        const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647
        // a colour per vertex from its mesh-space position (unscaled)
        const tint = (g, f) => {
          const P = g.attributes.position, c = new Float32Array(P.count * 3)
          for (let i = 0; i < P.count; i++) c.set(f(P.getX(i) / sc, P.getY(i) / sc, P.getZ(i) / sc), i * 3)
          g.setAttribute('color', new THREE.BufferAttribute(c, 3))
          return g
        }
        const mix3 = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k)
        const sm = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k) }
        // the cavity: seen from inside (its back faces), deep maroon at the lips falling to black toward the throat,
        // the palate ridged
        const cg = new THREE.SphereGeometry(1, 28, 20).scale(0.082 * sc, 0.095 * sc, 0.1 * sc) // deep: the open jaw swings past its floor
        {
          const P = cg.attributes.position
          for (let i = 0; i < P.count; i++) {
            const y = P.getY(i) / sc, z = P.getZ(i) / sc
            if (y > 0.04 && z > -0.03 && z < 0.08) P.setY(i, (y - 0.0035 * Math.max(Math.sin((z + 0.03) * 260), 0)) * sc)
          }
          cg.translate(0, (HY - 0.03) * sc, 0.225 * sc)
        }
        const cavity = new THREE.Mesh(tint(cg, (x, y, z) => mix3([0.006, 0.0015, 0.002], [0.11, 0.028, 0.03], sm(0.1, 0.28, z))), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })) // in its own shadow: unlit, no neon cast
        // teeth, each its own: peg incisors, long curved canines (the upper longest), worn molars; uneven, one chipped;
        // ivory darkening to the root, sunk into the gum at different depths; wet
        const toothMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16 })
        const row = (y, r, dir, upperRow) => {
          const parts = []
          const tooth = (th, len, rad, tip, curve, chip = false) => {
            len *= (0.85 + 0.3 * rnd()) * (chip ? 0.5 : 1)
            const g = new THREE.CylinderGeometry(rad * (chip ? 0.9 : tip) * sc, rad * sc, len * sc, 10, 6)
            const P = g.attributes.position
            for (let i = 0; i < P.count; i++) {
              const k = P.getY(i) / (len * sc) + 0.5
              P.setZ(i, P.getZ(i) - curve * len * k * k * sc)
            }
            tint(g, (x, yy) => mix3([0.3, 0.21, 0.12], [0.74, 0.65, 0.46], sm(0.1, 0.5, yy / len + 0.5)).map(c => c * (0.88 + 0.12 * rnd())))
            g.translate(0, (len / 2 - 0.002 - 0.005 * rnd()) * sc, 0)
            if (dir < 0) g.rotateX(Math.PI)
            g.rotateZ((rnd() - 0.5) * 0.18).rotateY(th + (rnd() - 0.5) * 0.12)
            g.translate(r * Math.sin(th) * sc, y * sc, (0.247 + r * 1.05 * Math.cos(th)) * sc)
            parts.push(g)
          }
          const L = upperRow ? 1 : 0.8
          for (const [i, th] of [-0.36, -0.12, 0.12, 0.36].entries()) tooth(th, 0.016 * L, 0.0075, 0.75, 0.05, upperRow && i === 1) // incisors (one chipped)
          for (const sd2 of [-1, 1]) {
            tooth(sd2 * (upperRow ? 0.72 : 0.8), (upperRow ? 0.055 : 0.036), 0.012, 0.07, 0.28) // canines
            tooth(sd2 * 0.97, 0.015 * L, 0.0085, 0.6, 0.05)                                   // a premolar
            tooth(sd2 * 1.14, 0.011, 0.0098, 0.9, 0); tooth(sd2 * 1.3, 0.01, 0.0098, 0.92, 0)   // worn molars
          }
          return new THREE.Mesh(mergeGeometries(parts), toothMat)
        }
        // the gums: dark pink-grey with black pigment, and the lips: thick, dark, leathery rolls round the opening
        const arc = (y, r, a0, a1, z0 = 0.247) => new THREE.CatmullRomCurve3(Array.from({ length: 11 }, (_, i) => {
          const th = a0 + ((a1 - a0) * i) / 10
          return mm(r * Math.sin(th), y, z0 + r * 1.05 * Math.cos(th))
        }))
        const gumMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 })
        const gum = (y, r) => new THREE.Mesh(tint(new THREE.TubeGeometry(arc(y, r, -1.45, 1.45), 30, 0.008 * sc, 8), (x, yy, z) =>
          Math.sin(x * 310 + z * 90) * Math.sin(z * 240 - x * 70) > 0.35 ? [0.03, 0.02, 0.02] : [0.2, 0.11, 0.12]), gumMat)
        const lipMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.028, 0.025, 0.024), roughness: 0.48 })
        const lip = (y, r, rad) => new THREE.Mesh(new THREE.TubeGeometry(arc(y, r, -1.3, 1.3), 30, rad * sc, 10), lipMat)
        const upper = new THREE.Group()
        const palate = new THREE.Object3D() // the mouth's front, for the vapour
        palate.position.copy(mm(0, HY, 0.33))
        upper.add(palate)
        const upLip = lip(HY + 0.014, 0.084, 0.012)
        upper.add(cavity, row(HY + 0.004, 0.071, -1, true), gum(HY + 0.006, 0.073), upLip)
        const eyeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.05, 0.026, 0.011), roughness: 0.02 })
        for (const x of [-0.05, 0.05]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0125 * sc, 16, 12), eyeMat); eye.position.copy(mm(x, 1.895, 0.225)); upper.add(eye) }
        // the saliva's anchors, on the upper and the lower jaw
        const anchorsU = [mm(-0.034, HY + 0.008, 0.302), mm(0.038, HY + 0.008, 0.298)].map(v => { const o = new THREE.Object3D(); o.position.copy(v); upper.add(o); return o })
        kong.add(upper)
        KB.Head.attach(upper)
        // the upper lip rides up with the snarl: its way up, in the head's frame
        upLip.userData.rest = upLip.position.clone()
        upLip.userData.up = V(0, 1, 0).applyQuaternion(upper.getWorldQuaternion(new THREE.Quaternion()).invert()).multiplyScalar(0.016 * sc / upper.getWorldScale(V()).x)
        snarlLip = upLip
        const pivot = new THREE.Object3D()
        pivot.position.copy(mm(0, HY, HZ))
        kong.add(pivot)
        const tg = new THREE.SphereGeometry(1, 20, 12).scale(0.04 * sc, 0.009 * sc, 0.056 * sc).translate(0, (HY - 0.02) * sc, 0.235 * sc)
        const lowerParts = [new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ color: new THREE.Color(0.2, 0.055, 0.06), roughness: 0.32 })), row(HY - 0.004, 0.066, 1, false), gum(HY - 0.006, 0.068), lip(HY - 0.013, 0.08, 0.013)]
        for (const m of lowerParts) { m.position.sub(pivot.position); pivot.add(m) }
        const anchorsL = [mm(-0.03, HY - 0.01, 0.292), mm(0.034, HY - 0.01, 0.29)].map(v => { const o = new THREE.Object3D(); o.position.copy(v).sub(pivot.position); pivot.add(o); return o })
        KB.Head.attach(pivot)
        pivot.userData.rest = pivot.quaternion.clone()
        jawPivot = pivot
        // two strands of saliva between the jaws, catching the light
        const salivaMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.5, 0.52, 0.56), roughness: 0.04, transparent: true, opacity: 0.6 })
        saliva = anchorsU.map((u, i) => {
          const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0011 * sc, 0.0018 * sc, 1, 6).translate(0, 0.5, 0), salivaMat)
          m.userData.a = u
          m.userData.b = anchorsL[i]
          m.frustumCulled = false
          scene.add(m)
          return m
        })
        mouthC = palate
      }
      scene.add(kong)
    } catch (e) {
      console.warn('kong: the Kong mesh did not load', e)
      kong = null
    }
    await step()
    // his lights: the breath's nearest point, the charged axe, a magenta sign's spot off his left side
    const kBeamL = new THREE.PointLight(new THREE.Color(0.45, 0.85, 1.6), 0, 0, 2)
    const kAxeL = new THREE.PointLight(new THREE.Color(0.4, 0.85, 1.6), 0, 0, 2)
    const kKick = new THREE.SpotLight(new THREE.Color(1.5, 0.3, 1.0), 0, 0, 0.3, 0.6, 0)
    const kKey = new THREE.SpotLight(new THREE.Color(0.62, 0.72, 1.0), 0, 0, 0.3, 0.7, 0) // the moon and the lit towers on his front
    scene.add(kBeamL, kAxeL, kKick, kKick.target, kKey, kKey.target)
    const kq = new THREE.Quaternion(), kM = new THREE.Matrix4(), kM2 = new THREE.Matrix4(), kInv = new THREE.Matrix4()
    const kf = V(), kn = V(), kw = V(), kg = V(), ksh = V(), kpole = V(), kt = V(), kd = V()
    const PALM = 0.42 * 0.375 * KONG_H / 2.2, GRIP_R = HAFT_R + 2.3 // the crease's distance from the wrist; the haft's axis from the hand's bone
    // the world rotation taking a hand's bind frame (its pointing, its palm) to (f, n)
    const orientHand = (b, f, n) => {
      const dl = b.userData.dir, pl = b.userData.palm
      kM.makeBasis(dl, pl, kt.crossVectors(dl, pl))
      kM2.makeBasis(f, n, kd.crossVectors(f, n)).multiply(kM.transpose())
      kq.setFromRotationMatrix(kM2)
      b.parent.getWorldQuaternion(_pq)
      b.quaternion.copy(_pq).invert().multiply(kq)
      b.updateMatrixWorld(true)
    }
    // a hand on the haft at G: fingers across it (away from the shoulder), the palm against it; returns the wrist
    const gripFrame = (G, sh, right, f, n, wrist) => {
      f.subVectors(G, sh).addScaledVector(S.kAxD, -_x.subVectors(G, sh).dot(S.kAxD)).normalize()
      n.crossVectors(S.kAxD, f).multiplyScalar(right ? 1 : -1).normalize()
      return wrist.copy(G).addScaledVector(n, -GRIP_R).addScaledVector(f, -PALM)
    }
    const elbowPole = (sh, G, sideSign, out) => {
      const raise = clamp((G.y - sh.y) / 12, 0, 1)
      return out.copy(sh).addScaledVector(S.kS, 12 * sideSign).addScaledVector(UP, -10 + 10 * raise).addScaledVector(S.kF, -5 + 13 * raise)
    }
    const fR = V(), nR = V(), fL = V(), nL = V(), gL = V()
    const poseKong = (p, t, still) => {
      for (let i = 0; i < kRestB.length; i++) kRestB[i].quaternion.copy(kRestQ[i])
      for (const b of kongMesh.skeleton.bones) b.position.copy(b.userData.rest)
      kong.position.copy(S.root)
      kong.rotation.set(0, Math.atan2(S.kF.x, S.kF.z), 0)
      kong.updateMatrixWorld(true)
      // the pelvis, then the spine aimed at the neck's base, hunched; the head at its look
      KB.Hips.position.copy(KB.Hips.parent.worldToLocal(kt.copy(S.k[0])))
      KB.Hips.updateMatrixWorld(true)
      point(KB.Spine02, KB.neck, S.k[2])
      bend(KB.Spine, S.kS, 0.22)
      KB.Head.getWorldPosition(kt)
      point(KB.Head, KB.headfront, kd.copy(kt).addScaledVector(S.kHF, 30))
      // the legs: ankles over the feet, knees to their poles; the feet flat (hanging, the toes down)
      const hang = ss(0.585, 0.63, p) * (1 - ss(0.76, 0.79, p))
      for (const [sd, foot, knee] of [['Left', S.k[14], S.k[12]], ['Right', S.k[15], S.k[13]]]) {
        kw.copy(foot).addScaledVector(UP, 5.85)
        ik(KB[sd + 'UpLeg'], KB[sd + 'Leg'], KB[sd + 'Foot'], kw, knee)
        KB[sd + 'Foot'].getWorldPosition(kw)
        point(KB[sd + 'Foot'], KB[sd + 'ToeBase'], kt.copy(kw).addScaledVector(S.kF, lerp(2.5, 0.8, hang)).addScaledVector(UP, lerp(-4.8, -5.4, hang)))
      }
      // the right hand round the haft at its grip; the axe follows where the hand actually is; then the left onto it
      KB.RightArm.getWorldPosition(ksh)
      gripFrame(S.k[9], ksh, true, fR, nR, kw)
      ik(KB.RightArm, KB.RightForeArm, KB.RightHand, kw, elbowPole(ksh, S.k[9], -1, kpole))
      orientHand(KB.RightHand, fR, nR)
      KB.RightHand.getWorldPosition(kg).addScaledVector(fR, PALM).addScaledVector(nR, GRIP_R)
      kd.subVectors(kg, S.k[9])
      S.axA.add(kd); S.axB.add(kd); S.contact.add(kd); S.k[9].copy(kg)
      KB.LeftArm.getWorldPosition(ksh)
      const free = S.kFree
      gL.copy(S.k[8]).addScaledVector(kd, 1 - free)
      if (free < 0.5) {
        gripFrame(gL, ksh, false, fL, nL, kw)
        ik(KB.LeftArm, KB.LeftForeArm, KB.LeftHand, kw, elbowPole(ksh, gL, 1, kpole))
        orientHand(KB.LeftHand, fL, nL)
        KB.LeftHand.getWorldPosition(kt).addScaledVector(fL, PALM).addScaledVector(nL, GRIP_R)
        gL.copy(kt)
      } else ik(KB.LeftArm, KB.LeftForeArm, KB.LeftHand, gL, elbowPole(ksh, gL, 1, kpole))
      // the grips, in the mesh's own space, for the fingers' wrap
      kongMesh.updateMatrixWorld(true)
      kInv.copy(kongMesh.matrixWorld).invert()
      const sc = KONG_H / 2.2
      const U2 = kongU
      U2.uGR.value = GRIP_R / sc
      const set = (i, G, f, n) => {
        U2.uGO.value[i].copy(G).applyMatrix4(kInv)
        U2.uGA.value[i].copy(S.kAxD).transformDirection(kInv)
        U2.uGF.value[i].copy(f).transformDirection(kInv)
        U2.uGN.value[i].copy(n).transformDirection(kInv)
      }
      set(1, S.k[9], fR, nR)
      if (free < 0.5) set(0, gL, fL, nL)
      U2.uCurl.value.set(free < 0.5 ? 1 : 0.15, 1)
      U2.uJaw.value = S.kJaw
      U2.uSnarl.value = clamp((S.kJaw - 0.3) / 0.4, 0, 1)
      if (snarlLip) snarlLip.position.copy(snarlLip.userData.rest).addScaledVector(snarlLip.userData.up, U2.uSnarl.value)
      for (const m of saliva) {
        m.userData.a.getWorldPosition(kt)
        m.userData.b.getWorldPosition(kd)
        kd.sub(kt)
        const len = kd.length()
        m.position.copy(kt)
        m.quaternion.setFromUnitVectors(UP, kd.multiplyScalar(1 / Math.max(len, 1e-3)))
        m.scale.set(1, U2.uJaw.value > 0.3 ? len : 1e-4, 1)
      }
      if (jawPivot) { jawPivot.quaternion.copy(jawPivot.userData.rest).multiply(kq.setFromAxisAngle(_y.set(1, 0, 0), S.kJaw)); jawPivot.updateMatrixWorld(true) }
      // the fur's comb: gravity, and the breath's push while he is lifted on it
      kt.set(0, -1, 0).multiplyScalar(0.6)
      if (S.beamOn) kt.addScaledVector(kd.subVectors(S.contact, S.mouth).normalize(), 0.9 * ss(0.4, 0.45, p))
      U2.uComb.value.copy(kt).transformDirection(kInv).multiplyScalar(kt.length())
    }

    run = (state, t, aspect) => {
      const p = state.p ?? 0, still = !!state.still, portrait = !!state.portrait
      const tt = still ? 0 : t
      camera.aspect = aspect
      solve(p, tt, still)
      const shot = aim(p, portrait, t, still)
      renderer.getDrawingBufferSize(size)
      const pxA = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / Math.max(size.y, 1)
      U.uPx.value = pxA
      U.uTime.value = t
      U.uBeamOn.value = S.beamOn * (still ? 1 : 0.92 + 0.08 * Math.sin(t * 37) * Math.sin(t * 23)) * (1 + 0.6 * (1 - ss(0.38, 0.42, p)))
      U.uCharge.value = Math.max(S.charge, 0)
      U.uAxeGlow.value = S.axeGlow
      laserU.uExtra.value = 1 - ss(0.24, 0.26, p)
      U.uBeamA.value.copy(S.beamA)
      U.uBeamB.value.copy(S.beamB)
      U.uMouth.value.copy(S.mouth)
      U.uAxe.value.copy(S.contact)
      const hidden = (state.cover ?? 0) > 0.985
      // under a cover the frame is mostly hidden, and in the throat every ray ends close: march short
      marchSteps.value = (state.cover ?? 0) > 0.3 || p < 0.1 ? 40 : shot === 0 ? Math.min(steps, 64) : steps
      marchTaps.value = p < 0.25 ? 4 : 6 // in the glow of the opening, no occlusion taps

      // Godzilla's uniforms: the dorsal line from behind his skull to the tail tip
      const g = S.g
      const sp = gU.uSp.value, su = gU.uSu.value
      const chain = [_y.copy(S.hinge).addScaledVector(S.gF, -1.5).addScaledVector(S.gU, 1.2), g[3], g[2], g[1], g[0], g[20], g[21], g[22], g[23], g[24], g[25], g[26]]
      let arc = 0
      for (let i = 0; i < 12; i++) {
        sp[i].set(chain[i].x, chain[i].y, chain[i].z, G_RAD[i])
        if (i < 11) {
          // the back's "up": the world's up with his front taken out, so a raised neck's back faces his tail
          beamDir.subVectors(chain[i + 1], chain[i]).normalize()
          _x.copy(UP).addScaledVector(GF, -0.8).addScaledVector(beamDir, -0)
          _x.addScaledVector(beamDir, -_x.dot(beamDir)).normalize()
          su[i].set(_x.x, _x.y, _x.z, arc)
          arc += chain[i].distanceTo(chain[i + 1])
        } else su[i].copy(su[i - 1]).setW(arc)
      }
      gU.uArcT.value = arc
      { // the tail's bounding sphere (its plates included)
        _x.set(0, 0, 0)
        for (let i = 5; i < 12; i++) _x.add(chain[i])
        _x.multiplyScalar(1 / 7)
        let r = 0
        for (let i = 5; i < 12; i++) r = Math.max(r, _x.distanceTo(chain[i]) + G_RAD[i])
        gU.uTail.value.set(_x.x, _x.y, _x.z, r + 16)
      }
      const J = gU.uJ.value
      J[0].copy(g[5])
      for (let s = 0; s < 2; s++) {
        J[1 + s].copy(g[6 + s]); J[3 + s].copy(g[8 + s]); J[5 + s].copy(g[10 + s]); J[7 + s].copy(g[12 + s])
        J[9 + s].copy(g[14 + s]); J[11 + s].copy(g[16 + s]); J[13 + s].copy(g[18 + s])
      }
      _m4.makeBasis(S.gS, S.gU, S.gF)
      gU.uHd.value.setFromMatrix4(_m4)
      gU.uHg.value.copy(S.hinge)
      gU.uJaw.value = S.jaw
      gU.uWave.value = S.wave
      gU.uPlate.value = Math.max(S.plate, 0)
      bounds(g, 30)
      lo.min(_x.copy(S.head).subScalar(22)); hi.max(_x.copy(S.head).addScalar(22))
      // in the mouth only the jaws and the throat are seen: march the head's box alone
      if (shot === 0 && p < 0.085) { lo.copy(S.head).subScalar(17); hi.copy(S.head).addScalar(17) }
      place(godzilla, gU, hidden)
      const half = shot === 0 && !hidden
      halfQuad.visible = half
      godzilla.visible = !half
      if (half) {
        const div = p < 0.1 ? 3 : 2 // a third in the throat's glow, a half over him
        const w = Math.max(1, Math.floor(size.x / div)), h = Math.max(1, Math.floor(size.y / div))
        if (!halfRT || halfRT.width !== w || halfRT.height !== h) {
          halfRT?.dispose()
          halfRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(w, h) })
        }
        const prev = renderer.getRenderTarget(), pa = renderer.getClearAlpha()
        renderer.getClearColor(clearCol)
        renderer.setRenderTarget(halfRT)
        renderer.setClearColor(0x000000, 0)
        renderer.clear(true, true, false) // (the post leaves autoClear off)
        godzilla.visible = true
        camera.updateMatrixWorld()
        U.uPx.value = pxA * div
        renderer.render(godzilla, camera)
        U.uPx.value = pxA
        godzilla.visible = false
        renderer.setRenderTarget(prev)
        renderer.setClearColor(clearCol, pa)
        quadU.tC.value = halfRT.texture
        quadU.tD.value = halfRT.depthTexture
      }

      // Kong: posed on the mesh, the axe in his hands (where they actually are); the breath's far end follows it
      if (kong) {
        poseKong(p, t, still)
        // the fur's shells thin out with distance: all of them only on the near shots (never fewer than two)
        const kd2 = camera.position.distanceTo(S.k[1]) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / 0.36
        const nShell = Math.max(2, Math.round(kShells.length * (1 - ss(160, 420, kd2))))
        kShells.forEach((m, i) => { m.visible = i < nShell })
      }
      aU.uAxA.value.copy(S.axA); aU.uAxB.value.copy(S.axB); aU.uAxU.value.copy(S.axU)
      lo.copy(S.axA).min(S.axB).subScalar(16 * AXS); hi.copy(S.axA).max(S.axB).addScalar(16 * AXS)
      place(axeMesh, aU, hidden)
      S.beamA.copy(S.mouth).lerp(S.contact, ss(0.745, 0.765, p))
      S.beamB.copy(S.mouth).lerp(S.contact, ss(0.38, 0.395, p))
      U.uBeamA.value.copy(S.beamA); U.uBeamB.value.copy(S.beamB); U.uAxe.value.copy(S.contact)
      {
        // his lights and the glow through his fur's tips
        const on0 = U.uBeamOn.value
        const ab = kt.subVectors(S.beamB, S.beamA), l2 = Math.max(ab.lengthSq(), 1)
        kBeamL.position.copy(S.beamA).addScaledVector(ab, clamp(kd.subVectors(S.k[1], S.beamA).dot(ab) / l2, 0, 1))
        kBeamL.intensity = on0 * 900
        kAxeL.position.copy(S.contact)
        kAxeL.intensity = S.axeGlow * (1 - on0) * 1400
        const end = ss(0.8, 0.86, p)
        kKick.position.copy(S.k[1]).addScaledVector(S.kS, 200).addScaledVector(S.kF, 90).addScaledVector(UP, 40)
        kKick.target.position.copy(S.k[1])
        kKick.intensity = 0.8 + 1.6 * end
        const face = shot === 8
        kongU.uFurLen.value = face ? 0.016 : 0.028
        hemi.intensity = face ? 0.35 : 0.75
        kKey.color.setRGB(face ? 1 : 0.62, face ? 0.86 : 0.72, face ? 0.72 : 1)
        if (face) { // the close-ups: a rim from behind him, the axe's light strong from above and in front
          kKick.position.subVectors(S.k[3], camera.position).setY(0).normalize().multiplyScalar(220).add(S.k[3]).addScaledVector(UP, 70)
          kKick.target.position.copy(S.k[3])
          kKick.intensity = 0.7
          kAxeL.intensity = Math.max(kAxeL.intensity, 2600 * S.axeGlow) + on0 * 600
        }
        vapour.u.uK.value = 0
        if (face && mouthC) {
          mouthC.getWorldPosition(vapour.m.position).addScaledVector(S.kHF, 7)
          vapour.m.scale.setScalar(22)
          vapour.u.uK.value = 0.045 * clamp((S.kJaw - 0.45) / 0.3, 0, 1) * (0.7 + 0.3 * Math.sin(t * 9))
        }
        kKey.position.subVectors(camera.position, S.k[3]).setY(0).normalize().add(S.kF).normalize().multiplyScalar(220).add(S.k[3]).addScaledVector(UP, face ? 110 : 150)
        kKey.target.position.copy(S.k[3]).addScaledVector(UP, face ? -4 : -12)
        kKey.intensity = face ? 5 : 5.5
        const kb = on0 * 1.1 + S.axeGlow * (1 - on0) * 0.9, km = (0.4 + end) * (shot === 8 ? 0 : 1)
        kongU.uBack.value.setRGB(0.45 * kb + 0.35 * km + 0.06, 0.85 * kb + 0.08 * km + 0.08, 1.6 * kb + 0.25 * km + 0.13)
      }

      // the breath
      const on = U.uBeamOn.value
      beamU.uA.value.copy(S.beamA); beamU.uB.value.copy(S.beamB)
      beamU.uOn.value = on
      const len = S.beamA.distanceTo(S.beamB)
      if (on > 0 && len > 0.5) {
        beam.position.addVectors(S.beamA, S.beamB).multiplyScalar(0.5)
        beamDir.subVectors(S.beamB, S.beamA).normalize()
        beam.quaternion.setFromUnitVectors(UP, beamDir)
        beam.scale.set(18, len + 40, 18)
      } else beam.scale.setScalar(1e-4)
      const scale = size.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
      streamU.uOn.value = on
      streamU.uScale.value = scale
      sparkU.uOn.value = on * ss(0.39, 0.4, p)
      sparkU.uScale.value = scale * 0.8
      sparkU.uC.value.copy(S.contact)
      sparkU.uDir.value.copy(beamDir.subVectors(S.contact, S.mouth).normalize())
      // the glows: the mouth (charging and firing), the strike, the charged axe
      mouthGlow.m.position.copy(S.mouth).addScaledVector(S.gF, 3)
      mouthGlow.m.scale.setScalar(60 + 50 * on)
      mouthGlow.u.uK.value = (Math.max(S.charge, 0) * 0.5 + on * 0.6) * ss(8, 40, camera.position.distanceTo(S.mouth))
      mouthGlow.u.uStreak.value = on
      hitGlow.m.position.copy(S.contact).addScaledVector(beamDir, -4)
      hitGlow.m.scale.setScalar(80)
      hitGlow.u.uK.value = on * ss(0.39, 0.396, p) * 1.2
      hitGlow.u.uStreak.value = 1
      axeGlow.m.position.copy(S.contact)
      axeGlow.m.scale.setScalar(50)
      axeGlow.u.uK.value = S.axeGlow * (1 - on) * 0.5
      haze.m.position.subVectors(S.k[1], camera.position).normalize().multiplyScalar(60).add(S.k[1])
      haze.m.scale.setScalar(260)
      haze.u.uK.value = (shot === 2 || shot === 5 || shot === 6 ? 0.3 : 0) + 0.55 * ss(0.8, 0.86, p)

      // the lights on him: the beam's nearest point, the charged axe
      if (you) {
        const ab = beamDir.subVectors(S.beamB, S.beamA), l2 = Math.max(ab.lengthSq(), 1)
        const h = clamp(_x.subVectors(AV, S.beamA).dot(ab) / l2, 0, 1)
        beamL.position.copy(S.beamA).addScaledVector(ab, h)
        const r2 = beamL.position.distanceToSquared(AV)
        beamL.intensity = on * (2.6 + 5200 / (r2 + 900)) // brighter than its distance gives: the frame's key on him
        axeL.position.copy(S.contact)
        axeL.intensity = S.axeGlow * (1 - on) * 1200 / (S.contact.distanceToSquared(AV) + 100) * 2
      }

      // ---- him
      if (you) {
        for (let i = 0; i < restB.length; i++) restB[i].quaternion.copy(restQ[i])
        const f = towardFight()
        you.root.rotation.set(0, Math.atan2(f.x, f.z) + 0.25, 0)
        const blast = ss(0.38, 0.42, p) * (1 - ss(0.76, 0.8, p))
        const shield = ss(0.4, 0.46, p) * (1 - ss(0.76, 0.84, p))
        you.root.position.copy(AV)
        you.root.position.y -= 0.03 + 0.03 * blast
        you.root.updateMatrixWorld(true)
        side.set(1, 0, 0).transformDirection(you.root.matrixWorld)
        fwd.set(0, 0, 1).transformDirection(you.root.matrixWorld)
        const br = still ? 0 : Math.sin(t * 1.6) * 0.01
        // leaning into the blast, the head turned toward the strike
        bend(B.Spine01, side, 0.05 + 0.1 * blast + br)
        const lookAt = _x.copy(p < 0.31 ? S.head : S.contact)
        const dl = lookAt.sub(B.Head.getWorldPosition(_w)).normalize()
        const yaw = Math.atan2(dl.dot(side), dl.dot(fwd))
        bend(B.neck, UP, clamp(yaw, -0.9, 0.9) * 0.45)
        bend(B.Head, UP, clamp(yaw, -0.9, 0.9) * 0.45)
        bend(B.Head, side, -clamp(Math.asin(clamp(dl.y, -1, 1)), -0.4, 0.5) * 0.8 + 0.1 * shield)
        // arms: relaxed at his sides; the right up against the glare; the left out for balance
        L(tL, 0.24, 0.86, 0.04); L(tR, -0.24, 0.86, 0.04)
        L(pL, 0.5, 1.1, -0.6); L(pR, -0.5, 1.1, -0.6)
        if (shield > 0) {
          B.Head.getWorldPosition(_w)
          tR.lerp(_x.copy(_w).addScaledVector(fwd, 0.15).addScaledVector(side, -0.02).add(_y.set(0, 0.19, 0)), shield)
          pR.lerp(L(_y, -0.6, 1.2, 0.3), shield)
          tL.lerp(L(_y, 0.42, 0.98, 0.18), shield * 0.8)
        }
        ik(B.LeftArm, B.LeftForeArm, B.LeftHand, tL, pL)
        ik(B.RightArm, B.RightForeArm, B.RightHand, tR, pR)
        // feet apart, one back, braced
        L(tL, 0.16, 0.06, 0.12 + 0.05 * blast); L(tR, -0.15, 0.06, -0.14 - 0.08 * blast)
        L(pL, 0.2, 0.5, 1); L(pR, -0.2, 0.5, 1)
        ik(B.LeftUpLeg, B.LeftLeg, B.LeftFoot, tL, pL)
        ik(B.RightUpLeg, B.RightLeg, B.RightFoot, tR, pR)
        // the wind: from the fight, in his own (bind) frame
        wind.uWindT.value = tt
        wind.uGust.value = still ? 0.4 * blast : 0.35 + 1.0 * blast
        _x.copy(f).negate().applyQuaternion(_qq.copy(you.root.quaternion).invert())
        wind.uWind.value.copy(_x)
        here.copy(AV)
      }

      // the grade: the breath blooms hard; held a moment as it strikes
      grade.bloom = 1.0 + 0.25 * on
      grade.threshold = shot === 0 ? 0.75 : 0.6
      out.dream = 0.4 * ss(0.39, 0.4, p) * (1 - ss(0.42, 0.46, p))
      return out
    }
  })()

  return { scene, camera, update: (state, t, aspect) => (run ? run(state, t, aspect) : frame(state, aspect)), get built() { return !!run } }
}
