import { COMMON, sway } from './common.js'

/*
 * Buffalo, winter dusk: across a snowy lawn on UB's South Campus to a resemblance of Hayes Hall. Proportions come from
 * the numbers at the top of refs/design/work-refs/buffalo.md (tower shaft width W = 9 m is the unit). Long four-storey
 * wings of rough grey limestone with end pavilions; a projecting buff ashlar centre pavilion with pilasters, arched
 * windows and a pediment; an attic block, then the square stone shaft, a white clock stage, an open octagonal belfry,
 * a dome, a lantern and a gold finial, floodlit from the attic roof. Big white cupolas ride the wing roofs. Building
 * coordinates: the wing front is z = 0, x along it, the tower on x = 0 (centre z = -6).
 * The building and the lamp posts are one SDF march (<= 128 steps, started at their bounding boxes, the tower and the
 * cupolas behind their own boxes); windows (with reveals by parallax), stone courses and clock dials are shading, each
 * faded to its mean before it gets smaller than a pixel.
 */
// Each bare tree's fork height and lean come from hash(vec2(sd, 2.)) and hash(vec2(sd, 1.)). While the tree loop was
// unrolled, sd was a constant and the HLSL compiler (ANGLE on D3D11) folded those two hashes on the CPU; on the GPU,
// sin() of so big an argument comes out different and the trees change shape. So they are folded here the way that
// compiler does it (the dot product in double, rounded once, then float32; checked against d3dcompiler_47), and the
// loop stays a loop.
const f32 = Math.fround
const hash = (x, y) => { const s = f32(Math.sin(f32(x * f32(127.1) + y * f32(311.7)))), v = f32(s * f32(43758.5453)); return f32(v - Math.floor(v)) }
const BARE_HASH = `const vec2 BH[6] = vec2[6](${[7, 1, 2, 3, 4, 5].map(sd => `vec2(${hash(sd, 2).toPrecision(9)}, ${hash(sd, 1).toPrecision(9)})`).join(', ')});`

const frag = /* glsl */ `${COMMON}
#define ZERO min(int(uTime), 0)                       // a loop bound the compiler can't see as constant, so it doesn't unroll
#define GD normalize(vec3(-.62, .03, -1.))          // where the sun went down: behind the building, left
const vec3 GLOW = vec3(1.2, .75, .38);
const vec3 LAMPC = vec3(2.2, 1.45, .75);
const vec3 SKYA = vec3(.075, .105, .17);             // blue-hour skylight on an up-facing surface (blue, not violet)
float PX;                                            // world size of a pixel per metre of distance

vec3 sky(vec3 rd){
  float y = max(rd.y, 0.), g = max(dot(rd, GD), 0.);
  vec3 c = mix(vec3(.15, .2, .3), vec3(.045, .08, .19), smoothstep(0., .2, y));
  c = mix(c, vec3(.008, .02, .065), smoothstep(.18, .75, y));
  c += GLOW * (pow(g, 8.) * .16 + pow(g, 40.) * .2) * (1. - smoothstep(0., .12, y));
  // a thin, broken snow-cloud deck, blue-grey, faintly warm toward the afterglow
  if (rd.y > .02) {
    vec2 q = rd.xz / rd.y * .6 + vec2(uClock * .006, 0.);
    float cl = smoothstep(.4, .78, fbm(q * vec2(.8, 1.6)));
    vec3 cc = mix(vec3(.03, .045, .085), vec3(.2, .16, .15), pow(g, 3.) * .7);
    c = mix(c, cc, cl * smoothstep(.06, .2, rd.y) * .7);
  }
  return c;
}
vec3 fogCol(vec3 rd){ vec3 h = sky(vec3(rd.x, .03, rd.z)); return mix(vec3(.07, .1, .17), h, .4); }

float sdBox(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.); }
// a hip roof on a rectangle |x|<L, |z|<D, rising H from its base at y = 0, all four slopes at one pitch
float sdHip(vec3 q, float L, float D, float H){
  float k = 1. / sqrt(H * H + D * D);
  float a = (abs(q.z) * H + q.y * D - H * D) * k, b = ((abs(q.x) - (L - D)) * H + q.y * D - H * D) * k;
  return max(max(a, b), -q.y);
}
// an octagonal prism about the y axis (iq), apothem r, half height h
float sdOct(vec3 p, float r, float h){
  const vec3 k = vec3(-.9238795325, .3826834323, .4142135623);
  p = abs(p.xzy);
  p.xy -= 2. * min(dot(k.xy, p.xy), 0.) * k.xy;
  p.xy -= 2. * min(dot(vec2(-k.x, k.y), p.xy), 0.) * vec2(-k.x, k.y);
  p.xy -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
  vec2 d = vec2(length(p.xy) * sign(p.y), p.z - h);
  return min(max(d.x, d.y), 0.) + length(max(d, 0.));
}
// a square prism with chamfered corners, half size b, chamfer leaving faces of width 2c
float sdCham(vec3 p, vec3 b, float c){ return max(sdBox(p, b), (abs(p.x) + abs(p.z) - b.x - c) * .7071); }
vec2 opU(vec2 a, vec2 b){ return a.x < b.x ? a : b; }

// the path: from the near lawn, lower left, to the centre door; lamp posts every 20 m on its right
const vec2 PA = vec2(-40., 165.), PB = vec2(0., 6.);
vec2 pathUV(vec2 xz){ vec2 d = normalize(PB - PA); vec2 r = xz - PA; return vec2(dot(r, d), dot(r, vec2(-d.y, d.x))); }
vec3 lampPos(int i){ vec2 d = normalize(PB - PA); float u = 8. + 20. * float(i);
  vec2 xz = PA + d * u + vec2(-d.y, d.x) * 2.6; return vec3(xz.x, 3.95, xz.y); }

const vec3 TC = vec3(0, 0, -6);                      // tower axis
// ids: 1 rough grey limestone, 2 slate roof, 3 white paint, 4 lamp iron, 5 lamp glass, 6 gold, 7 cream trim,
//      8 buff ashlar, 9 copper
vec2 tower(vec3 p){
  vec3 q = p - TC;
  vec2 r = vec2(sdBox(q - vec3(0, 27, 0), vec3(4.5, 5.5, 4.5)), 8.);                     // stone shaft 21.5..32.5
  r = opU(r, vec2(sdBox(q - vec3(0, 22.1, 0), vec3(4.75, .6, 4.75)), 7.));              // its plinth
  r = opU(r, vec2(sdBox(q - vec3(0, 32.95, 0), vec3(5.05, .45, 5.05)), 7.));             // its cornice
  vec3 u = vec3(abs(q.x) - 4.4, q.y - 34.05, abs(q.z) - 4.4);                            // urns on the four corners
  r = opU(r, vec2(min(length(u * vec3(1, .75, 1)) - .5, sdBox(u + vec3(0, .55, 0), vec3(.3, .2, .3))), 3.));
  r = opU(r, vec2(sdCham(q - vec3(0, 36.2, 0), vec3(3.2, 2.7, 3.2), 1.9), 3.));           // clock stage 33.4..38.9
  r = opU(r, vec2(sdCham(q - vec3(0, 39.2, 0), vec3(3.65, .32, 3.65), 2.2), 3.));
  vec3 b = q - vec3(0, 42.5, 0);                                                         // belfry 39.5..45.5
  float bel = sdOct(b, 2.8, 3.);
  float an = atan(b.z, b.x), sec = 6.2831853 / 8.;
  float a2 = mod(an + sec * .5, sec) - sec * .5;
  vec2 lo = vec2(sin(a2) * length(b.xz), b.y + 1.);                                     // across an opening, up
  float arch = max(abs(lo.x) - .62, lo.y - 1.5);
  arch = min(arch, length(lo - vec2(0, 1.5)) - .62);
  arch = max(arch, -lo.y - 1.4);
  bel = max(bel, -arch);
  bel = max(bel, -sdOct(b, 2.25, 2.6));                                                  // hollow, so the openings see through
  r = opU(r, vec2(bel, 3.));
  r = opU(r, vec2(sdOct(q - vec3(0, 45.75, 0), 3.15, .3), 3.));
  float dome = max(length((q - vec3(0, 46., 0)) / vec3(2.7, 3.2, 2.7)) - 1., 46. - q.y) * 2.7;
  r = opU(r, vec2(dome, 3.));
  r = opU(r, vec2(sdOct(q - vec3(0, 49.9, 0), .95, 1.3), 3.));                             // lantern
  r = opU(r, vec2(length((q - vec3(0, 51.2, 0)) / vec3(1.05, .9, 1.05)) - 1., 3.));
  r = opU(r, vec2(length(q - vec3(0, 52.5, 0)) - .38, 6.));
  r = opU(r, vec2(max(length(q.xz) - .07, abs(q.y - 53.3) - .8), 6.));
  return r;
}
// a white roof cupola (one each side, on the wing ridges): louvred base, cornice, dome, gold ball
vec2 cupola(vec3 c){
  vec2 r = vec2(sdBox(c - vec3(0, 22., 0), vec3(2.2, 2.6, 2.2)), 3.);
  r = opU(r, vec2(sdBox(c - vec3(0, 24.85, 0), vec3(2.55, .28, 2.55)), 3.));
  r = opU(r, vec2(max(length((c - vec3(0, 25.1, 0)) / vec3(2.05, 2.3, 2.05)) - 1., 25.1 - c.y) * 2.05, 3.));
  r = opU(r, vec2(length(c - vec3(0, 27.75, 0)) - .32, 6.));
  return r;
}
vec2 building(vec3 p){
  float ax = abs(p.x);
  vec2 r = vec2(sdBox(p - vec3(0, 8, -8), vec3(62, 8, 8)), 1.);                           // wings, |x| < 62
  vec3 e = vec3(ax - 56., p.y, p.z + 6.5);                                                 // end pavilions, out to z = 3
  r = opU(r, vec2(sdBox(e - vec3(0, 8, 0), vec3(6, 8, 9.5)), 1.));
  r = opU(r, vec2(sdBox(p - vec3(0, 15.6, -8), vec3(62.4, .42, 8.4)), 7.));               // cornice
  r = opU(r, vec2(sdBox(e - vec3(0, 15.6, 0), vec3(6.4, .42, 9.9)), 7.));
  r = opU(r, vec2(sdHip(p - vec3(0, 16, -8), 62.4, 8.4, 4.8), 2.));                       // low slate hip roofs
  r = opU(r, vec2(sdHip(e.zyx - vec3(0, 16, 0), 9.9, 6.4, 3.7), 2.));
  // the centre pavilion, out to z = 5: ashlar, pilasters, entablature, pediment, attic block
  float dP = sdBox(p - vec3(0, 11., -5.5), vec3(11.2, 11., 11.2));
  if (dP > .5) r = opU(r, vec2(dP, 8.)); else {
  r = opU(r, vec2(sdBox(p - vec3(0, 7.65, -5.5), vec3(10.5, 7.65, 10.5)), 8.));
  r = opU(r, vec2(sdBox(p - vec3(0, 5.25, -5.5), vec3(10.62, .22, 10.62)), 7.));           // belt over the rusticated storey
  float k = p.x - 2. - 4. * clamp(floor((p.x - 2.) / 4. + .5), -3., 2.);                   // pilasters at x = 4n + 2
  r = opU(r, vec2(sdBox(vec3(k, p.y - 10.3, p.z - 5.), vec3(.38, 4.85, .22)), 8.));
  r = opU(r, vec2(sdBox(p - vec3(0, 15.85, -5.5), vec3(10.85, .65, 10.85)), 7.));          // entablature 15.2..16.5
  float sl = (ax * 3.1 + (p.y - 16.5) * 10.9 - 3.1 * 10.9) / 11.33;                       // pediment slope
  r = opU(r, vec2(max(max(abs(p.z - 2.6) - 2.6, 16.45 - p.y), sl), 8.));
  r = opU(r, vec2(max(max(abs(p.z - 4.95) - .55, 16.4 - p.y), abs(sl + .05) - .32), 9.)); // copper raking cornice
  r = opU(r, vec2(sdBox(p - vec3(0, 19., -6.5), vec3(9.6, 2.5, 7.5)), 8.));                // attic 16.5..21.5
  r = opU(r, vec2(sdBox(p - vec3(0, 21.35, -6.5), vec3(10., .3, 7.9)), 7.));
  }
  // the steeple and the cupolas, each behind a bounding box
  float dT = sdBox(p - TC - vec3(0, 37.6, 0), vec3(5.6, 16.4, 5.6));
  r = opU(r, dT < .5 ? tower(p) : vec2(dT, 3.));
  vec3 c = vec3(ax - 36., p.y, p.z + 8.);
  float dC = sdBox(c - vec3(0, 24., 0), vec3(2.8, 4.2, 2.8));
  r = opU(r, dC < .5 ? cupola(c) : vec2(dC, 3.));
  return r;
}
vec2 lamps(vec3 p){
  vec2 uv = pathUV(p.xz);
  float k = clamp(floor((uv.x - 8.) / 20. + .5), 0., 7.);
  vec3 q = vec3(uv.x - 8. - 20. * k, p.y, uv.y - 2.6);
  float post = max(length(q.xz) - .06 - .07 * (1. - smoothstep(.2, .9, q.y)), q.y - 3.6);
  vec2 r = vec2(post, 4.);
  r = opU(r, vec2(sdBox(q - vec3(0, 3.95, 0), vec3(.17, .3, .17)), 5.));                // the lantern
  r = opU(r, vec2(max(length(q.xz) - .3 + (q.y - 4.25) * 1.2, abs(q.y - 4.35) - .1), 4.)); // its cap
  return r;
}
vec2 map(vec3 p){ return opU(building(p), lamps(p)); }

// the normal (four tetrahedron taps), then two-tap occlusion along it (darkens under cornices, in the corners where the
// pavilion meets the wings): six map() calls in one loop, so the compiler inlines map() once here, not six times
vec3 normalOccl(vec3 p, float t, out float ao){
  float e = max(.002 * t * PX * 400., .004), oa = 0.;
  vec3 n = vec3(0);
  for (int i = ZERO; i < 6; i++) {
    vec3 k = 2. * vec3((((i + 3) >> 1) & 1), ((i >> 1) & 1), (i & 1)) - 1.;
    if (i == 4) n = normalize(n);
    float o = i == 4 ? .6 : 1.8;
    float d = map(i < 4 ? p + k * e : p + n * o).x;
    if (i < 4) n += k * e * d;
    else if (i == 4) oa = .6 - d;
    else ao = clamp(1. - oa * .5 - (1.8 - d) * .22, .35, 1.);
  }
  return n;
}
vec2 boxHit(vec3 ro, vec3 rd, vec3 lo, vec3 hi){
  vec3 a = (lo - ro) / rd, b = (hi - ro) / rd, n = min(a, b), f = max(a, b);
  return vec2(max(max(n.x, n.y), max(n.z, 0.)), min(f.x, min(f.y, f.z)));
}

// detail fades to its mean once the feature is near a pixel: 1 = full detail, 0 = mean only
float fadeF(float size, float px){ return clamp(1.6 - px / size, 0., 1.); }

// inside an opening: l = (across, up) from its bottom centre, half width hw; arched above 'spring' if spring > 0
float inOpen(vec2 l, float hw, float top, float spring){
  float inside = step(abs(l.x), hw) * step(0., l.y);
  return spring > 0. ? inside * max(step(l.y, spring), step(length(vec2(l.x, l.y - spring)), hw)) : inside * step(l.y, top);
}
// a window seen in a wall: the ray continues 'dep' into the reveal to the glass (parallax); where it lands on the
// reveal instead, that is shadowed stone. Rooms vary: dark, warm lamp, warm white, the odd cool office, blinds down.
vec3 windowAt(vec2 l, vec2 rl, float rn, float hw, float top, float spring, vec2 cell, float px, vec2 panes,
              vec3 stone, float litP, out vec3 emit){
  emit = vec3(0.);
  vec2 g = l + rl * (.32 / max(rn, .15));
  float h = hash(cell + 3.7), h2 = hash(cell + 9.1), h3 = hash(cell + 1.3);
  float lit = step(h, litP);
  vec3 tint = h2 < .45 ? vec3(1., .5, .2) : (h2 < .85 ? vec3(1., .72, .45) : vec3(.8, .88, 1.));
  float ht = spring > 0. ? spring + hw : top;
  vec3 room = tint * 2. * (.45 + .8 * h3) * (.65 + .55 * clamp(g.y / ht, 0., 1.));
  float blind = step(.6, hash(cell + 5.2)) * step(1. - (.3 + .5 * hash(cell + 6.1)), g.y / ht);
  room = mix(room, tint * vec3(1.1, .95, .8) * 1.4 * (.6 + .4 * h3), blind);
  if (inOpen(g, hw - .02, top, spring) < .5) {                                            // the reveal
    emit = room * lit * .12;
    return stone * .45;
  }
  // glazing bars and the sash frame read dark against a lit room, faintly light against a dark one
  vec2 gu = vec2(g.x / (2. * hw) + .5, g.y / ht);
  vec2 pg = abs(fract(gu * panes) - .5);
  float bar = max(step(.5 - .05 * panes.x, pg.x), step(.5 - .05 * panes.y, pg.y));
  bar = max(bar, step(abs(gu.y - .5), .025) * step(panes.y, 7.));
  bar = max(bar, max(step(.45, abs(gu.x - .5)), step(.47, abs(gu.y - .5))));                // the sash frame
  float cov = mix(.74, 1. - bar, fadeF(.1, px));
  vec3 dark = vec3(.012, .018, .03) + vec3(.02, .03, .05) * h3;
  emit = mix(dark, room, lit) * cov;
  float edge = min(hw - abs(g.x), g.y);                                                   // the reveal's shadow on the glass
  emit *= .55 + .45 * smoothstep(0., .25, edge);
  return vec3(.5, .5, .48) * (1. - cov);
}

// rough coursed limestone (wings) or smooth buff ashlar (pavilion, tower): returns albedo
vec3 stoneAt(vec2 w, float y, float id, float px){
  float jointF = fadeF(.1, px), blockF = fadeF(.6, px);
  if (id == 1.) {
    float ch = .38 + .1 * hash(vec2(floor(y / .45), 2.)), row = floor(y / .45);
    float bx = w.x / (.7 + .5 * hash(vec2(row, 5.))) + row * .37;
    float jy = abs(fract(y / .45) - .5), jx = abs(fract(bx) - .5);
    float jm = smoothstep(.4, .48, max(jy, jx * .8));
    float blk = .82 + .32 * hash(vec2(floor(bx), row));
    vec3 c = vec3(.4, .385, .36) * mix(1., blk, blockF) * (1. - jm * .35 * jointF - .05 * (1. - jointF));
    return c * (.8 + .35 * fbm(w * .3 + y * .2)) * mix(vec3(1.), vec3(1.05, 1., .92), fbm(w * .05));
  }
  float rust = step(y, 5.03) * step(id, 8.5);
  float ch = rust > .5 ? .55 : .6, row = floor(y / ch);
  float bx = w.x / 1.4 + row * .5;
  float jm = smoothstep(.5 - (rust > .5 ? .12 : .04), .5, max(abs(fract(y / ch) - .5), abs(fract(bx) - .5) * (1. - rust)));
  vec3 c = vec3(.56, .5, .38) * mix(1., .93 + .12 * hash(vec2(floor(bx), row)), blockF);
  c *= 1. - jm * (rust > .5 ? .55 : .25) * jointF - (rust > .5 ? .08 : .03) * (1. - jointF);
  return c * (.86 + .22 * fbm(w * .12 + y * .1));
}

// the walls: stone, then the openings of each zone, with lintels and snow-topped sills
vec3 facade(vec3 p, vec3 n, vec3 rd, float px, float id, out vec3 emit){
  emit = vec3(0.);
  bool front = abs(n.z) > .7;
  float ax = abs(p.x), y = p.y;
  float s = front ? p.x : p.z;
  vec3 alb = stoneAt(vec2(s, 0.), y, id, px);
  alb *= mix(.7, 1., smoothstep(0., 2., y));                                              // damp at the snow line
  // the local frame of the wall: across, up, into it
  vec2 rl = front ? vec2(rd.x * sign(n.z), rd.y) : vec2(-rd.z * sign(n.x), rd.y);
  float rn = -dot(rd, n);
  float lx = 0., ly = -1., hw = .62, top = 2.4, spring = 0.; vec2 cell = vec2(0), panes = vec2(2, 6);
  bool on = false; float litP = .42;
  if (id == 1.) {
    // four storeys of six-over-six sash on a 4.2 m bay
    float fl = y < 4.4 ? 0. : (y < 8.3 ? 1. : (y < 12.1 ? 2. : 3.));
    float sill = fl == 0. ? 1.3 : (fl == 1. ? 5.1 : (fl == 2. ? 8.9 : 12.6));
    top = fl == 3. ? 1.9 : 2.45; ly = y - sill;
    if (front && p.z < 1.5) { lx = mod(ax - 10.5, 4.2) - 2.1; cell = vec2(floor((ax - 10.5) / 4.2), fl); on = ax > 11. && ax < 48.3; }
    else if (front) { lx = mod(ax - 50., 4.) - 2.; cell = vec2(20. + floor((ax - 50.) / 4.), fl); on = ax > 50.4 && ax < 61.6; }
    else if (ax > 61.5) { lx = mod(p.z + 16., 3.8) - 1.9; cell = vec2(40. + floor((p.z + 16.) / 3.8), fl); on = p.z < 2.4; }
    cell.x += sign(p.x) * 61.;
    // quoins up the corners of the end pavilions
    float edge = front ? (p.z > 1.5 ? min(abs(ax - 50.), abs(ax - 62.)) : abs(ax - 10.5)) : min(abs(p.z - 3.), abs(p.z + 16.));
    float qn = step(edge, mod(floor(y / .5), 2.) < 1. ? 1.1 : .65) * fadeF(.3, px) + step(edge, .85) * (1. - fadeF(.3, px)) * .7;
    alb = mix(alb, vec3(.5, .48, .44), qn * .8);
  } else if (y < 16.5 && p.z > -.5) {
    // the centre pavilion: arched openings in the rusticated storey, tall arched windows, square windows above
    if (front) {
      lx = p.x - 4. * clamp(floor(p.x / 4. + .5), -2., 2.); cell = vec2(floor(p.x / 4. + .5) + 90., 0);
      on = ax < 9.;
      if (y < 5.) { hw = .8; spring = 3.3; ly = y - .7; if (ax < 1.) { ly = y - .05; spring = 3.; hw = .95; } panes = vec2(3, 8); }
      else if (y < 10.6) { hw = .8; spring = 8.6; ly = y - 5.95; cell.y = 1.; panes = vec2(3, 9); }
      else { hw = .7; top = 1.9; ly = y - 11.5; cell.y = 2.; panes = vec2(2, 6); }
    } else { lx = p.z - 2.5; ly = y - (y < 5. ? 1. : (y < 10.6 ? 6.2 : 11.5)); top = y < 10.6 ? 2.4 : 1.9; on = true;
      cell = vec2(95. + sign(p.x), floor(y / 5.3)); }
  } else if (y < 21.5) {
    // the attic: an oculus each side of the tower
    if (front && p.z > .5) {
      vec2 o = vec2(ax - 6.5, y - 19.6);
      if (length(o) < .62) { float lit = step(hash(vec2(sign(p.x), 7.)), .7); emit = mix(vec3(.02, .025, .04), vec3(1., .72, .45) * .9, lit); return vec3(0.); }
      alb = mix(alb, vec3(.62, .58, .5), step(length(o), .85));
    }
  } else {
    // the tower shaft: one tall arched window a face, dark inside, its glazing bars catching the floodlight
    lx = front ? p.x : p.z - TC.z; ly = y - 24.; hw = 1.05; spring = 5.1; on = true; panes = vec2(4, 12);
    cell = vec2(99., 0); litP = 0.;
  }
  if (!on) return alb;
  // lintel (flat with a keystone, or an arch ring) and a sill carrying a line of snow
  float ht = spring > 0. ? spring + hw : top;
  float ring = spring > 0. ? step(ly, spring + hw + .35) * step(spring, ly) * step(hw, length(vec2(lx, ly - spring))) * step(length(vec2(lx, ly - spring)), hw + .3)
                           : step(abs(lx), hw + .25 - (ly - top) * .3) * step(top, ly) * step(ly, top + .42);
  ring = max(ring, step(abs(lx), .2) * step(ht - .1, ly) * step(ly, ht + .5));            // keystone
  alb = mix(alb, id == 1. ? vec3(.58, .56, .5) : vec3(.66, .6, .48), ring * .85);
  float sl = step(abs(lx), hw + .14) * step(-.16, ly) * step(ly, 0.);
  alb = mix(alb, vec3(.8, .84, .92), sl * (.5 + .5 * fadeF(.06, px)));
  float inside = inOpen(vec2(lx, ly), hw, top, spring);
  vec3 wemit;
  if (inside > .5) {
    alb = windowAt(vec2(lx, ly), rl, rn, hw, top, spring, cell, px, panes, alb, litP, wemit);
    emit = wemit;
  } else {
    // warm spill from lit rooms onto the stone round each window
    float d = length(max(abs(vec2(lx, ly - ht * .5)) - vec2(hw, ht * .5), 0.));
    emit = alb * vec3(1., .65, .35) * step(hash(cell + 3.7), litP) * exp(-d * 3.5) * .25;
  }
  return alb;
}

// the clock: a backlit white dial on each face of the clock stage, black numerals and hands, reading about twenty to six
vec3 clockDial(vec3 p, vec3 n, float px){
  if (abs(n.y) > .5 || max(abs(n.x), abs(n.z)) < .9) return vec3(0.);
  vec3 q3 = p - TC;
  vec2 q = vec2(abs(n.z) > .5 ? q3.x * sign(n.z) : -q3.z * sign(n.x), q3.y - 36.4);
  float r = length(q);
  if (r > 1.35) return vec3(0.);
  float f = fadeF(.06, px);
  float a = atan(q.x, q.y);                                                               // 0 = twelve, clockwise
  float tick = step(.88, r) * step(r, 1.02) * step(abs(fract(a / 6.2831853 * 12. + .5) - .5), .07);
  float mA = 40. / 60. * 6.2831853, hA = (5. + 40. / 60.) / 12. * 6.2831853;
  vec2 md = vec2(sin(mA), cos(mA)), hd = vec2(sin(hA), cos(hA));
  float hand = max(step(abs(dot(q, vec2(md.y, -md.x))), .05) * step(0., dot(q, md)) * step(dot(q, md), .95),
                   step(abs(dot(q, vec2(hd.y, -hd.x))), .07) * step(0., dot(q, hd)) * step(dot(q, hd), .6));
  float ink = mix(.12, max(tick, hand), f);
  vec3 face = vec3(.55, .57, .56) * (1. - ink * .92);
  return mix(face, vec3(.02), smoothstep(1.08, 1.14, r)) * step(r, 1.3);
}

// a bare deciduous tree on a camera-facing card: a leaning trunk, limbs that bend as they climb, side branches that
// bend once, and a twig field of short random strokes thickest near the branch ends. Returns coverage.
float sdSeg(vec2 p, vec2 a, vec2 b, out float h){ vec2 pa = p - a, ba = b - a; h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.); return length(pa - ba * h); }
float lineCov(float d, float w, float px){ float e = max(w, px * .5); return min(1., 2. * w / px) * (1. - smoothstep(e * .6, e + px * .5, d)); }
float limb(vec2 q, vec2 a, vec2 b, float wa, float wb, float px, inout float dmin){
  float h, d = sdSeg(q, a, b, h); dmin = min(dmin, d);
  return lineCov(d, mix(wa, wb, h), px);
}
// fh: this tree's hash(vec2(sd, 2.)) and hash(vec2(sd, 1.)), folded in JS (see BARE_HASH)
float bareTree(vec2 q, float H, float px, float sd, vec2 fh){
  float sc = H / 18., dmin = 1e9;
  float fork = H * (.26 + .14 * fh.x);
  vec2 top = vec2((fh.y - .5) * .12 * fork, fork);
  float a = limb(q, vec2(0, -.3), vec2(top.x * .4, fork * .5), .38 * sc, .3 * sc, px, dmin);
  a = max(a, limb(q, vec2(top.x * .4, fork * .5), top, .3 * sc, .25 * sc, px, dmin));
  a = max(a, lineCov(max(abs(q.x) - .45 * sc * (1. - q.y / .9), -q.y), 0., px) * step(q.y, .9));  // root flare
  vec2 cr = q - top - vec2(0, H * .3);
  if (length(cr * vec2(.85, 1.)) > H * .55) return a;
  for (int k = ZERO; k < 6; k++) {
    float fk = float(k), h1 = hash(vec2(fk, sd)), h2 = hash(vec2(sd, fk + 4.)), h3 = hash(vec2(fk + 9., sd));
    float th = (mod(fk, 2.) * 2. - 1.) * (.2 + .75 * h1);
    vec2 p0 = top - vec2(0, fork * .3 * h3 * step(2.5, fk));
    float len = H * (.42 + .15 * h2), w = .2 * sc * (.75 + .3 * h2);
    float reach = length(q - p0) - len * 1.45;                                               // this limb can't reach here
    if (reach > 0.) continue;
    for (int s = ZERO; s < 3; s++) {
      float fs = float(s);
      th = th * .8 + (hash(vec2(fk * 3. + fs, sd + 2.)) - .5) * .6;
      vec2 p1 = p0 + vec2(sin(th), cos(th)) * len * (.42 - fs * .06);
      a = max(a, limb(q, p0, p1, w, w * .68, px, dmin));
      for (int j = ZERO; j < 2; j++) {
        float sj = float(j) * 2. - 1., hb = hash(vec2(fs + fk * 7., float(j) + sd));
        float bt = th + sj * (.4 + .5 * hb), bl = len * (.26 - fs * .04);
        if (length(q - p1) > bl * 1.5) continue;
        vec2 bm = p1 + vec2(sin(bt), cos(bt)) * bl * .55, be = bm + vec2(sin(bt * .6), cos(bt * .6)) * bl * .5;
        a = max(a, limb(q, p1, bm, w * .42, w * .28, px, dmin));
        a = max(a, limb(q, bm, be, w * .28, w * .1, px, dmin));
        // twigs: a short fan off the side branch's end and its bend
        for (int m = ZERO; m < 3; m++) {
          float fm = float(m), ta = bt * .6 + (fm - 1.) * .55 + (hash(vec2(fm + fs, hb)) - .5) * .4;
          vec2 o = fm == 1. ? bm : be;
          a = max(a, limb(q, o, o + vec2(sin(ta), cos(ta)) * bl * (.3 + .2 * hash(vec2(hb, fm))), w * .1, w * .03, px, dmin));
        }
      }
      p0 = p1; w *= .68;
    }
  }
  // the fine twig mass we can't draw: a streaky dark haze hugging the branches, thinning out to the crown's edge
  float rr = length(cr * vec2(.85, 1.));
  float env = (1. - smoothstep(H * .25, H * .55, rr)) * exp(-dmin / (.9 * sc));
  float lace = noise(q * 3.5 / sc + sd) * noise(q * 9. / sc - sd);
  return max(a, env * mix(.3, .1 + 1.6 * lace, fadeF(.1 * sc, px)) * .7);
}
const vec4 TREES[6] = vec4[6](vec4(22., -40., 29., 7.), vec4(-46., 10., 27., 1.), vec4(46., 14., 28., 2.),
                              vec4(-58., 32., 26., 3.), vec4(-26., 50., 22., 4.), vec4(30., 56., 21., 5.)); // far to near
${BARE_HASH}

// the far treeline behind the campus, on a plane
float treeline(float x){ return 10. + fbm(vec2(x * .025, 1.)) * 9. + fbm(vec2(x * .2, 3.)) * 3.; }

vec4 render(vec2 fc){
  vec3 ro, rd = camRay(fc, ro);
  PX = tan(radians(uFov) * .5) * 2. / uRes.y;
  vec3 col; float dist = 4000.;

  // march the building and lamp posts, only inside their bounding boxes
  float tH = 1e9; float id = 0.;
  vec2 bb = boxHit(ro, rd, vec3(-63, 0, -17), vec3(63, 55, 6));
  vec2 lb = boxHit(ro, rd, vec3(-42, 0, 4), vec3(4, 4.6, 166));
  float t0 = min(bb.x < bb.y ? bb.x : 1e9, lb.x < lb.y ? lb.x : 1e9);
  float t1 = max(bb.x < bb.y ? bb.y : 0., lb.x < lb.y ? lb.y : 0.);
  if (t0 < 1e8) {
    float t = t0;
    for (int i = 0; i < 128; i++) {
      vec2 h = map(ro + rd * t);
      if (h.x < .0012 * t) { tH = t; id = h.y; break; }
      t += h.x * .9;
      if (t > t1) break;
    }
  }
  float tG = rd.y < 0. ? -ro.y / rd.y : 1e9;
  float tF = rd.z < 0. ? (-280. - ro.z) / rd.z : 1e9; vec3 pf = ro + rd * tF;

  if (tH < tG) {
    float ao; vec3 p = ro + rd * tH, n = normalOccl(p, tH, ao); dist = tH;
    float px = tH * PX;
    vec3 amb = mix(vec3(.055, .07, .1), SKYA * 1.2, n.y * .5 + .5);                            // snow bounce below, sky above
    amb += GLOW * .05 * max(dot(n, normalize(vec3(GD.x, .2, GD.z))), 0.);                 // afterglow on west faces
    vec3 emit = vec3(0.), alb;
    if (id == 1. || id == 8.) alb = facade(p, n, rd, px, id, emit);
    else if (id == 7.) {                                                                 // cream cornices: dentils, modillions
      alb = vec3(.76, .73, .66);
      float dn = step(.5, fract((abs(n.z) > .5 ? p.x : p.z) * 2.5)) * step(n.y, .3) * step(.5, fract(p.y * 1.3));
      alb *= mix(.92, 1. - dn * .4, fadeF(.15, px));
    }
    else if (id == 2.) {                                                                  // slate courses
      float sl = fadeF(.1, px) * step(.85, fract(p.y * 3.2));
      alb = vec3(.09, .095, .11) * (1. - sl * .5) * (.85 + .3 * noise(p.xz * 1.3));
    }
    else if (id == 3.) {
      alb = vec3(.74, .74, .71);
      vec3 q = p - TC;
      if (q.y > 33.4 && q.y < 38.9) emit = clockDial(p, n, px);
      if (abs(p.x) > 30.) {                                                               // cupola louvres
        vec2 c = vec2(abs(n.z) > .5 ? abs(p.x) - 36. : p.z + 8., p.y - 21.3);
        float d = max(abs(c.x) - .75, c.y - 1.); d = min(d, length(c - vec2(0, 1.)) - .75); d = max(d, -c.y - 1.3);
        if (d < 0. && abs(n.y) < .5) alb = vec3(.06, .065, .08) * (1. + fadeF(.06, px) * step(.5, fract(p.y * 4.)) * 2.);
      }
    }
    else if (id == 6.) alb = vec3(.9, .62, .22);
    else if (id == 9.) alb = vec3(.22, .38, .32);
    else if (id == 5.) { alb = vec3(0.); emit = LAMPC * 3.2; }
    else alb = vec3(.03, .03, .035);                                                       // black lamp iron
    // snow on anything facing up: roofs, cornices, ledges, the belfry sills and the top of the dome
    float fs = fbm(id == 2. ? p.xz * .35 + p.y * .7 : p.xz * .7);                         // one fbm call site, not two
    float sn = id == 2. ? smoothstep(.2, .5, fs + n.y * .5) : smoothstep(.5, .85, n.y + (fs - .5) * .5);
    alb = mix(alb, vec3(.9, .93, .98), sn * (id == 5. ? 0. : 1.));
    col = alb * amb * ao + emit + sn * vec3(.02, .03, .05);
    // floodlights on the attic roof wash the steeple from the front and below, falling off as it rises
    vec3 q = p - TC;
    // (one in front for the shaft, two on the shaft cornice for the white stages, as in the night photo)
    if (q.y > 21.7) for (int i = 0; i < 3; i++) {
      vec3 Lf = (i == 2 ? vec3(0, 17., 13.) : TC + vec3(i == 0 ? -4.4 : 4.4, 33.8, 4.6)) - p; float l2 = dot(Lf, Lf);
      col += alb * vec3(1., .93, .84) * (i == 2 ? 170. : 22. * step(33.3, q.y)) / max(l2, 20.) * max(dot(n, Lf * inversesqrt(l2)), 0.) * mix(.6, 1., ao);
    }
    // and low lamps in the forecourt light the pavilion's front from below
    if (p.z > -.6 && abs(p.x) < 11.5 && p.y < 21.6) {
      vec3 Lp = vec3(0, .4, 19.) - p; float l2 = dot(Lp, Lp);
      col += alb * vec3(1., .8, .6) * 110. / l2 * max(dot(n, Lp * inversesqrt(l2)), 0.) * ao;
    }
    // the gold catches the last of the afterglow
    if (id == 6.) col += vec3(1., .7, .3) * pow(max(dot(reflect(rd, n), GD), 0.), 4.) * 1.2;
    // contact darkening where walls meet the snow
    col *= .6 + .4 * smoothstep(0., 1.4, p.y);
  } else if (tG < 1e8) {
    vec3 p = ro + rd * tG; dist = tG;
    float px = tG * PX, nf = fadeF(.6, px);
    float h, hx, hz;                                                                       // three fbm taps, one call site
    for (int i = ZERO; i < 3; i++) {
      float v = fbm(p.xz * .09 + (i == 1 ? vec2(.08, 0) : i == 2 ? vec2(0, .08) : vec2(0)));
      if (i == 0) h = v; else if (i == 1) hx = v; else hz = v;
    }
    vec3 n = normalize(vec3((hx - h) * nf, .16, (hz - h) * nf));
    vec2 uv = pathUV(p.xz);
    float onPath = (1. - smoothstep(1.2, 1.45, abs(uv.y))) * step(-2., uv.x) * step(uv.x, 163.);
    onPath = max(onPath, (1. - smoothstep(12., 12.5, abs(p.x))) * step(p.z, 15.) * step(5.6, p.z));  // the forecourt
    float bank = smoothstep(1.3, 1.8, abs(uv.y)) * (1. - smoothstep(1.8, 3., abs(uv.y))) * step(uv.x, 163.);
    n = normalize(n - vec3(sign(uv.y) * bank * .15, 0, 0));
    // snow: white, blue in the skylight; the path: trodden snow over wet paving
    vec3 alb = mix(vec3(.9, .93, .98) * (.88 + .2 * h), vec3(.32, .33, .36) * (.6 + .6 * noise(p.xz * 2.)), onPath * .8);
    col = alb * mix(vec3(.02, .026, .04), SKYA * 1.15, n.y * .5 + .5);
    col += alb * GLOW * .035 * max(dot(n, normalize(vec3(GD.x, .3, GD.z))), 0.);
    // lamp pools: each lamp lights the snow round it, and makes a soft streak on the wet path
    for (int i = 0; i < 8; i++) {
      vec3 L = lampPos(i) - p; float l2 = dot(L, L);
      if (l2 > 900.) continue;
      vec3 Ln = L * inversesqrt(l2);
      col += alb * LAMPC * 7. / l2 * max(dot(n, Ln), 0.);
      col += LAMPC * pow(max(dot(reflect(rd, vec3(0, 1, 0)), Ln), 0.), 60.) * onPath * .35 * 14. / l2;
    }
    // warm spill from the ground-floor windows and the forecourt lamps onto the snow before the building
    col += alb * vec3(1., .65, .35) * .04 * exp(-max(p.z, 0.) * .3) * step(abs(p.x), 62.) * step(-1., p.z);
    vec3 Lp = vec3(0, .4, 14.) - p; col += alb * vec3(1., .78, .55) * 1.2 / (1. + dot(Lp, Lp) * .08);
    // a few sparkles in the near snow
    float sp = step(.997, hash(floor(p.xz * 18.))) * fadeF(.05, px) * (1. - onPath);
    col += vec3(.9, .95, 1.1) * sp * .6;
  } else {
    col = sky(rd);
    float top = tF < 1e8 ? treeline(pf.x) : 0.;
    if (tF < 1e8 && pf.y < top + 2.5) {
      // a soft canopy edge: twig crowns thin out into the sky over the top few metres
      float cov = 1. - smoothstep(top - 2.5, top + 2.5, pf.y + (fbm(pf.xy * vec2(.9, .6)) - .5) * 4.);
      col = mix(col, vec3(.025, .035, .06), cov);
      dist = cov > .5 ? tF : 4000.;
    }
  }

  // fog with distance: snow in the air thickens it
  float f = 1. - exp(-min(dist, 1500.) * .002);
  vec3 fogC = fogCol(rd);
  col = mix(col, fogC, dist > 1400. ? 0. : f);

  // bare trees, far to near, each fogged at its own distance
  for (int i = ZERO; i < 6; i++) {
    vec4 tr = TREES[i];
    vec3 base = vec3(tr.x, 0, tr.y);
    vec3 nrm = normalize(vec3(ro.x - base.x, 0, ro.z - base.z));
    float den = dot(rd, nrm); if (abs(den) < 1e-4) continue;
    float tt = dot(base - ro, nrm) / den; if (tt < 0. || tt > dist) continue;
    vec3 q = ro + rd * tt - base;
    vec2 cq = vec2(dot(q, vec3(-nrm.z, 0, nrm.x)), q.y);
    if (abs(cq.x) > tr.z * .62 || cq.y > tr.z * 1.05) continue;
    float a = bareTree(cq, tr.z, tt * PX, tr.w, BH[i]);
    vec3 tc = vec3(.009, .0095, .012) + vec3(.006, .009, .016) * smoothstep(0., tr.z, cq.y);              // near-black against the blue
    tc = mix(tc, fogC, 1. - exp(-tt * .002));
    col = mix(col, tc, a);
    if (a > .3) dist = tt;
  }

  // lamp heads and the door sconces glow through the falling snow
  float halo = 0.;
  for (int i = 0; i < 10; i++) {
    vec3 L = i < 8 ? lampPos(i) : vec3(i == 8 ? -1.7 : 1.7, 2.9, 5.5);
    vec3 to = L - ro; float tl = dot(to, rd);
    if (tl < 0. || tl > dist + 1.) continue;
    float ad = length(to - rd * tl) / tl;                                                    // angle off the ray
    halo += exp(-ad * ad * 4e4) * (i < 8 ? .5 : 1.) + exp(-ad * 45.) * .05;
  }
  col += LAMPC * halo;
  float fl = snow(ro, rd, dist);
  col += mix(vec3(.75, .82, .95), vec3(1.6, 1.1, .6), min(halo * 3., 1.)) * fl * .42;
  col = clamp(col, 0., 60.); if (any(isnan(col))) col = vec3(0.);
  return vec4(col, dist);
}`

// Camera: on the lawn across the quad (as in the B1 / B5 photos), a slow drift left to right; tower a little right of centre.
export const buffalo = {
  frag,
  grade: { bloom: 0.34, vignette: 0.3, grain: 0.035, exposure: 1.05, tint: [0.98, 1, 1.02] },
  camera(t) {
    const s = sway(t), x = -10 + t * 0.25 + s[0]
    return { eye: [x, 1.7 + s[1], 105], target: [x + 2.5, 17.5, -6], fov: 40, focus: 110, aperture: 0.005 }
  },
}
