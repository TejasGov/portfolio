/*
 * The Sangam at dawn, Prayagraj: the green Yamuna meets the silt-pale Ganga. Low over the water, looking east into a low
 * sun through river mist; Akbar's Fort (closed-form planes and boxes) on the left bank; wooden boats backlit on the sun's road; gulls mobbing a boat.
 * Everything is analytic or a short SDF march: water is a plane (hit in closed form), the bank is a heightfield on a
 * far plane, the boats are SDFs marched only inside their bounding boxes and only down to the water, the gulls are
 * shapes tested per ray. References: refs/design/work-refs/prayagraj.md.
 * The hero boat (about 20 m out) is a planked, painted, double-ended rowing boat with a boatman on two oars (thole pins,
 * rope lashings), two pilgrims in shawls and a saffron pennant; it rows across towards the sun road.
 * Lights are numbers: the sun is HDR 38 warm; sky 0.4-2.5. Pixel footprint fades fine detail to its mean.
 */
const HERO = { yaw: 0.8, speed: 1.1, o0: [-8.31, 0, -22.47] }

const frag = /* glsl */ `
#define SUN normalize(vec3(.22, .055, -1.))
// ANGLE on D3D11 inlines every call and unrolls every constant-bound loop; a loop starting at ZERO (0, but not known
// at compile time) stays a loop. Heavy functions (map, shadeBoat, fortShade) keep one call site each.
#define ZERO min(int(uRes.x), 0)
const vec3 SUNC = vec3(1., .62, .34);

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
float smin(float a, float b, float k){ float h = clamp(.5 + .5 * (b - a) / k, 0., 1.); return mix(b, a, h) - k * h * (1. - h); }
float smax(float a, float b, float k){ return -smin(-a, -b, k); }

// Dawn sky: a dusky blue zenith over a peach horizon, Mie glow round the sun, a band of thin lit cloud.
vec3 sky(vec3 rd){
  float y = max(rd.y, 0.);
  vec3 zen = vec3(.075, .10, .20), hor = vec3(.95, .52, .34);
  vec3 c = mix(hor, zen, pow(y, .45));
  float s = max(dot(rd, SUN), 0.);
  c += SUNC * (pow(s, 6.) * .3 + pow(s, 60.) * 1.1);           // the warm glow round the sun
  c += SUNC * 38. * smoothstep(.99965, .99985, s);               // the disc (HDR, feeds the bloom)
  if (rd.y > .01) {                                              // thin high cloud, lit from below near the sun
    vec2 q = rd.xz / rd.y * .9 + vec2(uClock * .004, 0.);
    float cl = smoothstep(.52, .8, fbm(q * vec2(.6, 2.2)));
    vec3 lit = mix(vec3(.45, .32, .34), vec3(1.6, .85, .5), pow(s, 4.));
    c = mix(c, lit, cl * .6 * smoothstep(.0, .12, rd.y) * (1. - smoothstep(.25, .6, rd.y)));
  }
  return c;
}

// Mist: height fog over the water, coloured by the horizon and warmed towards the sun.
vec3 fogCol(vec3 rd){ float s = max(dot(rd, SUN), 0.); return mix(vec3(.78, .50, .40), SUNC * 1.4, pow(s, 8.)); }
float fogAmt(float d, vec3 ro, vec3 rd){
  float k = .0011, fall = .09;                                     // exact integral of exp(-fall*h) along the ray
  float b = rd.y * fall;
  float a = k * exp(-ro.y * fall) * (abs(b) < 1e-5 ? d : (1. - exp(-d * b)) / b);
  return 1. - exp(-a);
}

// The far bank: a tree line as a heightfield on a plane 900 m away.
const float BANK = 900.;
// a = fbm(vec2(x * .02, 1.)), b = fbm(vec2(x * .15, 3.)), looked up in render. The fort itself is closer, below.
float bankH(float a, float b){ return 7. + a * 11. + b * 3.; }

// ---------------------------------------------------------------- boats
float PXK;                                   // world size of a pixel per metre of distance
float CTOP;                                  // fort(): the crown height at its last plane hit, reused by fortShade
vec3 HO, HX, HZ; float HPH, HBOB, HPIT;      // hero frame: origin, bow axis, beam axis (towards us); oar phase; swell
vec3 OH[2], OP[2], OB[2];                    // hero oars: handle, thole pin, blade tip (local)
const float HYAW = ${HERO.yaw.toFixed(3)}, HSPD = ${HERO.speed.toFixed(3)};
const vec3 HO0 = vec3(${HERO.o0.map(v => v.toFixed(3)).join(', ')});
// x, z, yaw, kind (0 standing oarsman + pilgrims, 1 canopy, 2 pole)
const vec4 BOATS[3] = vec4[3](vec4(24., -78., 1.25, 0.), vec4(7., -150., -1.2, 1.), vec4(-30., -120., 1.45, 2.));

float sdBox(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.); }
float sdCap(vec3 p, vec3 a, vec3 b, float r){ vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.); return length(pa - ba * h) - r; }
float sdRC(vec3 p, vec3 a, vec3 b, float r1, float r2){   // round cone (iq)
  vec3 ba = b - a; float l2 = dot(ba, ba), rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1. / l2;
  vec3 pa = p - a; float y = dot(pa, ba), z = y - l2; vec3 xv = pa * l2 - ba * y;
  float x2 = dot(xv, xv), y2 = y * y * l2, z2 = z * z * l2, k = sign(rr) * rr * rr * x2;
  if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
  if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
  return (sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}
vec2 U(vec2 a, float d, float id){ return d < a.x ? vec2(d, id) : a; }

// The hull: 7.8 m, double-ended, flat bottom, flared sides, sheer sweeping up into a raised prow and stern.
const float LH = 3.9;
float sheerY(float x){ float a = abs(x) / LH; return .42 + .10 * a * a + .62 * pow(smoothstep(.55, 1., a), 2.); }
float keelY(float x){ float a = abs(x) / LH; return -.2 + .95 * pow(max(a - .5, 0.) / .5, 2.2); }
float beamW(float x){ float a = min(abs(x) / LH, 1.); return .78 * pow(max(1. - pow(a, 2.2), 0.), .55); }
float stemX(float y){ return LH - .6 + .6 * clamp((y + .2) / 1.25, 0., 1.); }      // the stems rake out as they rise
float hullW(float x, float y){
  float ys = sheerY(x), yb = keelY(x), a = min(abs(x) / stemX(y), 1.);
  return (.78 * pow(max(1. - pow(a, 2.2), 0.), .55) + .02 * (1. - a)) * (.84 + .16 * clamp((y - yb) / max(ys - yb, .05), 0., 1.));
}
float hull(vec3 q){
  float ys = sheerY(q.x), yb = keelY(q.x), w = hullW(q.x, q.y), az = abs(q.z);
  float outer = max(max(smax(az - w, yb - q.y, .07), q.y - ys), abs(q.x) - stemX(q.y));
  float inner = max(max(az - (w - .045), .1 - q.y), abs(q.x) - 2.9);       // floorboards above the waterline; end decks
  return max(outer, -inner) * .7;
}
float rails(vec3 q){                                                       // gunwale and a rubbing strake
  float az = abs(q.z), ys = sheerY(q.x), yb = keelY(q.x);
  float g = length(vec2(az - hullW(q.x, ys), q.y - ys)) - .034;
  float yr = mix(yb, ys, .6);
  float r = length(vec2(az - hullW(q.x, yr), q.y - yr)) - .018;
  return max(min(g, max(r, abs(q.x) - 3.4)), abs(q.x) - LH * .97) * .8;
}
float thwart(vec3 q, float x0){ return sdBox(q - vec3(x0, sheerY(x0) - .1, 0.), vec3(.11, .022, beamW(x0))); }

vec3 heroLocal(vec3 p){ vec3 q = p - HO; float x = dot(q, HX); return vec3(x, q.y - HBOB - x * HPIT, dot(q, HZ)); }

vec2 heroMap(vec3 q, float hl, float rl){
  vec2 r = vec2(hl, 1.);
  r = U(r, rl, 3.);
  float tw = 1e9;
  for (int k = ZERO; k < 4; k++) tw = min(tw, thwart(q, k == 0 ? 1.45 : k == 1 ? .1 : k == 2 ? -1.1 : -2.55));
  r = U(r, tw, 2.);
  // oars on thole pins with rope lashings; the boatman's arms on them (one loop per side, constant indices: no array temps)
  float sw = sin(HPH);
  vec3 hip = vec3(-2.6, .56, 0.), sh = vec3(-2.48 + .13 * sw, 1.08, 0.);
  float arms = 1e9;
  for (int s = ZERO; s < 2; s++) {
    vec3 oh = s == 0 ? OH[0] : OH[1], so = sh + vec3(0, -.04, s == 0 ? .17 : -.17), el = mix(so, oh, .5) + vec3(-.06, -.12, 0.);
    arms = min(arms, min(sdRC(q, so, el, .05, .04), sdRC(q, el, oh, .04, .032)));
    vec3 h = oh, pn = s == 0 ? OP[0] : OP[1], b = s == 0 ? OB[0] : OB[1], u = normalize(b - h);
    r = U(r, sdCap(q, h, b - u * .4, .024), 8.);
    vec3 side = normalize(cross(u, vec3(0, 1, 0))), up = cross(side, u), bq = q - (b - u * .34);
    r = U(r, sdBox(vec3(dot(bq, u), dot(bq, up), dot(bq, side)), vec3(.34, .065, .01)) - .004, 8.);
    r = U(r, sdCap(q, pn - vec3(0, .1, 0), pn + vec3(0, .1, 0), .022), 2.);
    vec3 tq = q - pn - vec3(0, .03, 0);
    r = U(r, length(vec2(length(tq.xz) - .05, tq.y)) - .016, 9.);
  }
  // the boatman, sitting on the stern thwart, pushing both oars
  float body = sdRC(q, hip, sh - vec3(0, .06, 0), .15, .12);
  body = smin(body, sdCap(q, sh + vec3(0, 0, .15), sh - vec3(0, 0, .15), .065), .08);
  float legs = min(sdCap(q, hip + vec3(0, 0, .12), vec3(-2.2, .6, .15), .075), sdCap(q, hip - vec3(0, 0, .12), vec3(-2.2, .6, -.15), .075));
  r = U(r, min(body, legs), 5.);
  r = U(r, arms, 4.);
  vec3 hc = sh + vec3(.05, .25, 0.);
  float head = length((q - hc) * vec3(1., .9, 1.1)) - .095;
  r = U(r, smin(head, sdCap(q, sh, hc, .045), .03), q.y > hc.y + .02 ? 7. : 4.);   // a wool cap on top
  // two pilgrims in shawls; one holds a hand up for the gulls
  vec3 p1 = vec3(.1, .52, .28), s1 = vec3(.05, 1.0, .3);
  r = U(r, smin(sdRC(q, p1, s1, .25, .13), length((q - s1 - vec3(.03, .19, 0)) * vec3(1., .9, 1.1)) - .095, .05), q.y > s1.y + .11 ? 4. : 6.);
  r = U(r, min(sdRC(q, s1 + vec3(0, -.02, .14), s1 + vec3(.08, .2, .38), .05, .04), sdRC(q, s1 + vec3(.08, .2, .38), vec3(.22, 1.42, .58), .04, .03)), 6.);
  vec3 p2 = vec3(1.45, .52, -.2), s2 = vec3(1.43, .97, -.2);
  r = U(r, smin(sdRC(q, p2, s2, .27, .13), length((q - s2 - vec3(.02, .18, 0)) * vec3(1., .85, 1.1)) - .11, .07), 7.);   // shawl over the head
  // a saffron pennant on a bamboo staff at the bow
  r = U(r, sdCap(q, vec3(3.05, .6, 0), vec3(3.05, 2.25, 0), .018), 8.);
  vec3 f = q - vec3(3.05, 2.12, 0.);
  float u = -f.x / .6;
  f.z -= .07 * sin(f.x * 9. + uClock * 5.) * clamp(u, 0., 1.);
  float tri = max(abs(f.y) - .13 * (1. - u), max(-u, u - 1.) * .6);
  r = U(r, max(tri * .8, abs(f.z) - .006), 10.);
  return r;
}

vec3 farLocal(vec3 p, vec4 b){
  vec3 X = vec3(sin(b.z), 0., -cos(b.z)), Z = vec3(cos(b.z), 0., sin(b.z)), q = p - vec3(b.x, 0., b.y);
  return vec3(dot(q, X), q.y - sin(uClock * .9 + b.x) * .05, dot(q, Z));
}
// Mid and far boats: the same hull, fewer parts. Thin parts never go below about half a pixel (they fade, not shimmer).
vec2 farMap(vec3 q, float kind, float px, float hl, float rl){
  vec2 r = vec2(min(hl, rl), 11.);
  float thin = max(.035, px * .5);
  if (kind < 1.5) {                                                   // a standing boatman at the stern
    r = U(r, sdCap(q, vec3(-3., .62, 0), vec3(-2.95, 1.85, 0), .16), 5.);
    r = U(r, length(q - vec3(-2.92, 2.07, 0)) - .11, 4.);
    r = U(r, kind < .5 ? sdCap(q, vec3(-2.75, 1.5, .1), vec3(-4.5, -.3, .9), thin) : sdCap(q, vec3(-2.95, 1.8, .2), vec3(-3.5, -1., .45), thin), 8.);
  }
  if (kind > .5 && kind < 1.5) {                                      // a cloth canopy on hoops, pilgrims beneath
    float c = max(max(abs(length(q.yz - vec2(.55, 0.)) - .8) - .025, abs(q.x + .2) - 1.4), .55 - q.y);
    r = U(r, c, 12.);
  }
  if (kind < 1.5) {
    r = U(r, min(sdCap(q, vec3(.3, .5, .2), vec3(.3, .95, .2), .2), sdCap(q, vec3(1.4, .5, -.2), vec3(1.4, .92, -.2), .2)), 7.);
    r = U(r, min(length(q - vec3(.3, 1.15, .2)), length(q - vec3(1.4, 1.12, -.2))) - .11, 6.);
  } else {                                                            // a man poling, upright, from the bow
    r = U(r, sdCap(q, vec3(2.6, .6, 0), vec3(2.55, 1.85, 0), .16), 5.);
    r = U(r, length(q - vec3(2.53, 2.07, 0)) - .11, 4.);
    r = U(r, sdCap(q, vec3(2.4, 1.7, .2), vec3(1.6, -1., .5), thin), 8.);
  }
  return r;
}

vec2 map(vec3 p){
  vec3 q = heroLocal(p);
  float bd = sdBox(q - vec3(0., .85, 0.), vec3(4.1, 1.5, 3.2));
  vec2 r = bd > .25 ? vec2(bd, 0.) : heroMap(q, hull(q), rails(q));
  float px = length(p - uEye) * PXK;
  for (int i = ZERO; i < 3; i++) {
    vec3 l = farLocal(p, BOATS[i]);
    float fb = sdBox(l - vec3(-.4, .9, .2), vec3(4.7, 1.6, 1.5));
    vec2 h = fb > .25 ? vec2(fb, 0.) : farMap(l, BOATS[i].w, px, hull(l), rails(l));
    if (h.x < r.x) r = h;
  }
  return r;
}

// Ray against the boats' boxes (local slabs), so the march only runs where a boat can be.
vec2 slab(vec3 o, vec3 d, vec3 c, vec3 h){
  vec3 inv = 1. / d, t0 = (c - h - o) * inv, t1 = (c + h - o) * inv;
  vec3 mn = min(t0, t1), mx = max(t0, t1);
  return vec2(max(max(mn.x, mn.y), mn.z), min(min(mx.x, mx.y), mx.z));
}
vec2 boatRange(vec3 ro, vec3 rd){
  vec2 R = vec2(1e9, -1e9), s;
  vec3 o = ro - HO;
  s = slab(vec3(dot(o, HX), o.y, dot(o, HZ)), vec3(dot(rd, HX), rd.y + 1e-6, dot(rd, HZ)), vec3(0., .85, 0.), vec3(4.2, 1.6, 3.3));
  if (s.x < s.y) R = vec2(min(R.x, s.x), max(R.y, s.y));
  for (int i = ZERO; i < 3; i++) {
    vec4 b = BOATS[i];
    vec3 X = vec3(sin(b.z), 0., -cos(b.z)), Z = vec3(cos(b.z), 0., sin(b.z)), ob = ro - vec3(b.x, 0., b.y);
    s = slab(vec3(dot(ob, X), ob.y, dot(ob, Z)), vec3(dot(rd, X), rd.y + 1e-6, dot(rd, Z)), vec3(-.4, .9, .2), vec3(4.8, 1.7, 1.6));
    if (s.x < s.y) R = vec2(min(R.x, s.x), max(R.y, s.y));
  }
  return vec2(max(R.x, .05), R.y);
}
// A line of half-width w (in cell units) at distance d, filtered: it fades to its mean coverage as the pixel grows.
float fline(float d, float w, float fp){ float l = 1. - smoothstep(w - fp * .5, w + fp * .5 + 1e-4, d); return mix(l, 2. * w, smoothstep(w, w * 4., fp)); }

// ---------------------------------------------------------------- Akbar's Fort (Allahabad Fort), the backdrop on the left
// Numbers from refs/design/work-refs/prayagraj.md: an 18 m curtain wall (Hw) with a flat parapet of blind panels; rectangular
// bastions 0.7 Hw wide every 5 Hw; a round corner bastion under trees; the palace storey set back, rising 0.55 Hw above the wall,
// with two rows of arched windows; dome canopies to about 2 Hw; painted boats moored in a row at its foot.
// All closed form (planes, boxes, cylinders) in the wall's frame: s along the river front, y up, d out towards the river.
const vec3 FA = vec3(-66., 0., -187.6), FU = vec3(.37, 0., -.929), FN = vec3(.929, 0., .37);
const float FL = 430., HW = 18., HP = 28.;
const vec4 CANOPY[9] = vec4[9](vec4(-32., 12., 26., 0.), vec4(-14., 14., 31., 0.), vec4(6., 12., 29., 0.),       // s, radius, top: separate crowns
                               vec4(27., 14., 33.5, 0.), vec4(48., 11., 27., 0.), vec4(70., 12., 28., 0.),       // in the near clump
                               vec4(150., 34., 37.5, 1.), vec4(275., 26., 34., 1.), vec4(370., 20., 31., 1.));   // far domes over the palace
float canopy(float s, float far){
  float h = -1.;
  int i0 = far < .5 ? 0 : 6;                                          // the near crowns are 0-5, the far domes 6-8
  for (int i = ZERO + i0; i < i0 + (far < .5 ? 6 : 3); i++) {
    vec4 c = CANOPY[i];
    float x = (s - c.x) / c.y;
    if (abs(c.w - far) < .5 && abs(x) < 1.) { float b = max(c.z - .55 * c.y, 12.); h = max(h, b + (c.z - b) * sqrt(1. - x * x)); }   // broad domes
  }
  float l = -9.;                                                      // billowy crowns: a union of round lumps (no steps)
  for (int k = -1; k < 2; k++) {
    float cl = floor(s / 8.) + float(k), r = 8. * (.55 + .35 * hash(vec2(cl, far + 2.))), cs = (cl + .5) * 8. + (hash(vec2(cl, far)) - .5) * 2.5;
    l = max(l, (sqrt(max(r * r - (s - cs) * (s - cs), 0.)) - r) * .6 - 1.2 * hash(vec2(cl, far + 5.)));
  }
  return h + l + noise(vec2(s * .9, far)) * .7;
}
float boxHit(vec3 o, vec3 d, vec3 c, vec3 h, out vec3 n){
  vec3 inv = 1. / d, t0 = (c - h - o) * inv, t1 = (c + h - o) * inv, mn = min(t0, t1), mx = max(t0, t1);
  float tn = max(max(mn.x, mn.y), mn.z), tf = min(min(mx.x, mx.y), mx.z);
  n = -sign(d) * step(mn.yzx, mn) * step(mn.zxy, mn);
  return tn < tf && tn > 0. ? tn : 1e9;
}
// Nearest fort hit along a ray: t, the local point q (for boats q = (x along hull, y, boat id)), local normal n, material m:
// 1 sandstone, 3 palace, 4 trees, 5 bank, 6 boat hull, 7 boat roof cloth.
float fort(vec3 ro, vec3 rd, out vec3 q, out vec3 n, out float m){
  vec3 o = ro - FA;
  vec3 O = vec3(dot(o, FU), o.y, dot(o, FN)), D = vec3(dot(rd, FU), rd.y + 1e-6, dot(rd, FN));
  float T = 1e9, t; vec3 p, nn; m = 0.;
  if (D.z > -1e-4) return T;
  vec2 bb = slab(O, D, vec3(190., 22., -19.), vec3(250., 24., 51.));
  if (bb.x > bb.y || bb.y < 0.) return T;
  // moored boats, two staggered rows at the waterline
  for (int r = ZERO; r < 2; r++) {
    float fr = float(r);
    t = (27. - 5.5 * fr - O.z) / D.z; p = O + D * t;
    float s = p.x + fr * 4.2, cl = floor(s / 8.), x = s - (cl + .5) * 8., h = hash(vec2(cl, fr)), hl = 3.2 + .4 * h;
    float ax = abs(x) / hl, top = .68 + .12 * ax * ax + .45 * pow(smoothstep(.6, 1., ax), 2.);
    if (t < 0. || s < -40. || s > 190. - 70. * fr || h < .1 || p.y < -.4) continue;
    bool roof = hash(vec2(cl, fr + 5.)) > .55;
    float post = max(.06, t * PXK * .5);
    if (ax < 1. && p.y < top) { T = t; q = vec3(x, p.y, cl + fr * 50.); n = vec3(0, 0, 1); m = 6.; break; }
    if (roof && ((abs(x) < 2. && abs(p.y - 1.45) < .09) || (abs(abs(x) - 1.9) < post && p.y < 1.45 && p.y > top))) { T = t; q = vec3(x, p.y, cl + fr * 50.); n = vec3(0, 0, 1); m = 7.; break; }
  }
  // the sloping sand bank at the foot: from 2.5 m at the wall down to the water 18 m out
  t = (2.5 - O.y - .139 * O.z) / (D.y + .139 * D.z); p = O + D * t;
  if (t > 0. && t < T && p.z > 0. && p.z < 18. && p.x > -45. && p.x < FL + 20.) { T = t; q = p; n = normalize(vec3(0., 1., .139)); m = 5.; }
  // rectangular bastions
  for (int i = ZERO; i < 4; i++) {
    t = boxHit(O, D, vec3(90. * float(i + 1), 9.25, 2.6), vec3(6.4, 9.25, 2.6), nn);
    if (t < T) { T = t; q = O + D * t; n = nn; m = 1.; }
  }
  // round bastions at both ends
  for (int i = ZERO; i < 2; i++) {
    vec2 c = vec2(i == 0 ? -2. : FL, 3.); float R = i == 0 ? 11.5 : 10.;
    vec2 oc = O.xz - c; float a = dot(D.xz, D.xz), b = dot(oc, D.xz), k = b * b - a * (dot(oc, oc) - R * R);
    if (k > 0.) {
      t = (-b - sqrt(k)) / a; p = O + D * t;
      if (t > 0. && t < T && p.y < HW - .6) { vec2 v = (p.xz - c) / R; T = t; q = vec3(c.x + R * atan(v.x, v.y), p.y, p.z); n = vec3(v.x, 0., v.y); m = 1.; }
    }
  }
  // four planes, front to back (one inlined canopy): the curtain wall's face; the near tree clump (in front of the palace,
  // over the corner bastion); the palace storey, set back; the far domes over the palace
  for (int k = ZERO; k < 4; k++) {
    bool tree = k == 1 || k == 3;
    t = ((k == 0 ? 0. : k == 1 ? -4. : k == 2 ? -14. : -55.) - O.z) / D.z; p = O + D * t;
    vec2 xr = k == 0 ? vec2(0., FL) : k == 1 ? vec2(-45., 95.) : k == 2 ? vec2(22., 400.) : vec2(100., FL);
    if (t < T && p.x > xr.x && p.x < xr.y && (k != 1 || p.y > 0.)) {
      float top = tree ? canopy(p.x, k == 3 ? 1. : 0.) : k == 0 ? HW : HP + (abs(p.x - 180.) < 40. ? 2.4 : 0.);
      if (p.y < top) { T = t; q = p; n = vec3(0, 0, 1); m = k == 0 ? 1. : tree ? 4. : 3.; CTOP = top; }
    }
  }
  return T;
}

// fbm scales per material lookup: (x scale, y scale, y offset); stone 0-2, palace 3-4, leaves 5, sand 6 (on the ground's z).
const vec3 FK[7] = vec3[7](vec3(.07, .15, 0.), vec3(.25, .02, 3.), vec3(.06, .12, 7.), vec3(.1, .4, 0.), vec3(.15, .2, 0.), vec3(.5, .5, 0.), vec3(.08, .3, 0.));
vec3 fortShade(vec3 q, vec3 nl, float m, float t, vec3 rd, float ctop){
  vec3 n = FU * nl.x + vec3(0., nl.y, 0.) + FN * nl.z;
  float fp = t * PXK, s = q.x, y = q.y;
  vec3 a; float rim = 0.;
  // The fbm lookups a material needs (up to three: weathering, streaks, lichen / tone, creepers / leaves / scrub), one inlined fbm.
  int fb = m < 2.5 ? 0 : m < 3.5 ? 3 : m < 4.5 ? 5 : 6, nf = m < 2.5 ? 3 : m < 3.5 ? 2 : m < 5.5 ? 1 : 0;
  float f0 = 0., f1 = 0., f2 = 0., fy = m > 4.5 ? q.z : y;
  for (int j = ZERO; j < nf; j++) {
    vec3 k = FK[fb + j];
    float f = fbm(vec2(s * k.x, fy * k.y + k.z));
    if (j == 0) f0 = f; else if (j == 1) f1 = f; else f2 = f;
  }
  if (m < 2.5) {                                                       // sandstone ashlar
    float cy = y / .7, row = floor(cy), bx = s / 1.5 + .5 * mod(row, 2.);
    a = vec3(.30, .225, .16) * (1. + (hash(vec2(floor(bx), row)) - .5) * .16 * (1. - smoothstep(.3, 1.2, fp)));
    a *= .8 + .4 * f0;                                                 // weathering patches, larger than a block
    float jn = max(fline(min(fract(cy), 1. - fract(cy)), .06, fp / .7), .5 * fline(min(fract(bx), 1. - fract(bx)), .035, fp / 1.5));
    a *= 1. - .18 * jn;
    a *= 1. - .45 * smoothstep(.45, .75, f1) * smoothstep(1., 12., y);    // rain streaks from the parapet
    a = mix(a, vec3(.13, .13, .10), .45 * smoothstep(.55, .8, f2));       // lichen and creeper
    a = mix(a, vec3(.075, .07, .06), .8 * (1. - smoothstep(1.5, 4.5 + 2. * noise(vec2(s * .1, 0.)), y)));  // the silt band at the foot
    float pb = HW - 2.9;                                               // parapet: string course, then blind panels
    a *= 1. - .55 * fline(abs(y - pb), .16, fp);
    float pan = step(abs(fract(s / 1.65) - .5) * 1.65, .62) * step(abs(y - (pb + 1.45)), .6);
    a *= 1. - .32 * mix(pan, .32, smoothstep(.2, .8, fp));
    a *= .88 + .24 * hash(vec2(floor((s + 45.) / 90.), 3.));           // each stretch between bastions, a different repair
    a *= mix(.55, 1., step(.5, nl.z + abs(nl.y)));                    // bastion side faces turn from the bright river
  } else if (m < 3.5) {                                                // the palace storey: redder, older stone; arched windows
    a = vec3(.15, .085, .065) * (.75 + .5 * f0);
    float bay = floor(s / 3.4), wx = abs(fract(s / 3.4) - .5) * 3.4, win = 0.;
    for (int r = 0; r < 2; r++) {
      float wy = y - (r == 0 ? 19.6 : 24.), hb = hash(vec2(bay, float(r)));
      if (hb < .22) continue;                                          // blocked or lost openings break the rhythm
      float w = hb > .8 ? .9 : .65;
      win = max(win, step(wx, w) * step(0., wy) * step(wy, 1.2) + step(length(vec2(wx, wy - 1.2)), w));
    }
    win = mix(min(win, 1.), .22, smoothstep(.3, 1.1, fp));
    a = mix(a, vec3(.012, .01, .01), win * .85);
    a *= 1. - .5 * fline(abs(y - (HP - .6)), .2, fp);                // the cornice line
    a = mix(a, vec3(.03, .05, .025), .6 * smoothstep(.6, .8, f1));   // hanging creepers
  } else if (m < 4.5) {                                                // canopies: dark leaves, the crowns rim-lit by the low sun
    a = vec3(.016, .034, .018) * (.5 + f0);
    rim = smoothstep(-2., 0., y - ctop) * .25;                     // ctop: the crown height the fort test found
  } else if (m < 5.5) {                                                // sand and scrub
    a = mix(vec3(.22, .17, .11), vec3(.03, .045, .02), smoothstep(.4, .55, f0) * (1. - smoothstep(150., 230., s)));
    a *= mix(.4, 1., smoothstep(0., 1.5, y));                         // wet near the water
  } else {                                                             // moored boats, painted
    float h = hash(vec2(q.z, 7.));
    vec3 paint = h < .45 ? vec3(.015, .07, .19) : h < .55 ? vec3(.03, .10, .11) : h < .7 ? vec3(.28, .20, .04) : h < .82 ? vec3(.20, .04, .03) : vec3(.32, .32, .30);
    if (m > 6.5) paint = hash(vec2(q.z, 9.)) < .6 ? vec3(.04, .08, .22) : vec3(.36, .36, .34);
    a = m > 6.5 ? paint : mix(paint * 1.4, vec3(.025, .022, .02), smoothstep(.45, .2, y) * .85);    // a painted top strake over a tarred, wet hull
    a *= m > 6.5 ? 1. : .75 + .25 * smoothstep(.0, .5, 1. - abs(q.x) / 3.4);                       // hull ends turn away
  }
  // in shade with the sun behind: a bright hazy dome and the glare off the river light it; tops catch the low sun
  vec3 E = mix(vec3(.42, .37, .37), vec3(.40, .42, .50), max(n.y, 0.)) + SUNC * (2.4 * max(dot(n, SUN), 0.) + 3. * rim);
  return a * E;
}

vec3 albedo(vec3 p, float id, float t, out float gloss, out float glow){
  gloss = .04; glow = 0.;
  float fp = t * PXK;
  vec3 c;
  if (id < 1.5 || id > 2.5 && id < 3.5) {                       // hero hull and gunwale: planks, paint bands, wear
    vec3 q = heroLocal(p);
    float ys = sheerY(q.x), yb = keelY(q.x), v = clamp((q.y - yb) / (ys - yb), 0., 1.);
    float st = v * 6., ph = (ys - yb) / 6.;                       // six strakes a side, about 11 cm each midships
    float seam = fline(min(fract(st), 1. - fract(st)), .07, fp / ph);
    float gr = mix(noise(vec2(q.x * 1.3, st * 9. + q.z * 4.)), .5, smoothstep(.01, .05, fp));
    vec3 wood = vec3(.34, .26, .18) * (.75 + .5 * gr);
    bool inside = abs(q.z) < hullW(q.x, q.y) - .03 && q.y < ys - .01;
    if (id > 2.5) { c = vec3(.05, .045, .04); gloss = .3; }
    else if (inside) c = wood * .75 * (1. - .4 * seam);
    else {
      float k = floor(st);
      vec3 paint = k < 1. ? vec3(.035, .03, .025) : k < 4. ? vec3(.13, .30, .40) : vec3(.28, .07, .05);
      paint = mix(paint, vec3(.42, .40, .36), fline(abs(v - .665), .022, fp / (ys - yb)));   // a white pinstripe
      paint = mix(paint, vec3(.36, .27, .07), smoothstep(.9, .94, abs(q.x) / LH));         // yellow stem tips
      paint *= mix(1., .7 + .35 * smoothstep(0., .45, fract(st)), 1. - smoothstep(.3, .7, fp / ph));  // each plank's lower edge in shadow
      float wear = smoothstep(.56, .72, mix(fbm(q.xy * vec2(2.2, 8.)), .5, smoothstep(.01, .04, fp)));
      c = mix(paint, wood * .9, wear * .7) * (1. - .45 * seam);
      gloss = .22 * (1. - wear);
    }
  }
  else if (id < 2.5) c = vec3(.30, .23, .16);                   // thwarts, pins: bare wood
  else if (id < 4.5) c = vec3(.20, .11, .07);                   // skin
  else if (id < 5.5) c = vec3(.40, .37, .32);                   // the boatman's off-white kurta
  else if (id < 6.5) { c = vec3(.40, .15, .045); glow = .3; }    // saffron shawl
  else if (id < 7.5) { c = vec3(.22, .05, .055); glow = .25; }    // maroon shawl, wool cap
  else if (id < 8.5) c = vec3(.38, .31, .21);                   // oars and staff, pale worn wood
  else if (id < 9.5) c = vec3(.32, .26, .17);                   // rope
  else if (id < 10.5) { c = vec3(.8, .3, .03); glow = 2.5; }    // the pennant, thin cloth
  else if (id < 11.5) { c = vec3(.10, .14, .15); gloss = .15; } // far hulls: the mean of the paint
  else { c = vec3(.55, .48, .38); glow = .8; }                  // canopy cloth
  if (id > 4.5 && id < 7.5) c *= .8 + .4 * mix(noise(vec2(p.y * 14., (p.x + p.z) * 5.)), .5, smoothstep(.01, .03, fp));   // folds
  // wet, darker wood and paint at the waterline
  float wet = 1. - smoothstep(.0, .07 + .025 * sin(p.x * 3. + p.z * 2.), p.y);
  c *= 1. - .45 * wet; gloss = mix(gloss, .5, wet);
  return c;
}

// Backlit wood and cloth: a dark side towards us lit by the sky dome and the bright river; a hot rim where it turns to the sun.
vec3 shadeBoat(vec3 p, vec3 n, float ao, vec3 rd, float id, float t, bool full, vec3 skr){
  float gloss, glow; vec3 alb = albedo(p, id, t, gloss, glow);
  float ndl = dot(n, SUN), ndv = max(dot(n, -rd), 0.);
  vec3 dome = mix(vec3(.045, .04, .04), vec3(.11, .13, .20), n.y * .5 + .5);          // the western sky behind us is dim
  vec3 river = vec3(.36, .25, .14) * clamp(.25 - n.y * .45 + max(ndl, 0.) * .5, 0., 1.);  // the sunlit river throws light up
  vec3 c = alb * ((dome + river * .4) * ao + SUNC * 2.4 * max(ndl, 0.));
  if (!full) return c;                                                  // in the river's mirror: no sheen, no rim
  float rim = pow(1. - ndv, 3.) * smoothstep(-.25, .6, ndl);
  c += SUNC * rim * (alb * 2.2 + gloss * .8) * mix(ao, 1., .5);
  float fres = gloss * (.04 + .96 * pow(1. - ndv, 5.));
  vec3 rr = reflect(rd, n);
  vec3 env = rr.y > 0. ? skr * mix(.3, 1., smoothstep(-.3, .7, dot(rr, SUN))) : vec3(.20, .15, .09);  // the western sky is dim; below, the river
  c += env * fres * ao;
  c += alb * SUNC * glow * pow(max(dot(rd, SUN), 0.), 4.) * pow(1. - ndv, 1.5);         // light through thin cloth, at its edges
  return c;
}

// Water: closed-form plane hit. Two rivers meeting at a wandering seam; ripples fade to flat with distance.
// The hero boat adds a calm strip and Kelvin arms behind it, a ring at the hull, and puddles where the oars bite.
float wake(vec2 p, out float calm){
  vec2 q = p - HO.xz;
  float x = dot(q, HX.xz), z = dot(q, HZ.xz), az = abs(z);
  float s = -x - 3.6, h = 0.;
  calm = 0.;
  if (s > -7.) {
    float sp = max(s, 0.);
    calm = exp(-az * az / (.6 + .08 * sp)) * exp(-sp * .03) * smoothstep(-1., 2., s);   // glassy only astern
    float arm = az - .75 - .36 * sp;
    h += exp(-arm * arm / (.08 + .02 * sp)) * exp(-sp * .05) * sin(sp * 4.2 + az * 2. - uClock * 3.) * .07 * smoothstep(0., 2., sp);
  }
  float e = length(vec2(x / 3.95, z / .82)) - 1.;
  h += exp(-max(e, 0.) * 5.) * sin(e * 22. - uClock * 4.) * .03 * step(0., e);
  for (int i = 0; i < 2; i++) {
    vec3 ob = i == 0 ? OB[0] : OB[1], b = ob - normalize(ob - (i == 0 ? OH[0] : OH[1])) * .45;
    vec2 bw = HO.xz + HX.xz * b.x + HZ.xz * b.z;
    float d = length(p - bw), age = fract(HPH / 6.2832 + .1);
    h += exp(-d * 1.2) * sin(d * 13. - age * 30.) * .04 * exp(-age * 2.);
  }
  return h;
}
// The chop is the approved look: its slope is the difference of two fbm fields (the original macro sampled p + e
// unscaled), which reads as a broken, glittering river. Kept exactly; the wake's true slope is added on top.
vec3 waterNormal(vec2 p, float px){
  float fade = 1. - smoothstep(.02, .22, px);                       // pixel footprint: no shimmer far away
  vec2 e = vec2(.025, 0.);
  float t = uClock;
  #define WH(q) (fbm(q * vec2(1.4, 3.2) + vec2(t * .08, t * .05)) * .22 + fbm(q * vec2(4.5, 9.) - vec2(t * .15, 0.)) * .08)
  // The three taps in one loop (one inlined copy of WH and wake). WH(A + B) expands to exactly the original
  // WH(p), WH(p + e.xy), WH(p + e.yx) for (A, B) = (0, p), (p, e.xy), (p, e.yx).
  float h0, hx, hz, w0, wx, wz, calm;
  for (int i = ZERO; i < 3; i++) {
    vec2 A = i == 0 ? vec2(0.) : p, B = i == 0 ? p : i == 1 ? e.xy : e.yx;
    float c, hh = WH(A + B), ww = wake(A + B, c);
    if (i == 0) { h0 = hh; w0 = ww; calm = c; } else if (i == 1) { hx = hh; wx = ww; } else { hz = hh; wz = ww; }
  }
  vec2 g = vec2(hx - h0, hz - h0) * (1. - .7 * calm) + vec2(wx - w0, wz - w0);
  return normalize(vec3(-g.x / e.x * .1 * fade, 1., -g.y / e.x * .1 * fade));
}

// Gulls: brown-headed gulls, ~1 m span, a bent M wing with black tips, translucent against the light.
// Ten wheel over the hero boat; fourteen drift in a far flock. Drawn as shapes facing the camera, with footprint AA.
vec4 gulls(vec3 ro, vec3 rd, float maxD, out float gd){
  vec4 g = vec4(0.);
  gd = 1e9;
  for (int i = ZERO; i < 24; i++) {
    float fi = float(i), h1 = hash(vec2(fi, 1.)), h2 = hash(vec2(fi, 2.)), h3 = hash(vec2(fi, 3.)), h4 = hash(vec2(fi, 4.));
    vec3 c, fwd;
    if (i < 7) {
      float dir = h4 < .5 ? -1. : 1., a = uClock * (.3 + .25 * h1) * dir + h2 * 6.28, r = 1.5 + 3.5 * h3;
      vec3 o = vec3(.3 + cos(a) * r * 1.2, 2.6 + 3.4 * h4 + .3 * sin(uClock * .8 + fi), sin(a) * r * .6 - .8);
      c = HO + HX * o.x + HZ * o.z + vec3(0., o.y, 0.);
      vec2 tl = vec2(-sin(a) * 1.2, cos(a) * .6) * dir;
      fwd = normalize(HX * tl.x + HZ * tl.y + vec3(0., .1 * sin(fi), 0.));
    } else {
      c = vec3(-70. + h1 * 180. + uTime * 2.2, 8. + h2 * 26., -80. - h3 * 170.);
      fwd = normalize(vec3(1., 0., -.3 + .6 * h4));
    }
    vec3 to = c - ro;
    float d = dot(to, rd);
    if (d < 1. || d > maxD || d > gd) continue;
    vec3 off = ro + rd * d - c;
    if (dot(off, off) > .5) continue;
    vec3 v = to / length(to), sx = normalize(cross(v, vec3(0, 1, 0))), sy = cross(sx, v);
    float u = dot(off, sx), w = dot(off, sy), fp = d * PXK;
    vec3 wa = normalize(cross(fwd, vec3(0, 1, 0)));
    float sp = max(abs(dot(wa, sx)), .2), hs = .52 * sp;
    float ax = abs(u) / hs;
    float flap = sin(uClock * (6. + 3. * h1) + fi * 2.) * (h2 < .45 ? 1. : .2);
    float th = .085 * pow(max(1. - ax, 0.), .7) + .007;
    float wy = (.30 * ax - .40 * ax * ax + flap * .4 * ax) * .52 - .25 * th * (1. - ax);   // leading edge straighter than the trailing
    float dw = abs(w - wy) + max(ax - 1., 0.) * hs;
    float bl = .17 * abs(dot(fwd, sx)) + .045;
    float db = (length(vec2(u / bl, w / .04)) - 1.) * min(bl, .04);
    float te = max(th, fp * .6);
    float cov = max(clamp((te - dw) / fp + .5, 0., 1.) * th / te, clamp(-db / fp + .5, 0., 1.));
    if (cov < .01) continue;
    float tip = smoothstep(.7, .8, ax) * step(0., db);
    float trail = clamp((wy - w) / th, 0., 1.) * step(0., db);
    vec3 col = mix(vec3(.10, .095, .09), vec3(.02), tip) + SUNC * 1.2 * pow(max(dot(rd, SUN), 0.), 3.) * (1. - tip) * trail * smoothstep(.1, .6, ax);
    col = mix(col, fogCol(rd), fogAmt(d, ro, rd));
    g = vec4(col, cov); gd = d;
  }
  return g;
}

void setup(){
  HX = vec3(sin(HYAW), 0., -cos(HYAW)); HZ = vec3(cos(HYAW), 0., sin(HYAW));
  HO = HO0 + HX * HSPD * uTime;
  HPH = uClock * 1.35;
  HBOB = sin(uClock * .9) * .04; HPIT = sin(uClock * .7 + 1.) * .012;
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? 1. : -1.;
    OP[i] = vec3(-1.85, .56, s * .78);
    OH[i] = vec3(-2.12 + .3 * sin(HPH), .76 + .09 * cos(HPH), s * .22);
    OB[i] = OP[i] + normalize(OP[i] - OH[i]) * 2.5;
  }
}

vec4 render(vec2 fc){
  setup();
  vec2 uv = (fc - .5 * uRes) / uRes.y;
  vec3 ro = uEye, fw = normalize(uTarget - uEye), rt = normalize(cross(fw, vec3(0, 1, 0))), up = cross(rt, fw);
  vec3 rd = normalize(fw + (uv.x * rt + uv.y * up) * tan(radians(uFov) * .5) * 2.);
  PXK = tan(radians(uFov) * .5) * 2. / uRes.y;

  vec3 col; float dist;
  float tW = rd.y < 0. ? -ro.y / rd.y : 1e9;
  float tBank = rd.z < 0. ? (-BANK - ro.z) / rd.z : 1e9;
  vec3 pb = ro + rd * tBank;
  // The river point and its reflected ray, for any ray that reaches the water (a boat or the fort may still hide it).
  vec3 p = ro + rd * tW, n = tW < 1e8 ? waterNormal(p.xz, tW * PXK) : vec3(0., 1., 0.), rf = reflect(rd, n);
  // The bank's height under the camera ray and (over the river) under the reflected ray: one inlined fbm for the four lookups.
  float tr = (-BANK - p.z) / min(rf.z, -1e-3); vec3 pr = p + rf * tr;
  float b0 = 0., b1 = 0., b2 = 0., b3 = 0.;
  for (int j = ZERO; j < (tW < 1e8 ? 4 : 2); j++) {
    float f = fbm(vec2((j < 2 ? pb.x : pr.x) * (j % 2 == 0 ? .02 : .15), j % 2 == 0 ? 1. : 3.));
    if (j == 0) b0 = f; else if (j == 1) b1 = f; else if (j == 2) b2 = f; else b3 = f;
  }
  bool bank = tBank < 1e8 && pb.y < bankH(b0, b1) && pb.y > -1.;
  // The fort: the camera ray, then the reflected ray where the river may show (one inlined fort).
  vec3 fq, fn, rq, rn; float fm, rm, ftop, rtop, tF = 1e9, tf2 = 1e9;
  for (int k = ZERO; k < 2; k++) {
    if (k == 1 && (tF < tW || (bank && tBank < tW) || tW > 1e8)) break;
    vec3 q, nn; float m;
    float t = fort(k == 0 ? ro : p, k == 0 ? rd : rf, q, nn, m);
    if (k == 0) { tF = t; fq = q; fn = nn; fm = m; ftop = CTOP; } else { tf2 = t; rq = q; rn = nn; rm = m; rtop = CTOP; }
  }
  // One inlined copy of the boat SDF (map) serves the whole pixel. Pass 0 marches the camera ray and pass 1 (over water only)
  // its reflection, inside the boats' boxes. Pass 2 takes the map taps for shading: the hull's shadow on the water, the
  // boat normal (four tetrahedral taps), and seen directly, two AO taps.
  vec3 sp = vec3(0.), bn = vec3(0.);
  float occ = 1., ao = 1., st = 0., sid = 0.;
  vec2 hB = vec2(1e9, 0.), hr = hB;
  bool water = false, boat = false, refl = false;
  for (int pass = ZERO; pass < 3; pass++) {
    if (pass == 1 && !water) continue;
    if (pass == 2 && !water && !boat) break;
    bool tap = pass == 2;
    float t = 0., end = 0., hh = max(.002, st * PXK * .5);
    vec3 md = pass == 0 ? rd : rf, o = pass == 0 ? ro : p + rf * .02;
    int steps = 7;
    if (!tap) {
      vec2 R = boatRange(o, md);
      t = R.x; end = min(R.y, pass == 1 ? 80. : min(tW, 400.));
      steps = (pass == 1 || rd.y < .05) && t <= end ? (pass == 1 ? 40 : 128) : 0;   // boats: inside their boxes, down to the water
    }
    vec2 h = vec2(1e9, 0.);
    for (int i = ZERO; i < steps; i++) {
      if (tap && i == 5 && boat) bn = normalize(bn);
      if (tap && (i == 0 ? !water : !boat || (refl && i > 4))) continue;
      vec3 e = 2. * vec3((((i + 2) >> 1) & 1), (((i - 1) >> 1) & 1), ((i - 1) & 1)) - 1.;
      float d = i == 5 ? .12 : .4;
      vec2 m = map(!tap ? o + md * t : i == 0 ? p + vec3(0, .3, 0) : i < 5 ? sp + e * hh : sp + bn * d);
      if (!tap) {
        if (m.x < max(.0006 * t, .002)) { h = vec2(t, m.y); break; }
        t += m.x;
        if (t > end) break;
      }
      else if (i == 0) occ = clamp(m.x / .8, 0., 1.);                 // the hull shades the water beside it
      else if (i < 5) bn += e * m.x;
      else ao *= clamp((i == 5 ? .35 : .5) + (i == 5 ? .65 : .5) * m.x / d * 1.4, 0., 1.);
    }
    if (pass == 0) {
      hB = h;
      if (hB.x < min(min(tW, tBank), tF)) { boat = true; sp = ro + rd * hB.x; st = hB.x; sid = hB.y; }
      else water = !(tF < tW) && !(bank && tBank < tW) && tW < 1e8;
    } else if (pass == 1) {
      hr = h;
      if (hr.x < 1e8) { boat = true; refl = true; sp = p + rf * hr.x; st = hr.x + tW; sid = hr.y; }
    }
  }
  // The background, the river's mirror and a boat's sheen never meet in one pixel: one inlined sky for all three.
  vec3 skc = sky(boat && !refl ? reflect(rd, bn) : water ? rf : rd);
  // Boat and fort shading are deferred to one call site each, whether seen directly or in the river's mirror.
  int sk = 0;
  vec3 srd = rd, body = vec3(0.); float fres = 0., rfog = 0., ft = tF;

  if (hB.x < min(min(tW, tBank), tF)) {
    sk = 1;
    dist = hB.x;
  } else if (tF < tW) {
    sk = 2;
    dist = tF;
  } else if (bank && tBank < tW) {
    col = vec3(.05, .04, .045) + fogCol(rd) * .03;
    dist = tBank;
  } else if (tW < 1e8) {
    fres = (.02 + .98 * pow(1. - max(dot(n, -rd), 0.), 5.)) * .85; // a turbid river: the body shows through
    // the confluence: Yamuna green-blue on the left, Ganga silt on the right, a wandering seam between
    float seam = p.x - (-p.z * .12 - 6. + sin(p.z * .015) * 9. + fbm(p.xz * .02) * 10.);
    float k = smoothstep(-3., 3., seam);
    body = mix(vec3(.02, .10, .095), vec3(.34, .24, .13), k); // Yamuna green-blue | Ganga silt
    body *= .6 + .6 * max(SUN.y + .3, 0.);
    // reflections: the sky (and the bank, darkened, where the reflected ray meets it)
    body *= .35 + .65 * occ;
    vec3 rcol = skc * (.55 + .45 * occ);
    if (pr.y < bankH(b2, b3)) rcol = vec3(.08, .06, .06);
    float sun = 1.;
    // the fort and its moored boats mirrored, hazed by the reflected path
    if (tf2 < 1e8) { sk = 2; refl = true; fq = rq; fn = rn; fm = rm; ftop = rtop; ft = tf2 + tW; srd = rf; rfog = fogAmt(tf2, p, rf); sun = 0.; }
    // boats mirrored: a short march of the reflected ray, shaded cheaply; ripples break it up
    if (hr.x < 1e8) { sk = 1; srd = rf; sun = 0.; body *= .4; }   // the hull also shades the water under it
    // the sun's road: a sharp glint on each ripple facet
    float g = pow(max(dot(rf, SUN), 0.), 900.) * 60. + pow(max(dot(rf, SUN), 0.), 90.) * 1.2;
    col = mix(body, rcol, fres) + SUNC * g * sun * (1. - smoothstep(200., 900., tW) * .6);
    dist = tW;
  } else {
    col = skc;
    dist = 4000.;
  }
  if (sk == 1) { vec3 s = shadeBoat(sp, bn, ao, srd, sid, st, !refl, skc); col = refl ? mix(body, s, fres) : s; }
  else if (sk == 2) { vec3 s = fortShade(fq, fn, fm, ft, srd, ftop); col = refl ? mix(body, mix(s, fogCol(srd) * .85, rfog), fres) : s; }
  // mist
  float f = fogAmt(min(dist, 3000.), ro, rd);
  col = mix(col, fogCol(rd) * (dist > 3000. ? 1. : .85), f * (dist > 3000. ? .3 : 1.));
  // gulls, in front of whatever they are nearer than
  float gd;
  vec4 gl = gulls(ro, rd, dist, gd);
  col = mix(col, gl.rgb, gl.a);
  if (gl.a > .5) dist = gd;
  col = clamp(col, 0., 60.);
  if (any(isnan(col))) col = vec3(0.);
  return vec4(col, dist);
}`

// Camera: low over the water, gliding upstream, a slight sway on unrelated slow frequencies; it never sits still.
// Focus follows the hero boat (same motion as HO in the shader).
export const sangam = {
  frag,
  grade: { bloom: 0.4, vignette: 0.34, grain: 0.035, ca: 0.0018, exposure: 0.78, tint: [1.02, 1, 0.97] },
  camera(t) {
    const sway = [Math.sin(t * 0.17) * 0.05 + Math.sin(t * 0.29) * 0.03, Math.sin(t * 0.23) * 0.04 + Math.sin(t * 0.37) * 0.02]
    const z = -t * 1.2
    const eye = [sway[0], 2.4 + sway[1], z]
    const h = [HERO.o0[0] + Math.sin(HERO.yaw) * HERO.speed * t, 0.7, HERO.o0[2] - Math.cos(HERO.yaw) * HERO.speed * t]
    const focus = Math.hypot(h[0] - eye[0], h[1] - eye[1], h[2] - eye[2])
    return { eye, target: [8 + sway[0] * 4, 1.2, z - 100], fov: 42, focus, aperture: 0.012 }
  },
}
