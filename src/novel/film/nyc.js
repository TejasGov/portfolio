import { COMMON, sway } from './common.js'

/*
 * New York, night, in the rain (refs/design/work-refs/nyc.md). It opens on Broadway at the south end of Times Square,
 * looking south: LED walls, taxis on the wet avenue, a steam stack, the Empire State in the avenue's gap. Then the camera
 * cranes up and back to about 260 m over 50th St and holds on Midtown: 4 Times Square with its H&M crown in front, the
 * Empire State, One Vanderbilt, the Chrysler Building, and One World Trade Center in the haze 6 km south.
 *
 * World: metres on the Manhattan grid (rotated 29 degrees from true north). x points west, z north (uptown), y up.
 * 5th Ave is x = 0, 42nd St is z = 0. Avenues every 280 m west of 5th and 140 m east of it, streets every 80 m.
 * The city is one grid walk (cells of a lot, 35 x 80 m, switching to 140 x 160 m blocks past 2.4 km) with a hashed
 * building per cell; landmarks are a short list of boxes and two tapered prisms; masts are lines tested per ray.
 * Street detail (taxis, steam, props, lamp glows, wet reflections) lives in the street frame O and fades out as the
 * camera rises. Compile time (the D3D compiler behind ANGLE) is the load cost, so (see "Compile cost" in nyc.md):
 * every heavy function is called from one place (the primary ray and the two wet-street reflection taps share one
 * trace loop, every surface one shading path, the taxi SDF one site for march and normal, every light one glow); loops
 * start at ZERO so nothing unrolls; the pass loop carries little state (the wet street is read before it); and ?:,
 * && and || are written as selects, which ANGLE would otherwise unfold into nested if blocks.
 */
const nycFrag = /* glsl */ `${COMMON}
#define ZERO min(int(uRes.x), 0)
// Broadway cuts the grid: south of its crossing with 7th Ave (z 280, 45th St) it runs 17.7 degrees east of grid-south
// to Herald Square (6th Ave and 34th) and on to Madison Square; north of the crossing it heads 9.5 degrees west.
const vec2 BP = vec2(560., 280.), BRA = vec2(.9529, -.3033), BRB = vec2(.9864, -.1644), BD = vec2(-.3033, -.9529);
// The street frame looks down Broadway from 42nd St: local -z is Broadway's direction, +x its right (west) hand, and
// its centre line is local x = 6. Origin at the opening camera.
const vec3 O = vec3(458.8, 0., -18.2);
const float AX = 560.;                        // 7th Ave centre line
const float WL = -20., WR = 22., ZS = -157.;  // street frame: Broadway's walls through Times Square, and its end at 40th St
vec3 toL(vec3 p){ vec3 q = p - O; return vec3(dot(q.xz, BRA), q.y, -dot(q.xz, BD)); }
vec3 dirL(vec3 d){ return vec3(dot(d.xz, BRA), d.y, -dot(d.xz, BD)); }
vec3 dirW(vec3 d){ return vec3(d.x * BRA.x - d.z * BD.x, d.y, d.x * BRA.y - d.z * BD.y); }
const vec3 STK = vec3(3.7, 0., -34.);         // the steam stack, in a lane (street frame)
const vec3 LAMP = vec3(1., .8, .58) * 3., TAIL = vec3(3.6, .12, .04), HEAD = vec3(4.2, 4., 3.6);
const vec3 GREEN = vec3(.12, 2.2, 1.1), HAND = vec3(3., 1., .2);
const vec3 SPILL = vec3(1.1, .75, 1.15);      // the mean colour of the screen wall
// The Empire State on its real block, 5th Ave and 33rd-34th St, for the whole shot.
const vec3 ESB1 = vec3(79., 0., -680.);
const vec3 C4 = vec3(425., 0., 40.), CC = vec3(-465., 0., 40.);   // 4 Times Square, the Chrysler Building
float PX;          // world size of a pixel per metre of distance
float LOD;         // 1 at street level, 0 from about 60 m up
vec3 EC;           // the Empire State's centre this frame

// Landmark boxes, centred on their building: half-width x, half-depth z, bottom, top (metres).
// 0-13 the Empire State, 14-16 4 Times Square (shaft, glass top, crown), 17-19 the Chrysler Building (base, two
// shafts; its crown is three prisms), 20-21 the MetLife Building over Park Ave.
const vec4 LM[26] = vec4[26](
  vec4(64., 28., 0., 25.), vec4(50., 22., 25., 80.), vec4(44., 20., 80., 95.), vec4(38., 19., 95., 112.),
  vec4(30., 17., 112., 266.), vec4(13., 20., 112., 266.),
  vec4(24., 15., 266., 300.), vec4(18., 12., 300., 314.), vec4(15., 10., 314., 320.),
  vec4(8., 8., 320., 334.), vec4(7., 7., 334., 346.), vec4(6., 6., 346., 357.), vec4(5., 5., 357., 369.), vec4(3.2, 3.2, 369., 381.),
  vec4(30., 31., 0., 200.), vec4(26., 27., 200., 222.), vec4(22., 23., 222., 247.),
  vec4(30., 31., 0., 60.), vec4(17., 18., 60., 170.), vec4(14., 15., 170., 230.),
  vec4(44., 22., 0., 228.), vec4(38., 17., 228., 246.),                                   // 20-21 the MetLife slab
  vec4(0.), vec4(0.), vec4(0.), vec4(0.));
// Masts and spires: x, z, bottom, top. The Empire State's (0) follows EC.
const vec4 MS[5] = vec4[5](vec4(0., 0., 381., 443.), vec4(425., 40., 247., 340.), vec4(-465., 40., 282., 319.),
  vec4(-185., 40., 397., 427.), vec4(189., -5280., 417., 541.));

// Branch-free selects. ANGLE's HLSL output unfolds every ?:, && and || into nested if/else blocks; a boolean mix()
// becomes one native select instead.
float sel(bool c, float a, float b){ return mix(b, a, c); }
vec2 sel(bool c, vec2 a, vec2 b){ return mix(b, a, bvec2(c)); }
vec3 sel(bool c, vec3 a, vec3 b){ return mix(b, a, bvec3(c)); }
vec4 sel4(bool c, vec4 a, vec4 b){ return mix(b, a, bvec4(c)); }
bool and2(bool a, bool b){ return all(bvec2(a, b)); }
bool and3(bool a, bool b, bool c){ return all(bvec3(a, b, c)); }
bool or2(bool a, bool b){ return any(bvec2(a, b)); }
const vec3 PAL[7] = vec3[7](vec3(1.7, .3, .2), vec3(.3, .45, 1.1), vec3(1.6, 1.55, 1.45), vec3(1.15, .5, .55), vec3(.35, .8, .85), vec3(1.6, .95, .35), vec3(.45, .9, .5));   // ad colours, not neon
const vec4 GBB[4] = vec4[4](vec4(64., 28., 0., 381.), vec4(30., 31., 0., 247.), vec4(30., 31., 0., 230.), vec4(44., 22., 0., 246.));
const int GI[5] = int[5](0, 14, 17, 20, 22);
const vec3 MET = vec3(-280., 0., 205.);
const vec3 CEN[4] = vec3[4](vec3(504., 0., 40.), vec3(-465., 0., 40.), vec3(-185., 0., 40.), vec3(189., 0., -5280.));
const vec2 AXS[4] = vec2[4](vec2(1., 0.), vec2(-1., 0.), vec2(0., 1.), vec2(0., -1.));
const vec3 TE[5] = vec3[5](vec3(1.), vec3(1., -1., -1.), vec3(-1., -1., 1.), vec3(-1., 1., -1.), vec3(1.));
const vec3 MC[5] = vec3[5](vec3(1.3, 1.25, 1.2), vec3(.35, .35, .4), vec3(2.2, 2.1, 1.9), vec3(.35, .35, .4), vec3(1.4, 1.4, 1.5));

float sdBox(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.); }
float sdRBox(vec3 p, vec3 b, float r){ return sdBox(p, b - r) - r; }
bool boxHit(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax, out float t, out vec3 n){
  vec3 inv = 1. / rd, t0 = (bmin - ro) * inv, t1 = (bmax - ro) * inv, tn = min(t0, t1), tx = max(t0, t1);
  float a = max(max(tn.x, tn.y), tn.z), b = min(min(tx.x, tx.y), tx.z);
  t = a; n = -sign(rd) * step(tn.yzx, tn) * step(tn.zxy, tn);
  return and2(a <= b, a >= 0.);
}
// Signed distance from Broadway's centre line (west positive) and its right hand at p.
float bway(vec2 p, out vec2 rs){ rs = sel(p.y < 280., BRA, BRB); return dot(p - BP, rs); }
// A box cut by a vertical plane: solid where dot(p.xz, pl.xy) <= pl.z. This is how lots end at Broadway's wall.
bool boxHitCut(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax, vec3 pl, out float t, out vec3 n){
  vec3 inv = 1. / rd, t0 = (bmin - ro) * inv, t1 = (bmax - ro) * inv, tn = min(t0, t1), tx = max(t0, t1);
  float a = max(max(tn.x, tn.y), tn.z), b = min(min(tx.x, tx.y), tx.z);
  n = -sign(rd) * step(tn.yzx, tn) * step(tn.zxy, tn);
  float dn = dot(pl.xy, rd.xz), th = (pl.z - dot(pl.xy, ro.xz)) / dn;
  bool enter = dn < 0., cut = and2(enter, th > a);
  n = sel(cut, vec3(pl.x, 0., pl.y), n); a = sel(cut, th, a); b = sel(enter, b, min(b, th));
  t = a;
  return and2(a <= b, a >= 0.);
}
// a landmark box (half x, half z, bottom, top about c) with its four vertical corners chamfered by ch metres
bool boxHitC(vec3 ro, vec3 rd, vec3 c, vec4 b, float ch, out float t, out vec3 n){
  vec3 hb = vec3(b.x, (b.w - b.z) * .5, b.y), o = ro - c - vec3(0., b.z + hb.y, 0.);
  vec3 inv = 1. / rd, t0 = (-hb - o) * inv, t1 = (hb - o) * inv, tn = min(t0, t1), tx = max(t0, t1);
  float a = max(max(tn.x, tn.y), tn.z), e = min(min(tx.x, tx.y), tx.z);
  n = -sign(rd) * step(tn.yzx, tn) * step(tn.zxy, tn);
  float L = (b.x + b.y - ch) * .7071;
  vec2 od = vec2(o.x + o.z, o.x - o.z) * .7071, rdd = vec2(rd.x + rd.z, rd.x - rd.z) * .7071;
  vec2 d0 = (-L - od) / rdd, d1 = (L - od) / rdd, dn = min(d0, d1), dx = max(d0, d1);
  float dm = max(dn.x, dn.y);
  bool cut = and2(ch > 0., dm > a);
  n = sel(cut, sel(dn.x > dn.y, vec3(1., 0., 1.) * -sign(rdd.x), vec3(1., 0., -1.) * -sign(rdd.y)) * .7071, n);
  a = sel(cut, dm, a); e = sel(ch > 0., min(e, min(dx.x, dx.y)), e);
  t = a;
  return and2(a <= e, a >= 0.);
}
float vcyl(vec3 ro, vec3 rd, vec2 c, float r, float h){
  vec2 oc = ro.xz - c; float a = dot(rd.xz, rd.xz), b = dot(oc, rd.xz), k = dot(oc, oc) - r * r, D = b * b - a * k;
  float t = (-b - sqrt(max(D, 0.))) / a, y = ro.y + rd.y * t;
  return sel(all(bvec4(D >= 0., t > 0., y > 0., y < h)), t, 1e9);
}
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)); }
// a mask blended to its mean coverage before it gets smaller than a pixel
float aa(float m, float mean, float px, float size){ return mix(m, mean, smoothstep(.35, 1.2, px / size)); }

float fbz(vec2 p){ float a = .5, s = 0.; for (int i = ZERO; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
// Late blue hour, the sun about 5 degrees down to the south-west (on the grid), ahead and right of the top shot: deep
// blue overhead, a warm band low toward the sunset. skyGrad has no clouds; it is also what glass and steel reflect.
const vec2 SUND = vec2(.47, -.88);
vec3 skyGrad(vec3 rd){
  float y = rd.y, g = pow(max(dot(normalize(rd.xz + 1e-5), SUND), 0.), 3.);
  vec3 hor = mix(vec3(.1, .115, .17), vec3(.38, .17, .1), g);
  return mix(vec3(.016, .042, .12), hor, exp(-max(y, 0.) * mix(6., 11., g))) * sel(y < 0., .5, 1.);
}
// broken rain cloud, darker than the sky, its underside lit warm toward the glow
vec3 sky(vec3 rd){
  float y = max(rd.y, 0.);
  vec2 q = rd.xz / max(rd.y, .06) * .5 + vec2(uClock * .02, 0.);
  float cl = smoothstep(.44, .74, fbz(q)) * smoothstep(0., .1, y) * .8;
  float g = pow(max(dot(normalize(rd.xz + 1e-5), SUND), 0.), 4.) * exp(-y * 5.);
  vec3 hz = mix(skyGrad(normalize(vec3(rd.x, .01, rd.z))), skyGrad(normalize(vec3(rd.x, .25, rd.z))), .15);
  return mix(mix(skyGrad(rd), vec3(.028, .034, .055) + vec3(.24, .1, .05) * g, cl), hz, exp(-y * 70.));   // meets the haze
}
// the sky's light on a surface (lit by the part of the sky it faces) and its reflection in glass
vec3 skyLight(vec3 n){ vec3 c = skyGrad(normalize(n + vec3(0., .6, 0.))); return mix(c, vec3(dot(c, vec3(.33))), .5) * 4.2; }

// ---------------------------------------------------------------- the city grid
bool landAt(vec2 c){
  float xw = mix(600., 1950., smoothstep(-6300., -3000., c.y));
  float xe = mix(-250., mix(-1350., -900., smoothstep(-2600., -1600., c.y)), smoothstep(-6300., -4300., c.y));
  return any(bvec3(and3(c.x < xw, c.x > xe, c.y > -6400.), c.x > xw + 1250., c.x < xe - 420.));
}
float aveLine(float x){ float k = sel(x >= -1., 280., 140.); return step(abs(x / k - floor(x / k + .5)), 1e-3); }
bool overlap(vec2 a, vec2 b, vec4 r){ vec2 c = (a + b) * .5; return all(bvec4(c.x > r.x - 8., c.x < r.z + 8., c.y > r.y, c.y < r.w)); }
// The building in a grid cell: footprint r (x0, z0, x1, z1), full height (returned), lower block height h1 and the
// tower's inset ti (0: no setback). Midtown and the Financial District are tall, Chelsea and the Village low.
float lot(vec2 cell, vec2 S, out vec4 r, out float h1, out float ti, out vec3 cutp){
  vec2 a = cell * S, b = a + S, c = a + S * .5;
  h1 = 0.; ti = 0.; r = vec4(0.); cutp = vec3(1., 0., 1e7);   // no cut: a plane far to the west
  if (!landAt(c)) return 0.;
  float hs = hash(cell + S.x * .013), h2 = hash(cell * 1.31 + 7.7), h3 = hash(cell * .71 + 3.3);
  float mid = max(0., 1. - length((c - vec2(250., 250.)) / vec2(1300., 1050.)));
  float fidi = max(0., 1. - length((c - vec2(350., -5650.)) / 650.));
  float jc = max(0., 1. - length((c - vec2(3750., -5300.)) / vec2(450., 650.)));
  float hi = 70. + 190. * mid + 180. * fidi + 120. * jc, lo = 18. + 45. * mid + 20. * fidi;
  float h = lo + (hi - lo) * pow(hs, mix(2.2, 1.7, mid));
  // insets: avenues 15 m, streets 9 m, a narrow gap between neighbours otherwise
  vec4 ins = vec4(1. + 14. * aveLine(a.x), 1. + 8. * step(abs(fract(a.y / 80. + .5) - .5), 1e-3),
                  1. + 14. * aveLine(b.x), 1. + 8. * step(abs(fract(b.y / 80. + .5) - .5), 1e-3));
  bool tsz = and2(c.y > -170., c.y < 420.);           // Times Square and the 40s along Broadway
  h = sel(tsz, min(h, 175.), h);
  r = vec4(a + ins.xy, b - ins.zw);
  // Broadway's wall cuts every lot it crosses (wider through Times Square): keep the side the lot's centre is on
  vec2 rs; float sc = bway(c, rs), bw = sel(sc > 0., sel(tsz, 16., 15.), sel(tsz, 26., 15.));
  vec3 cw = sel(sc > 0., vec3(-rs, -(bw + dot(BP, rs))), vec3(rs, dot(BP, rs) - bw));
  cutp = sel(all(bvec3(abs(sc) < 50., c.y > -1650., c.y < 900.)), cw, cutp);
  h = sel(and2(abs(sc) < bw - 6., c.y > -1650.), 0., h);
  // the landmarks own their blocks; the crane's path over Times Square stays clear
  bool own = any(bvec4(overlap(a, b, vec4(395., 9., 455., 71.)), overlap(a, b, vec4(-215., 9., -155., 71.)),
                       overlap(a, b, vec4(-495., 9., -435., 71.)), overlap(a, b, vec4(15., -711., 144., -649.))));
  own = or2(own, overlap(a, b, vec4(-324., 183., -236., 227.)));
  h = sel(own, min(h, 9.), h);
  // the crane's path (up Broadway to 45th, then across to 30 Rockefeller Plaza) stays clear
  vec2 s1 = vec2(500., 230.) - vec2(458., -18.), c1 = c - vec2(458., -18.), s2 = vec2(150., 600.) - vec2(500., 230.), c2 = c - vec2(500., 230.);
  float dpath = min(length(c1 - s1 * clamp(dot(c1, s1) / dot(s1, s1), 0., 1.)), length(c2 - s2 * clamp(dot(c2, s2) / dot(s2, s2), 0., 1.)));
  h = sel(dpath < 55., min(h, 150.), h);
  // the sightline from Broadway at 42nd St to the Empire State's crown: the blocks under it step down toward the
  // street, as the Garment District's do, so the crown shows over the east-side roofs
  vec2 sv = ESB1.xz - vec2(458., -18.), cv = c - vec2(458., -18.);
  float fv = clamp(dot(cv, sv) / dot(sv, sv), 0., 1.);
  // (tested by cell centre, so the cap is set for the cell's nearest edge, about 45 m closer; east of Broadway only)
  h = sel(and3(length(cv - sv * fv) < 95., fv < .9, sc < 0.), min(h, 6. + 290. * max(fv - .055, 0.)), h);
  h = sel(length(c - vec2(150., 600.)) < 90., min(h, 200.), h);                        // nothing above the deck around 30 Rock
  bool sb = and2(h > 55., h2 > .3);
  h1 = sel(sb, h * (.4 + .3 * h3), h);
  ti = sel(sb, 3. + 6. * h2, 0.);
  return h;
}
// Walk the grid cell by cell (at most steps cells) until a building is hit. info = (seed, height).
float city(vec3 ro, vec3 rd, float tmax, int steps, out vec3 n, out vec2 info){
  if (and2(ro.y > 250., rd.y >= 0.)) return 1e9;
  float t = sel(ro.y > 250., (ro.y - 250.) / -rd.y, 0.);
  for (int i = ZERO; i < 120; i++) {
    if (or2(i >= steps, t > tmax)) break;
    vec3 p = ro + rd * t;
    if (and2(p.y > 250., rd.y >= 0.)) break;
    vec2 S = sel(t < 2400., vec2(35., 80.), vec2(140., 160.));
    vec2 cell = floor(p.xz / S);
    vec2 tb = ((cell + step(0., rd.xz)) * S - ro.xz) / rd.xz;
    float tx = min(tb.x, tb.y);
    vec4 r; vec3 cutp; float h1, ti, h = lot(cell, S, r, h1, ti, cutp);
    // a wooden water tank on legs on most mid-rise roofs: the Manhattan roofline
    float wt = hash(cell * 2.3 + 1.1);
    bool tank = all(bvec4(wt > .45, h > 22., h < 150., S.x < 100.));
    vec2 tc = mix(r.xy + 5., r.zw - 5., vec2(hash(cell + 4.4), hash(cell + 5.5)));
    if (and2(h > 0., min(p.y, ro.y + rd.y * tx) < h * 1.08 + 8.)) {
      float tt, tq = 1e9, top = h; vec3 nn;
      // three boxes, one test: the base block, the setback tower, and on top an Art Deco crown tier (tall towers) or
      // a mechanical penthouse
      float sz = min(r.z - r.x, r.w - r.y), tall = step(140., h), pen = step(.35, hash(cell + 9.9));
      for (int k = ZERO; k < 3; k++) {
        float ins = sel(k == 0, 0., sel(k == 1, ti, ti + sz * mix(.32, .22, tall)));
        float y1 = sel(k == 0, h1, sel(k == 1, sel(ti > 0., h, 0.), sel(tall > .5, h * 1.07, sel(pen > .5, h + 3.5, 0.))));
        bool hb = boxHitCut(ro, rd, vec3(r.x + ins, 0., r.y + ins), vec3(r.z - ins, y1, r.w - ins), cutp, tt, nn);
        if (and2(hb, tt < tq)) { tq = tt; n = nn; top = y1; }
      }
      float tw = vcyl(ro - vec3(0., h + 2.2, 0.), rd, tc, 2.4 + .8 * wt, 4.6 + 2. * wt);
      bool wtk = and2(tank, tw < tq);
      tq = sel(wtk, tw, tq);
      vec3 pw = ro + rd * tw; n = sel(wtk, normalize(vec3(pw.x - tc.x, 0., pw.z - tc.y)), n);
      if (tq < min(tx + .05, tmax)) { info = vec2(hash(cell * 1.7 + S.x), sel(wtk, -h, top)); return tq; }
    }
    t = tx + .02;
  }
  return 1e9;
}

// ---------------------------------------------------------------- landmarks
int landmark(vec3 ro, vec3 rd, inout float t, out vec3 n){
  int id = -1; float tb; vec3 nb;
  for (int g = ZERO; g < 4; g++) {
    vec3 c = sel(g == 0, EC, sel(g == 3, MET, CEN[min(max(g - 1, 0), 1)]));
    bool hit = boxHit(ro, rd, c + vec3(-GBB[g].x, GBB[g].z, -GBB[g].y), c + vec3(GBB[g].x, GBB[g].w, GBB[g].y), tb, nb);
    if (or2(!hit, tb > t)) continue;
    for (int i = GI[g]; i < GI[g + 1]; i++) {
      // chamfered corners: the Empire State's base and setbacks, the Chrysler shaft, MetLife's octagonal slab
      float ch = sel(i < 14, sel(i == 4, 5., sel(and2(i >= 1, i <= 3), 3., sel(and2(i >= 6, i <= 8), 2.5, 0.))),
                 sel(i == 18, 3., sel(i == 19, 2.5, sel(i == 20, 9., sel(i == 21, 7., 0.)))));
      bool hi = boxHitC(ro, rd, c, LM[i], ch, tb, nb);
      if (and2(hi, tb < t)) { t = tb; n = nb; id = i; }
    }
  }
  // tapered prisms: One Vanderbilt (26), One World Trade Center (27), and the Chrysler crown as three stacked
  // frusta that narrow into its ogive (28 the arched-window walls, 29 and 30 the arches)
  for (int k = ZERO; k < 5; k++) {
    bool v = k == 0, ch = k > 1;
    vec3 c = sel(ch, CC, CEN[min(k, 1) + 2]);
    float y0 = sel(ch, sel(k == 2, 230., sel(k == 3, 244., 262.)), 0.);
    float a0 = sel(ch, sel(k == 2, 12.8, sel(k == 3, 12.4, 9.)), sel(v, 30., 31.));
    float a1 = sel(ch, sel(k == 2, 12.4, sel(k == 3, 9., 1.4)), sel(v, 14., 21.));
    float h = sel(ch, sel(k == 2, 14., sel(k == 3, 18., 20.)), sel(v, 397., 417.)), kk = (a1 - a0) / h;
    vec3 o = ro - c - vec3(0., y0, 0.);
    float s0 = -o.y / rd.y, s1 = (h - o.y) / rd.y, tn = min(s0, s1), tf = max(s0, s1);
    vec3 nn = vec3(0., sel(rd.y < 0., 1., -1.), 0.);
    for (int j = ZERO; j < 4; j++) {
      vec3 pn = vec3(AXS[j].x, -kk, AXS[j].y);
      float dn = dot(pn, rd), th = -(dot(pn, o) - a0) / dn;
      bool en = dn < 0., up = and2(en, th > tn);
      tn = sel(up, th, tn); nn = sel(up, pn, nn); tf = sel(en, tf, min(tf, th));
    }
    if (and3(tn < tf, tn > 0., tn < t)) { t = tn; n = normalize(nn); id = 26 + k; }
  }
  return id;
}

// ---------------------------------------------------------------- street frame: props, taxis, lights, steam
float taxi(vec3 q){
  float body = sdRBox(q - vec3(0., .64, 0.), vec3(.91, .3, 2.42), .27);
  body = max(body, q.y - .94 + .07 * smoothstep(1.1, 2.4, abs(q.z)));          // hood and boot sit lower
  vec3 w = vec3(abs(q.x) - .82, q.y - .34, abs(q.z) - 1.42);
  body = max(body, -max(length(w.yz) - .43, .62 - abs(q.x)));                   // wheel arches
  vec3 c = q - vec3(0., 1.16, .15);
  float cab = sdRBox(c - vec3(0., 0., max(c.y, 0.) * .35), vec3(.8 - max(c.y, 0.) * .35, .26, 1.2 - max(c.y, 0.) * 1.6), .2);   // raked glass
  float sgn = sdBox(q - vec3(0., 1.5, .3), vec3(.34, .1, .11));
  float wheel = max(length(w.yz) - .34, abs(w.x) - .11);
  return min(min(body, cab), min(sgn, wheel)) * .9;
}
// taxis (street frame): x, z, heading (0 south, 1 north). Computed, not stored: an array written at run time becomes
// slow indexed scratch memory on the GPU.
vec4 taxiAt(int i){
  float z0 = -.5 * uTime, dt = uTime - 8.;
  bool north = i == 1;
  float x = sel(i == 0, 7.25, sel(north, .25, sel(i == 2, 10.75, sel(i == 3, 7.25, 3.75))));
  float m = mod(sel(i == 0, 22., sel(north, 104., sel(i == 2, 38., sel(i == 3, 66., 92.)))) + sel(i == 0, 5.5, sel(i < 3, 6., sel(i == 3, 5., 4.5))) * dt, 150.);
  return vec4(x, sel(north, z0 - 142. + m, z0 + 8. - m), float(north), 0.);
}
vec3 taxiLocal(vec3 p, int i){ vec4 T = taxiAt(i); vec3 q = p - vec3(T.x, 0., T.y); q.xz *= sel(T.z > .5, -1., 1.); return q; }
float taxiMap(vec3 p, out int id){
  float d = 1e9; id = -1;
  for (int i = ZERO; i < 5; i++) {
    vec3 q = taxiLocal(p, i);
    float bb = length(max(abs(q) - vec3(1.1, 1.7, 2.6), 0.));
    if (bb > .4) { d = min(d, bb); continue; }
    float s = taxi(q);
    if (s < d) { d = s; id = i; }
  }
  return d;
}
// March to a taxi, then spend four more steps of the same loop on the normal (one inlined copy of the SDF).
float taxiMarch(vec3 ro, vec3 rd, float tmax, int steps, out int id, out vec3 n){
  float t = .3; id = -1; n = vec3(0.);
  int hit = -1;
  for (int i = ZERO; i < 68; i++) {
    int j = i - hit;
    bool hitm = hit >= 0;
    vec3 e = TE[clamp(j, 0, 4)] * .004;
    if (and2(!hitm, i >= steps)) break;
    if (and2(hitm, j > 4)) break;
    vec3 p = ro + rd * t + sel(hitm, e, vec3(0.)); int k; float d = taxiMap(p, k);
    if (hitm) { n += e * d; continue; }
    if (d < .002 * t + .002) { id = k; hit = i; continue; }
    t += d; if (or2(t > tmax, and2(p.y > 1.8, rd.y > 0.))) break;
  }
  n = normalize(n);
  return sel(hit >= 0, t, 1e9);
}
// poles, mast arms and signal heads: dark metal against the screens
// poles, mast arms and signal heads: dark metal against the screens. One cylinder and one box per step, one site each.
float props(vec3 ro, vec3 rd){
  float t = 1e9, tb; vec3 nb;
  for (int i = ZERO; i < 8; i++) {
    float o = float(i % 2);
    bool lamp = i < 4, head = and2(!lamp, i % 2 == 1);
    float zl = -42. - float(i / 2) * 70., zs = mix(-49.5, -129.5, float((i - 4) / 2));
    float x = mix(-5.6, 14.8, o), x2 = mix(-3.8, 12.6, o);
    vec4 cy = sel4(lamp, vec4(x, zl, .1, 8.4), sel4(head, vec4(-1.9, zs, .1, 3.4), vec4(14.8, zs, .14, 6.8)));
    t = min(t, vcyl(ro, rd, cy.xy, cy.z, cy.w));
    vec3 b0 = sel(lamp, vec3(min(x, x2) - .2, 8.25, zl - .07), sel(head, vec3(1.8, 5.5, zs - .15), vec3(1., 6.55, zs - .08)));
    vec3 b1 = sel(lamp, vec3(max(x, x2) + .2, 8.42, zl + .07), sel(head, vec3(8.7, 6.55, zs + .15), vec3(14.8, 6.7, zs + .05)));
    bool hb = boxHit(ro, rd, b0, b1, tb, nb);
    t = sel(and2(hb, or2(!head, abs(ro.x + rd.x * tb - 5.25) > 3.05)), min(t, tb), t);
  }
  return t;
}
vec3 lampPos(int i){
  float o = float(i % 2);
  return sel(i < 4, vec3(mix(-3.8, 12.6, o), 8.3, -42. - float(i / 2) * 70.), vec3(mix(-10., 14., o), 8., -170. - float((i - 4) / 2) * 80.));
}
// every point light in the street, as 19 pairs in one loop and one glow: 5 pairs of lamps, 4 of signals, 5 taxis,
// 4 cars of far traffic going away and one coming
vec3 lights(vec3 ro, vec3 rd, float maxT, float GB){   // GB: extra angular blur seen in a rough reflection
  vec3 c = vec3(0.);
  float z0 = -.5 * uTime, zh = z0 - 450. + mod(uTime * 6., 300.);
  for (int i = ZERO; i < 19; i++) {
    vec3 La, Lb, C; float r;
    if (i < 5) {
      bool nr = i < 2; float z = sel(nr, -42. - float(i) * 70., -170. - float(i - 2) * 80.), y = sel(nr, 8.3, 8.);
      La = vec3(sel(nr, -3.8, -10.), y, z); Lb = vec3(sel(nr, 12.6, 14.), y, z); C = LAMP; r = .22;
    } else if (i < 9) {
      int q = i - 5; bool gr = q % 2 == 0; float z = mix(-49.33, -129.3, float(q / 2));
      La = vec3(sel(gr, 2., -1.9), sel(gr, 5.85, 3.1), z); Lb = vec3(sel(gr, 8.5, 14.8), La.y, z); C = sel(gr, GREEN, HAND); r = sel(gr, .13, .1);
    } else if (i < 14) {
      vec4 T = taxiAt(i - 9); bool tail = T.z < .5;      // headlights brighter looking into them
      C = sel(tail, TAIL, HEAD * (.3 + 2.5 * pow(max(-rd.z, 0.), 40.)));
      float dx = sel(tail, .7, .65), y = sel(tail, .82, .74);
      La = vec3(T.x - dx, y, T.y + 2.43); Lb = vec3(T.x + dx, y, T.y + 2.43); r = .09;
    } else if (i < 18) {
      int k = i - 14; float x = sel(k == 1, 9., sel(k == 3, 12., 2.5)), z = z0 - 150. - mod(float(k) * 61. + uTime * 5., 300.);
      La = vec3(x - .7, .8, z); Lb = vec3(x + .7, .8, z); C = TAIL; r = .09;
    } else { La = vec3(-4.6, .74, zh); Lb = vec3(-3.3, .74, zh); C = HEAD * .6; r = .1; }
    for (int k = ZERO; k < 2; k++) {
      vec3 to = sel(k == 0, La, Lb) - ro; float tl = dot(to, rd);
      float d = length(to - rd * tl), a = d / tl;
      if (any(bvec3(tl < .2, tl > maxT, a > .1))) continue;   // past 0.1 rad a glow adds under 1e-5: skip its exps
      float rr = max(max(r, PX * tl), GB * tl);
      c += C * (exp(-d * d / (rr * rr)) * (r * r) / (rr * rr) * 4. + exp(-a * 90.) * .012 + exp(-a * 600.) * .07);
    }
  }
  return c;
}
vec3 groundLight(vec3 p){
  vec3 g = vec3(.03, .026, .03);
  for (int i = ZERO; i < 10; i++) { vec3 d = lampPos(i) - p; float r2 = dot(d, d); g += LAMP * 14. * (d.y / sqrt(r2)) / r2; }
  float ts = smoothstep(ZS - 30., ZS + 10., p.z);
  g += SPILL * (2.6 / (1. + pow(max(WR - p.x, 0.) / 7., 2.)) + .5 / (1. + pow(max(p.x - WL, 0.) / 7., 2.))) * ts;
  for (int i = ZERO; i < 5; i++) {   // headlight beams on the road
    vec4 T = taxiAt(i);
    vec3 d = p - vec3(T.x, .74, T.y + 2.5); float r2 = dot(d, d);
    g += HEAD * 6. * pow(max(normalize(d).z, 0.), 12.) / (r2 + 4.) * step(.5, T.z);
  }
  return g;
}
vec4 steam(vec3 ro, vec3 rd, float maxT, vec2 fc){
  vec3 inv = 1. / rd, t0 = (STK + vec3(-3., 2., -5.) - ro) * inv, t1 = (STK + vec3(10., 20., 5.) - ro) * inv;
  vec3 tn = min(t0, t1), tx = max(t0, t1);
  float a = max(max(max(tn.x, tn.y), tn.z), 0.), b = min(min(min(tx.x, tx.y), tx.z), maxT);
  if (a >= b) return vec4(0.);
  float dt = (b - a) / 12., t = a + dt * hash(fc * .73 + uJitter * 17.31 + fract(uClock));
  vec3 acc = vec3(0.); float T = 1.;
  for (int i = ZERO; i < 12; i++) {
    vec3 w = ro + rd * t; float h = w.y - 2.3;
    vec2 c = vec2(STK.x + h * .18 + h * h * .01 + sin(h * .4 - uClock * .9) * .25 * h * .2, STK.z + cos(h * .33 - uClock * .7) * .2 * h * .2);
    float r = .45 + h * .38;
    float n = 0.;
    for (int k = ZERO; k < 2; k++) { bool f = k == 0; n += noise(sel(f, vec2(w.x * .9 - uClock * .4, h * .7 - uClock * 1.6), vec2(w.z * 1.6 + uClock * .3, h * 1.5 - uClock * 2.6))) * sel(f, .6, .4); }
    float den = smoothstep(1.15, .1, length(w.xz - c) / r + (n - .5) * 1.1) * exp(-h * .13) * step(0., h) * 2.6;
    vec3 Ls = vec3(.34, .32, .34) + SPILL * .5 * smoothstep(-2., 20., w.x) + LAMP * .12 * exp(-h * .15);
    float al = 1. - exp(-den * dt * .8);
    acc += T * al * Ls; T *= 1. - al;
    t += dt;
  }
  return vec4(acc, 1. - T);
}
// rain: six depth layers of motion-blurred streaks, bright only where something behind them is
float rain(vec3 ro, vec3 rd, float maxD){
  float s = 0., k = 1. / max(dot(rd, normalize(uTarget - uEye)), .3);
  for (int l = ZERO; l < 6; l++) {
    float fl = float(l), d = 1.1 + fl * 1.6 + fl * fl * .9;
    if (d * k > maxD) break;
    vec3 p = ro + rd * d * k;
    vec2 cell = vec2(.04, mix(.2, .6, LOD)) * d;
    vec2 g = vec2(p.x + p.z * .4 + p.y * .08, p.y + uClock * 9. + fl * 3.7) / cell;
    g.y += hash(vec2(floor(g.x), fl)) * 7.;
    vec2 id = floor(g), f = fract(g);
    float wr = max(.001, PX * d * .6), w = wr / cell.x, len = .13 / cell.y;
    float x0 = .2 + .6 * hash(id + 3.1 + fl), dy = f.y - .3;
    s += (1. - smoothstep(w * .5, w, abs(f.x - x0))) * step(0., dy) * step(dy, len) * step(.45, hash(id + fl * 13.)) * (.001 / wr) * (1. - fl * .1);
  }
  return s;
}

// ---------------------------------------------------------------- surfaces
vec3 pal(float h){ return PAL[int(dot(step(vec4(.22, .4, .48, .62), vec4(h)), vec4(1.)) + dot(step(vec2(.76, .9), vec2(h)), vec2(1.)))]; }
// Office windows: lit in irregular runs along floors and bays, warm 2700 K or cool 4000 K, each at its own brightness;
// unlit glass and the piers between catch the city glow. Columns and floors fade to their means by pixel size.
vec3 offices(vec2 uv, float blk, vec2 px, float pl, float WALL, vec3 amb, vec3 rfl, float mat){
  vec2 cell = vec2(1.5 + hash(vec2(blk, 1.)) * .9, 3.4 + hash(vec2(blk, 9.)) * .8), w = uv / cell, f = fract(w), i = floor(w);
  float fl = hash(vec2(i.y, blk + 4.)), bay = hash(vec2(floor(i.x / (3. + floor(hash(vec2(blk, 8.)) * 6.))), i.y * .37 + blk));
  float lit = max(step(1. - pl, hash(i + blk * 13.1) * .35 + fl * .35 + bay * .3), step(.97 - pl * .25, hash(vec2(i.y, blk + 11.))));  // or a whole office floor
  float bright = .3 + .7 * hash(i + 5.1) * hash(vec2(i.y, blk + 2.));
  float floorMean = clamp((fl * .35 + .45 - 1. + pl) * 2., 0., 1.) * .55;
  float kx = smoothstep(.7, 2.6, px.x / cell.x), ky = smoothstep(.7, 2.6, px.y / cell.y);
  float tone = sel(mat < 0., hash(vec2(blk, 6.)), mat);   // brick under .45, limestone to .8, glass curtain wall above
  bool glassy = and2(tone > .8, tone < 1.5);
  float wx = sel(glassy, .05, sel(tone > 1.5, .6, .3 + .25 * hash(vec2(blk, 5.))));   // brick and precast: narrow windows
  float rlo = sel(glassy, .08, .28), col = mix(step(wx * .5, f.x) * step(f.x, 1. - wx * .5), 1. - wx, kx), row = mix(step(rlo, f.y) * step(f.y, .86), .86 - rlo, ky);
  float pier = floor(3. + hash(vec2(blk, 12.)) * 4.);                         // a wider pier every few bays
  col *= mix(step(.5, mod(i.x, pier)) + step(mod(i.x, pier), .5) * step(.35, f.x) * step(f.x, .65), 1., kx);
  lit = mix(mix(lit * bright, floorMean, kx), pl * .55, ky);
  vec3 lc = mix(vec3(1.08, 1.02, .92), vec3(1.35, .88, .5), mix(step(.55, hash(i + 3.3) * .5 + hash(vec2(blk, 3.)) * .5), .5, kx));
  vec3 alb = sel(tone < .45, vec3(.3, .16, .11), sel(glassy, vec3(.07, .08, .09), sel(tone > 1.5, sel(tone > 1.65, vec3(.5, .5, .48), vec3(.62, .6, .57)), vec3(.5, .46, .4))));
  vec3 wall = alb * (.75 + .5 * hash(vec2(blk, 7.))) * amb * WALL;
  vec3 glass = vec3(.006, .007, .01) + rfl * sel(glassy, .9, .55) + vec3(.02, .015, .012) * (1. - f.y);
  // far away, a pixel holds several windows: keep the city a field of points (the lit light gathered into one coarse
  // cell in five, same mean) rather than letting it average into a flat glow
  float m = max(1., floor(max(px.x / cell.x, px.y / cell.y))), far = smoothstep(1.2, 3., m);
  float spark = mix(1., step(.8, hash(floor(uv / (cell * m)) + blk * 7.3)) * 5., far);
  return mix(wall, glass + lc * lit * 1.1 * spark, col * row);
}
vec3 shop(vec2 uv, float blk, float k, float px){
  // shopfronts: dark glass with a warm interior falling off from the ceiling, black mullions, a dark sign band with a
  // small lit name
  float bay = floor(uv.x / 6.4), h1 = hash(vec2(bay, blk)), h2 = hash(vec2(bay, blk + 2.));
  float pane = aa(step(.05, fract(uv.x / 3.2)), .95, px, 3.2) * step(.5, uv.y) * step(uv.y, 3.6);
  vec3 inside = mix(vec3(1.3, 1., .7), vec3(1., 1.05, 1.1), step(.65, h1)) * (.15 + .45 * h2 * h2) * (.35 + .65 * smoothstep(.5, 3.6, uv.y));
  vec3 c = vec3(.008) + inside * pane * k;
  float name = step(4.1, uv.y) * step(uv.y, 4.6) * step(.3, fract(uv.x / 9.)) * step(fract(uv.x / 9.), .3 + .4 * h2);
  c += pal(hash(vec2(floor(uv.x / 9.), blk + 5.))) * .45 * k * aa(name, .12, px, 2.);
  return c;
}
// LED walls: bands of rectangles, each showing a colour field, text, a ticker or a photo, built from 0.96 m cabinets
// of 6 cm pixels (the grid fades to its mean with distance), dimmer at their edges and seen off-axis
vec3 screens(vec2 uv, float seed, float px, float ca){
  float band = floor((uv.y - 5.) / 10.), by = fract((uv.y - 5.) / 10.);
  float hb = hash(vec2(band, seed)), W = 7. + hb * 13.;
  float sx = uv.x / W + hb * 3.7, lx = fract(sx);
  vec2 key = vec2(floor(sx), band + seed * 17.);
  float h1 = hash(key), h2 = hash(key + 1.7), h3 = hash(key + 4.1);
  float y0 = .05 + h2 * .3 * step(.5, h3), y1 = .95 - h2 * .3 * step(h3, .5), mx = .012 + .02 * h3;
  float inR = step(mx, lx) * step(lx, 1. - mx) * step(y0, by) * step(by, y1) * step(.1, h1);
  vec2 q = vec2((lx - mx) / (1. - 2. * mx), (by - y0) / (y1 - y0));
  vec2 qm = q * vec2(W, 10. * (y1 - y0));
  float slot = floor(uClock / 7. + h1 * 9.), k = hash(key + slot), kind = floor(k * 5.);
  vec3 A = pal(hash(key + slot + .3)), B = pal(hash(key + slot + .9)), c;
  if (kind < 1.) {                                        // a product photo: graded backdrop, a lit subject, a type bar
    vec2 g = (q - vec2(.35 + .3 * hash(key + 7.7), .55)) * vec2(W / (10. * (y1 - y0)), 1.);
    c = mix(A * .18, B * .7, smoothstep(-.2, 1.2, q.x * .5 + q.y * .9)) + vec3(1.5, 1.35, 1.2) * .55 * smoothstep(.32, .05, length(g));
    c = mix(c, vec3(1.7), aa(step(.08, q.y) * step(q.y, .16) * step(.1, q.x) * step(q.x, .6), .07, px, .4));
  }
  else if (kind < 3.) {                                   // text: dark bars on colour, or white bars and a colour block
    bool dk = kind < 2.;
    float lh = sel(dk, 1.1, 1.6), row = floor(qm.y / lh), ry = fract(qm.y / lh);
    float bar = step(sel(dk, .3, .3), ry) * step(ry, sel(dk, .75, .7)) * step(sel(dk, .08, .1), q.x)
      * step(q.x, sel(dk, .3, .35) + sel(dk, .6, .5) * hash(vec2(row, k + sel(dk, 0., 2.)))) * step(sel(dk, .15, .2), q.y) * step(q.y, sel(dk, .85, .8));
    c = sel(dk, A * (1. - .9 * aa(bar, .2, px, .5)), A * .12 + vec3(2.4) * aa(bar, .17, px, .6) + B * .8 * step(.75, q.x) * step(.2, q.y) * step(q.y, .8));
  } else if (kind < 4.) c = mix(A, B * .3, aa(step(.5, fract(qm.x * .12 - uClock * .3 + k * 3.)), .5, px, 4.));
  else {                                                  // a photo: a lit face and shoulders on a graded backdrop
    vec2 f = (qm - vec2(W * (.3 + .4 * hash(key + 2.2)), 10. * (y1 - y0) * .42)) / (10. * (y1 - y0));
    float head = smoothstep(.02, -.02, length(f * vec2(1., .78) - vec2(0., .17)) - .16);
    float body = smoothstep(.02, -.02, length(f * vec2(.55, 1.) - vec2(0., -.38)) - .3);
    c = mix(A * .25 + B * .5 * q.y, B * .08 + .02, body);
    c = mix(c, vec3(2.3, 1.45, 1.) * (.7 + .5 * smoothstep(-.1, .2, f.x + f.y)), head);
  }
  c *= (.8 + .6 * h2) * (1. - .25 * q.y) * (.72 + .28 * smoothstep(0., .07, min(min(q.x, 1. - q.x), min(q.y, 1. - q.y))));
  vec2 m = uv / .96, mf = fract(m);
  c *= mix((.95 + .1 * hash(floor(m) + seed)) * (.8 + .2 * step(.02, mf.x) * step(.02, mf.y)), .98, smoothstep(.3, 1.2, px / .96));   // faint cabinet seams
  vec2 lq = fract(uv / .06) - .5;
  c *= mix(.55 + .45 * smoothstep(.5, .2, length(lq)) * 1.6, 1., smoothstep(.25, .9, px / .06));
  c *= .35 + .65 * ca;
  float cov = mix(inR, .8, smoothstep(.4, 1.5, px / .6));  // the black gaps go sub-pixel far away
  return mix(vec3(.01, .01, .014), c, cov);
}
// the H&M logo, cap height 1, italic, as a distance field
float hm(vec2 p){
  p.x -= p.y * .22;
  float d = min(min(sdSeg(p, vec2(0.), vec2(0., 1.)), sdSeg(p, vec2(.56, 0.), vec2(.56, 1.))), sdSeg(p, vec2(0., .53), vec2(.56, .53))) - .1;
  vec2 q = p - vec2(1.02, 0.);
  float e = min(abs(length((q - vec2(.02, .26)) * vec2(1., 1.15)) - .19), abs(length(q - vec2(.06, .74)) - .13));
  e = min(min(e, sdSeg(q, vec2(-.06, .6), vec2(.33, 0.))), sdSeg(q, vec2(.13, .3), vec2(.3, .42)));
  vec2 m = p - vec2(1.55, 0.);
  float dm = min(min(sdSeg(m, vec2(0.), vec2(0., 1.)), sdSeg(m, vec2(.8, 0.), vec2(.8, 1.))), min(sdSeg(m, vec2(0., 1.), vec2(.4, .28)), sdSeg(m, vec2(.4, .28), vec2(.8, 1.))));
  return min(min(d, e - .065), dm - .1);
}

// One shading path for every building face: id -1 a lot, 0-25 a landmark box, 26-27 a prism.
vec3 building(vec3 p, vec3 n, vec3 rd, float t, int id, float seed, float h){
  float ca = max(abs(dot(n, rd)), .08), px = t * PX;
  float WALL = 1.;                                        // sky light on walls (dimmer on Times Square's Broadway faces)
  vec2 px2 = vec2(px / max(ca, .1), px);
  vec3 amb = skyLight(n), rfl = skyGrad(normalize(reflect(rd, n) + vec3(0., .2, 0.))) * (.35 + .65 * pow(1. - ca, 4.)) * 1.6;
  if (h < 0.) {                                           // a water tank: weathered wood, hoops
    float hoop = aa(step(.85, fract((p.y + h) / 1.1)), .15, px, 1.1);
    return vec3(.3, .2, .13) * amb * (1. - .5 * hoop);
  }
  vec3 cen = sel(id < 0, vec3(0.), sel(id < 14, EC, sel(id >= 28, CC, sel(and2(id >= 20, id < 22), MET, CEN[int(step(17., float(id)) + step(26., float(id)) + step(27., float(id)))]))));
  vec3 q = p - cen;
  float u = dot(q, vec3(n.z, 0., -n.x));                 // across the face, left to right seen from outside
  vec2 uv = vec2(u, p.y);
  bool sideX = abs(n.x) > .5;
  if (n.y > .5) {                                         // roofs: dark, with plant and the odd lit bulkhead
    float r = hash(floor(p.xz / 7.) + seed);
    return vec3(.2, .19, .19) * (.6 + .8 * r) * amb + vec3(1.2, .9, .6) * step(.985, r) * .4;
  }
  float pl = .2 + .3 * hash(vec2(seed, 2.)), mat = -1.;
  vec3 tc = vec3(1.), add = vec3(0.);
  bool scr = false; float sLo = 5., sHi = 0., sk = .8;
  if (id < 0) {
    // Times Square: the faces on Broadway between 42nd and 47th, and the north faces just south of 42nd, are screens
    // Times Square: the walls on Broadway from 40th to 47th St, and on 7th Ave from 42nd, carry the screens
    vec2 rs; float sb = bway(p.xz, rs);
    bool onBw = and2(abs(abs(sb) - sel(sb > 0., 16., 26.)) < 1.5, abs(dot(n.xz, rs)) > .9);
    bool on7 = all(bvec3(abs(p.x - AX) < 17., n.x * (AX - p.x) > 0., p.z > 9.));
    bool tsF = and3(p.z > -170., p.z < 420., or2(onBw, on7));
    bool left = sel(onBw, float(sb < 0.), float(p.x < AX)) > .5;
    scr = tsF;
    sLo = sel(left, 13., 5.); sHi = min(h - 4., sel(left, 72., 82.)); sk = sel(left, .5, .8);
    uv.x = sel(onBw, dot(p.xz, vec2(-rs.y, rs.x)), sel(sideX, p.z, p.x));
    // Times Square's towers stay dark on the faces turned to the street (the screens win); their other faces are offices
    if (tsF) { pl = .12; WALL = .35; }
  } else if (id < 14) {                                   // the Empire State (refs: nyc.md, lighting spec)
    vec4 b = LM[id];
    float fu = sel(sideX, q.z, q.x), face = sel(n.z > .5, 1., .62);
    if (id < 6) {
      // dark limestone; windows in continuous vertical strips between aluminium mullions, about a third lit
      vec2 w = vec2(fu / 1.45, p.y / 3.75), fw = fract(w), iw = floor(w);
      float k = smoothstep(.8, 2.6, px / 1.45), strip = step(.24, fw.x) * step(fw.x, .76);
      float lit = step(.72, hash(iw + 7.) * .35 + hash(vec2(iw.y, floor(iw.x / 7.)) + 3.1) * .65) * (.4 + .6 * hash(iw + 1.3)) * strip * step(.22, fw.y) * step(fw.y, .9);
      // limestone piers in the sky light; the strips are glass over aluminium spandrels, both reflecting the sky
      float span = step(.9, fw.y) + step(fw.y, .22);
      vec3 stripC = mix(rfl * .7 + vec3(.004), amb * .3 + rfl * .9, span);
      return mix(vec3(.4, .39, .37) * vec3(dot(amb, vec3(.333))) * (1. + .6 * exp(-(p.y - 25.) / 40.)), stripC, mix(strip, .52, k))
        + vec3(1.2, 1.05, .8) * mix(lit, .085, k) * face * .8;
    }
    // floors 72 to 102: floodlit up from each setback, brightest just above the ledge; piers lit, bays half as bright
    float f = (p.y - b.z) / (b.w - b.z);
    float mf = (p.y - 320.) / 61.;
    float lift = sel(id == 6, .4 + .6 * exp(-f * 2.6), sel(id < 9, .1 + .5 * exp(-f * 9.), (.5 - .25 * mf) * step(p.y, 366.) + .06));
    float rib = sel(id > 8, aa(step(.45, fract(fu / .9)), .55, px, .9), aa(step(.62, fract(fu / 2.6)), .38, px, 2.6));
    float corner = smoothstep(.75, .95, abs(fu) / b.x);   // the corner piers catch the most light
    return vec3(.55, .52, .45) * amb * mix(.7, 1., rib) + vec3(1., .97, .88) * 1.25 * lift * mix(.25, 1., max(rib, corner)) * face;
  } else if (id < 17) {                                   // 4 Times Square
    if (id == 16) {                                       // the crown, with an H&M sign on every face
      float v = p.y - 222.;
      vec3 c = (vec3(.25, .25, .27) * amb + rfl * .4) * (.6 + .4 * aa(step(.5, fract(u / 3.)), .5, px, 3.)) + vec3(.05, .05, .056) * exp(-v / 6.);
      float board = step(abs(u), 13.5) * step(1., v) * step(v, 24.);
      float d = hm(vec2(u + 11.4, v - 8.) / 8.) * 8.;
      float letter = 1. - smoothstep(-.5, .5, d / max(px, .05));
      return mix(c, vec3(.003), board) + vec3(3.6, .17, .12) * letter * board;
    }
    bool sh = id == 14;
    scr = and2(sh, or2(n.x > .5, n.z > .5)); sLo = 5.; sHi = 58.; sk = .85;
    pl = sel(sh, .2, .35); tc = sel(sh, vec3(.95, .8, .65), vec3(.8, .92, 1.15)); mat = .9;
    add = sel(id == 15, vec3(.02, .026, .034), vec3(0.));
  } else if (id >= 28) {                                  // the Chrysler crown: stainless steel
    vec2 nh = normalize(n.xz); float uu = dot(q.xz, vec2(nh.y, -nh.x)), v = p.y;
    if (id == 28) {                                       // walls of tall arched windows, floodlit cool white
      float bay = abs(fract(uu / 3.1) - .5) * 2., top = 242. - 2. * bay * bay;
      float win = aa(step(bay, .45) * step(v, top), .3, px, 3.1);
      vec3 steel = vec3(.5, .52, .55) * amb + rfl * 1.1 + vec3(.3, .32, .34) * exp(-(v - 230.) / 6.);   // floodlit at the foot
      float pier = aa(step(.8, bay), .2, px, 3.1);
      return steel * (1. - .6 * win) * (1. + .5 * pier) + vec3(1.1, .95, .75) * .2 * win;
    }
    // seven nested arches per face, each carrying nine triangular windows that point outward, lit white
    float tri = 0., rib = 0., bend = 0.;
    for (int j = ZERO; j < 7; j++) {
      float yk = 244. + float(j) * 5.2, Rk = mix(12.2, 8.8, clamp((yk - 244.) / 18., 0., 1.)) - max(yk - 262., 0.) * .38;
      vec2 e2 = vec2(uu / Rk, (v - yk) / (Rk * 1.25));
      float e = length(e2), th = atan(e2.x, e2.y), e0 = 1. - 2.3 / Rk;
      float te = (e - e0) / (1. - e0), s = abs(fract(th / 3.1416 * 9. + .5) - .5) * 2.;
      float inb = step(0., te) * step(te, 1.) * step(yk, v);
      tri = max(tri, inb * step(s, (1. - te) * .55));
      rib = max(rib, step(yk, v) * smoothstep(.06, 0., abs(e - 1.)));
      bend = sel(inb > .5, te - .5, bend);
    }
    float k = smoothstep(.5, 2.5, px / 1.1);
    // each arch is a curved steel band: tilt the normal across it so the bands catch the zenith and the horizon in turn
    vec3 nb = normalize(n + vec3(0., 1., 0.) * bend * .9 * (1. - k));
    vec3 steel = vec3(.45, .47, .5) * skyLight(nb) + skyGrad(reflect(rd, nb)) * 1.2;
    return steel * (1. + rib * (1. - k)) + vec3(1.1, 1.05, .95) * mix(tri, .12 * step(v, 280.), k);
  } else if (and2(id >= 20, id < 22)) {                   // the MetLife slab: pale precast concrete, narrow windows
    pl = .2; mat = 1.7;
  } else if (id < 26) {                                   // the Chrysler Building's brick shaft
    pl = .3; mat = 1.6;                                  // white brick with dark window stripes
  } else if (id == 26) {                                  // One Vanderbilt: glass, terracotta spandrels, a lit crown
    pl = .3; mat = .9; tc = vec3(.9, .95, 1.05); add = vec3(.2, .15, .12) * amb * aa(step(.82, fract(p.y / 4.2)), .18, px, 4.2);
    if (p.y > 352.) return vec3(.55, .6, .72) * (.25 + .9 * smoothstep(352., 397., p.y)) * aa(step(.55, fract(u / 2.4)) * step(.3, fract(p.y / 9.)), .32, px, 2.4) + rfl * .8 + vec3(.12) * amb;
  } else { pl = .25; mat = .9; add = vec3(.03, .04, .06) * smoothstep(.75, 1., abs(u) / (31. - p.y * .024)); }  // One World Trade Center
  vec3 c;
  if (and3(scr, p.y > sLo, p.y < sHi)) c = screens(uv, seed * 7. + n.x * 3. + n.z, px2.x, ca) * sk * .62;   // they light the street, not shout
  else c = offices(uv, seed * 31. + float(id), px2, pl, WALL, amb, rfl, mat) * tc + add;
  if (p.y < 5.) c = shop(uv, seed, sel(id < 0, .55, .45), px2.x);
  c *= sel(sideX, .75, 1.);                               // the two faces of a corner differ
  float cz = h - p.y;                                     // cornices: a pale stone band under each roofline
  bool corn = and2(id < 0, h > 14.);                     // (not on the low shops)
  c = sel(and2(corn, cz < 1.6), vec3(.5, .47, .42) * amb * sel(cz < .5, .7, 1.15), sel(and2(corn, cz < 2.2), c * .45, c));
  return c + vec3(.045, .032, .028) * exp(-p.y / 30.);     // the street's light on the lower floors
}

// masts and spires: thin lines, coverage by pixel size; red beacons on the tips
vec3 masts(vec3 ro, vec3 rd, float maxT, vec3 col){
  for (int i = ZERO; i < 5; i++) {
    vec4 m = MS[i]; m.xy = sel(i == 0, EC.xz, m.xy);
    vec2 o = ro.xz - m.xy; float ta = -dot(o, rd.xz) / dot(rd.xz, rd.xz);
    if (or2(ta < 0., ta > maxT)) continue;
    vec3 pa = ro + rd * ta;
    float f = (pa.y - m.z) / (m.w - m.z);
    float r = mix(sel(i == 2, 2.6, 1.5), .3, f), w = max(r, ta * PX);
    vec3 mc = sel(i == 0, vec3(.1, .1, .11) + vec3(.9) * step(.9, fract(f * 4.)), sel(i == 2, vec3(.32, .31, .3) * (1. - f * .6), MC[i]));
    col = mix(col, mc, (1. - smoothstep(w * .5, w, length(o + rd.xz * ta))) * r / w * step(0., f) * step(f, 1.));
    vec3 tip = vec3(m.x, m.w, m.y) - ro; float a = length(cross(normalize(tip), rd));
    col += vec3(3., .15, .05) * (exp(-a * a / 2e-8) * 6. + exp(-a * 900.) * .2) * step(length(tip), maxT) * float(i != 2);
  }
  return col;
}

// Everything a ray meets above the street, shaded (unfogged). tmax: the street's distance, or 1e9.
vec3 trace(vec3 ro, vec3 rd, float tmax, int steps, out float dist){
  dist = tmax;
  vec3 n = vec3(0.), nn; vec2 info = vec2(0.);
  int id = -2;
  float tc = city(ro, rd, tmax, steps, nn, info);
  if (tc < dist) { dist = tc; n = nn; id = -1; }
  int lm = landmark(ro, rd, dist, nn);
  if (lm >= 0) { id = lm; n = nn; }
  vec3 col;
  // the street frame: poles, the steam stack, taxis
  vec3 roL = toL(ro), rdL = dirL(rd);
  int kind = 0;
  // (always traced, so nothing pops as the camera rises; the taxis' march starts only inside their shared box)
  float tp = props(roL, rdL); if (tp < dist) { dist = tp; kind = 1; }
  float ts = vcyl(roL, rdL, STK.xz, .32, 2.3); if (ts < dist) { dist = ts; kind = 2; }
  float tb = 0.; vec3 nb; float z0 = -.5 * uTime;
  bool inside = all(lessThan(abs(roL - vec3(5.75, .9, z0 - 74.)), vec3(7.25, .9, 86.)));
  bool hb = boxHit(roL, rdL, vec3(-1.5, 0., z0 - 160.), vec3(13., 1.8, z0 + 12.), tb, nb);
  if (or2(inside, hb)) {
    float t0 = sel(inside, 0., max(tb - .3, 0.));
    int ti; vec3 tnn; float tt = taxiMarch(roL + rdL * t0, rdL, min(dist, 140.) - t0, int(sel(steps > 60, 64., 24.)), ti, tnn) + t0;
    if (tt < dist) { dist = tt; kind = 3 + ti; n = tnn; }
  }
  vec3 p = ro + rd * dist, pL = toL(p), skyD = rd;
  float skyW = step(1e8, dist);
  col = vec3(0.);
  if (kind == 1) col = vec3(.008) + SPILL * .01;
  else if (kind == 2) {
    vec3 sn = normalize(vec3(pL.x - STK.x, 0., pL.z - STK.z));
    col = sel(fract(pL.y / .46) < .5, vec3(.9, .2, .02), vec3(.75, .74, .7)) * (.05 + .12 * max(sn.x, 0.) + .04 * max(sn.z, 0.)) * 1.5;
  } else if (kind >= 3) {                                // a taxi: clear-coat yellow, black trim, lit roof sign
    int tid = kind - 3; vec3 tn = n;
    vec3 q = taxiLocal(pL, tid);
    vec3 wq = vec3(abs(q.x) - .82, q.y - .34, abs(q.z) - 1.42);
    float wr = length(wq.yz);
    bool trim = or2(q.y < .48, and2(abs(q.z) > 2.3, q.y < .62)), glass = and2(q.y > .97, q.y < 1.38), tyre = wr < .36;
    vec3 alb = sel(tyre, sel(and2(wr < .2, abs(q.x) > .9), vec3(.25, .25, .26), vec3(.012)),   // tyres, rims
               sel(glass, vec3(.008), sel(trim, vec3(.015), vec3(.93, .47, .03))));             // glass, rocker panels and bumpers
    float spec = sel(tyre, .15, sel(glass, 1., sel(trim, .25, .7)));
    alb *= 1. - .35 * smoothstep(.06, 0., abs(q.y - .78)) * step(abs(q.x), .95);             // the shoulder crease
    vec3 diff = vec3(.05, .046, .05) + LAMP * .1 * max(tn.y, 0.) + SPILL * (.12 + .25 * max(tn.x, 0.)) * smoothstep(ZS - 20., ZS + 20., pL.z);
    float F = .04 + .96 * pow(1. - max(dot(tn, -rdL), 0.), 5.);
    vec3 rf = reflect(rdL, tn);
    vec3 env = SPILL * .9 * smoothstep(.0, .5, rf.x) * step(rf.y, .7) + vec3(.4, .3, .35) * smoothstep(.2, -.3, rf.y);
    bool roofSign = and3(q.y > 1.4, abs(q.x) < .36, abs(q.z - .3) < .14);
    col = sel(roofSign, vec3(2.4, 2.1, 1.6) * (.75 + .25 * step(.5, fract(q.x * 6.))), alb * diff * (1. - F) + env * F * spec);
    skyD = dirW(rf); skyW = sel(roofSign, 0., F * spec);
    float lamp = step(.7, q.y) * step(q.y, .92) * step(.5, abs(q.x)) * step(abs(q.x), .9), north = step(.5, taxiAt(tid).z);
    col += TAIL * lamp * step(2.25, q.z) * (1. - north);
    col += HEAD * step(.62, q.y) * step(q.y, .82) * step(.42, abs(q.x)) * step(abs(q.x), .86) * step(q.z, -2.25) * north;
  } else if (id >= -1) col = building(p, n, rd, dist, id, info.x, info.y);
  if (skyW > 0.) col += sky(skyD) * skyW;
  return col;
}


float taxiAO(vec3 p){
  float d = 1e9;
  for (int i = ZERO; i < 5; i++) { vec3 q = taxiLocal(vec3(p.x, .35, p.z), i); d = min(d, length(max(abs(q.xz) - vec2(.9, 2.3), 0.))); }
  return clamp(d / 1.1, .15, 1.);
}
// How wet the street is (puddles, and the rivers), with ripples where rain lands: drives the reflection taps.
float wet(vec3 p, float tG, out float rough, out vec2 rip){
  vec3 pL = toL(p);
  bool onB = and2(abs(pL.x - 6.) < 30., pL.z > -1700.), nearP = pL.z > ZS;
  float rr = sel(nearP, 13.5, 16.), rl = sel(nearP, -1.5, -4.), stD = abs(p.z - 80. * floor(p.z / 80. + .5));
  float puddle = clamp(smoothstep(.52, .66, fbz(p.xz * .17)) + .6 * smoothstep(1.4, 0., abs(pL.x - rr)) * float(and2(onB, or2(and2(pL.x > rl, pL.x < rr), stD < 9.))), 0., 1.);
  rip = vec2(0.);
  if (and2(tG < 25., puddle > .2)) {
    vec2 c = p.xz / .7, ci = floor(c), cf = fract(c) - .5;
    vec2 o = vec2(hash(ci), hash(ci + 1.3)) - .5;
    float ph = fract(uClock * 1.1 + hash(ci + 2.7)), rr2 = length(cf - o * .5);
    float ring = exp(-pow((rr2 - ph * .3) / .03, 2.)) * (1. - ph) * (1. - smoothstep(8., 20., tG)) * puddle;
    rip = (cf - o * .5) / max(rr2, 1e-3) * ring * .07;
  }
  bool land = landAt(p.xz);                               // the rivers
  rough = sel(land, mix(.035, .004, puddle), .14);   // open water: wind ripples
  return sel(land, puddle, 1.);
}
// The street, seen from anywhere: wet asphalt and paving near the camera, lamp pools and traffic from the air.
vec3 street(vec3 p, vec3 rd, float tG){
  vec3 pL = toL(p);
  float pg = tG * PX, pgz = pg / max(-rd.y, .02);
  float ak = sel(p.x >= 0., 280., 140.), ai = floor(p.x / ak + .5), aveD = abs(p.x - ai * ak);
  float stD = abs(p.z - 80. * floor(p.z / 80. + .5));
  bool onB = and2(abs(pL.x - 6.) < 30., pL.z > -1700.), nearP = pL.z > ZS;
  float rl = sel(nearP, -1.5, -4.), rr = sel(nearP, 13.5, 16.);
  bool xing = stD < 9.;
  bool road = or2(and2(onB, or2(and2(pL.x > rl, pL.x < rr), xing)), and2(!onB, or2(aveD < 12., xing)));
  vec3 alb = sel(road, vec3(.022, .022, .024), vec3(.05, .047, .046) * (.8 + .4 * aa(step(.06, fract(p.x / 1.2)) * step(.06, fract(p.z / 1.2)), .88, pg, 1.2)));
  float fz = mod(p.z + 9., 80.), paint = 0.;
  if (and3(road, onB, fz > 18.)) {
    for (int i = ZERO; i < 4; i++) {
      if (and2(nearP, i == 3)) break;
      float lx = sel(nearP, 2. + float(i) * 3.5, .8 + float(i) * 4.8);
      paint = max(paint, clamp((.07 - abs(pL.x - lx)) / pg + .5, 0., 1.) * min(.14 / pg, 1.) * aa(step(.55, fract(p.z / 9.)), .45, pgz, 9.));
    }
  }
  // crosswalks either side of each crossing, and the stop line
  float cw = step(abs(fz - 20.), 2.) + step(abs(fz - 78.), 2.);
  paint = max(paint, cw * aa(step(.5, fract(sel(onB, p.x, p.x + p.z) / 1.3)), .5, pg, 1.3) * float(road));
  paint = max(paint, step(abs(fz - 23.), .2) * float(and2(onB, road)));
  alb = mix(alb, vec3(.5, .5, .48), paint);
  vec3 col = vec3(0.);
  if (LOD > 0.) col = alb * groundLight(pL) * taxiAO(pL) * LOD;
  // from the air: 3000 K lamp pools along every kerb, and the avenues' traffic as head- and tail-light streaks
  float up = 1. - LOD;
  if (up > 0.) {
    float aCov = 1. - smoothstep(12. - pg, 12. + pg, aveD), sCov = 1. - smoothstep(9. - pg, 9. + pg, stD);
    float w = max(pg, 1.2);
    float lampA = exp(-pow(mod(p.z, 32.) - 16., 2.) / (w * w)) * exp(-pow(aveD - 11., 2.) / (w * w)) * 2.4 / w;
    float lampS = exp(-pow(mod(p.x, 30.) - 15., 2.) / (w * w)) * exp(-pow(stD - 8., 2.) / (w * w)) * 2.4 / w;
    vec3 g = vec3(1., .72, .45) * (.025 * max(aCov, sCov) + .3 * (lampA * aCov + lampS * sCov));
    float dir = sel(mod(ai, 2.) < .5, -1., 1.), u = p.x - ai * ak + 12., lane = floor(u / 3.4);
    float qz = (dir * p.z - uTime * 11. - lane * 13.7) / 24., cz = floor(qz), fq = fract(qz) * 24.;
    float on = step(.76, hash(vec2(cz, lane + ai * 7.))) * step(abs(u - 12.), 8.) * step(aveD, 12.);
    float wl = max(.5, pg), trail = smoothstep(0., max(.6, pgz), fq) * smoothstep(7., 1., fq) * min(1., 6. / max(pgz, 1.));
    g += sel(dir < 0., TAIL, HEAD * .4) * on * trail * exp(-pow(fract(u / 3.4) * 3.4 - 1.7, 2.) / (wl * wl)) * .5 / wl;
    col += (alb * .3 + g + vec3(.09, .065, .04) * smoothstep(1500., 5000., tG)) * up;   // far boroughs: a haze of lights
  }
  return sel(landAt(p.xz), col, vec3(.006, .007, .01));   // the rivers
}

// rain haze, densest near the street (scale height 300 m): the fraction of light lost over d metres
float haze(float y0, float dy, float d, float k){
  float a = exp(-y0 / 300.), dz = dy * d;
  return 1. - exp(-k * d * sel(abs(dz) < 1., a, 300. * (a - exp(-(y0 + dz) / 300.)) / dz));
}
vec4 render(vec2 fc){
  vec3 ro, rd = camRay(fc, ro);
  rd.x = sel(abs(rd.x) < 1e-5, 1e-5, rd.x); rd.z = sel(abs(rd.z) < 1e-5, 1e-5, rd.z);
  PX = tan(radians(uFov) * .5) * 2. / uRes.y;
  LOD = 1. - smoothstep(4., 60., uEye.y);
  EC = ESB1;
  float tG = sel(rd.y < 0., -ro.y / rd.y, 1e9);
  // one loop for the primary ray and the wet street's two reflection taps, so the trace is compiled once
  vec3 col = vec3(0.), L0 = vec3(0.), rc = vec3(0.), gp = ro + rd * tG;
  float dist = 0., refl = 0., puddle = 0., rough = 0.; vec2 rip = vec2(0.);
  float fk = mix(.0008, .00017, smoothstep(5., 200., uEye.y));
  vec3 fogC = mix(mix(skyGrad(normalize(vec3(rd.x, .01, rd.z))), skyGrad(normalize(vec3(rd.x, .25, rd.z))), .15), vec3(.075, .055, .06) + SPILL * .03 * smoothstep(0., .5, rd.x), LOD * .6);
  vec2 hj = uJitter + .5, rot = fract(52.9829189 * fract(vec2(dot(fc, vec2(.06711056, .00583715)), dot(fc + 5.588, vec2(.00583715, .06711056)))));
  bool ground = tG < 1e8;
  if (ground) {
    puddle = wet(gp, tG, rough, rip);
    float F = .02 + .98 * pow(1. - max(-rd.y, 0.), 5.);
    refl = F * mix(.75, 1., puddle) * mix(LOD, .5, step(.99, puddle) * (1. - LOD));
  }
  int passes = int(sel(refl > .01, 3., 1.));
  for (int b = ZERO; b < passes; b++) {
    if (and2(b == 1, dist < tG - .01)) break;   // the street is hidden: no reflection to trace
    vec2 u2 = fract(hj + rot + vec2(float(b) * .5, float(b) * .618));
    float a0 = u2.x * 6.283, rad = sqrt(u2.y);
    vec3 nr = normalize(vec3(cos(a0) * rad * rough * .5 + rip.x, 1., sin(a0) * rad * rough * 2.2 + rip.y));
    vec3 rfl = reflect(rd, nr); rfl.y = abs(rfl.y);
    bool prim = b == 0;
    vec3 o = sel(prim, ro, gp + vec3(0., .01, 0.)), d = sel(prim, rd, rfl);
    float dd; vec3 c = trace(o, d, sel(prim, tG, 1e9), int(sel(prim, mix(100., 120., LOD), 28.)), dd);
    vec3 gl = vec3(0.);
    if (LOD > 0.) gl = lights(toL(o), dirL(d), dd + .3, sel(prim, 0., rough * .5)) * LOD;
    float w = sel(prim, 0., .5);
    rc += (mix(c, fogC, haze(o.y, d.y, min(dd, 3000.), fk)) + gl) * w;
    col = sel(prim, c, col); L0 = sel(prim, gl, L0); dist = sel(prim, dd, dist);
  }
  col = masts(ro, rd, dist, col);   // masts and spires, seen directly only (their reflections are a few pixels)
  ground = and2(ground, dist >= tG - .01);
  if (ground) col = street(gp, rd, tG) * (1. - refl) + sel(passes > 1, rc, fogC) * refl;
  col = mix(col, fogC, max(haze(ro.y, rd.y, min(dist, 40000.), fk), smoothstep(6000., 16000., dist) * step(dist, 1e8)) * sel(dist > 1e8, .35 * LOD, 1.));   // the ground melts into the horizon
  // the crown blooms into the low cloud
  vec3 cr = normalize(vec3(EC.x, 300., EC.z) - ro);
  float ac = length(cross(cr, rd));
  col += vec3(1., .95, .85) * (exp(-ac * 70.) * .06 + exp(-ac * 14.) * .018);
  col += L0;
  if (LOD > 0.) { vec4 st = steam(toL(ro), dirL(rd), dist, fc); col = col * (1. - st.a * LOD) + st.rgb * LOD; }
  col += rain(ro, rd, dist) * (vec3(.16, .16, .18) + min(col, vec3(3.)) * .35) * mix(.035, .8, LOD);
  // isnan also keeps ANGLE compiling with IEEE strictness, which the sin-based hash's exact values depend on
  float lum = dot(col, vec3(.2126, .7152, .0722));
  col = mix(vec3(lum), col, .86) + vec3(.0018, .0024, .004) * (1. - smoothstep(0., .04, lum));   // less saturation; lifted cool shadows
  col = clamp(col, 0., 60.); if (any(isnan(col))) col = vec3(0.);
  return vec4(col, min(dist, 3000.));

}`

// Camera: hold on Broadway at eye height (drifting south at walking pace, tilted up for the crown), then from t = 10
// to 18 crane up and back to the Top of the Rock deck (30 Rockefeller Plaza, between 5th and 6th at 49th-50th St, 260 m),
// turning to the Empire State and closing from a 50 to a 20.3 degree lens (about 32 degrees across), N7's framing.
const ease = x => { x = Math.min(Math.max(x, 0), 1); return x * x * x * (x * (x * 6 - 15) + 10) }
const mix = (a, b, k) => a + (b - a) * k
export const nyc = {
  frag: nycFrag,
  grade: { bloom: 0.28, vignette: 0.32, grain: 0.03, ca: 0.001, exposure: 0.7, tint: [1.0, 0.99, 0.98] },
  camera(t) {
    const s = sway(t), ky = ease((t - 10) / 5.2), kxz = ease((t - 12.6) / 5.4), ka = ease((t - 10) / 8)
    const amp = 1 + 9 * ky   // the sway grows into a slow drift aloft
    // the street frame: on Broadway at 42nd St, a metre east of the lane, drifting south down Broadway
    const BD = [-0.3033, -0.9529], BR = [0.9529, -0.3033], O = [458.8, -18.2]
    const lx = -1 + s[0], lz = -t * 0.5
    const street = [O[0] + lx * BR[0] - lz * BD[0], O[1] + lx * BR[1] - lz * BD[1]]
    // then up Broadway to 45th and across to the 30 Rockefeller Plaza deck: a quadratic curve that keeps west of
    // 4 Times Square's mast and over the capped corridor
    const P1 = [520, 260], P2 = [150, 600], u = kxz
    const bz = (a, b, c) => (1 - u) * (1 - u) * a + 2 * u * (1 - u) * b + u * u * c
    const eye = [bz(street[0], P1[0], P2[0]), mix(1.55, 260, ky) + s[1] * amp, bz(street[1], P1[1], P2[1])]
    const yaw0 = Math.atan2(0.3033, 0.9529) + 0.017   // looking down Broadway
    const yaw = mix(yaw0, 4.8 * Math.PI / 180, ka) + s[0] * 0.006, pitch = mix(Math.atan(12.5 / 100), -1.3 * Math.PI / 180, ka) + s[1] * 0.006
    const target = [eye[0] - Math.sin(yaw) * Math.cos(pitch) * 100, eye[1] + Math.sin(pitch) * 100, eye[2] - Math.cos(yaw) * Math.cos(pitch) * 100]
    return { eye, target, fov: mix(50, 20.3, ka), focus: mix(30, 1500, ka), aperture: mix(0.008, 0, ka) }
  },
}
