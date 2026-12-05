import { COMMON, sway } from './common.js'

/*
 * Work scene: remote, blue hour. A small log cabin at the edge of a snowy spruce/fir forest, right of centre and half
 * hidden in the trees; one warm window is the only warm thing in the frame. Notes: refs/design/work-refs/remote.md.
 * One SDF march (<= 128 steps) over: the cabin (round-log walls with crossed, overhanging corners, chinking, a steep
 * snow-loaded roof, a stone chimney), five placed trees, and a forest from two interleaved grids of cells (one tree per
 * cell, hashed height, width, type and jitter). The ground is a plane hit in closed form; the far treeline and the ridge
 * are heightfields on planes. Branch whorls fade to their mean once a whorl is smaller than a pixel.
 * Lights are numbers: sky 0.05-0.35, snow about 0.25, the window HDR ~4 warm.
 */
const frag = /* glsl */ `${COMMON}
#define PI 3.14159265
#define ZERO min(int(uTime), 0)   // a loop bound the compiler can't see as constant, so it doesn't unroll
const vec3 FOGC = vec3(.17, .21, .37);
const vec3 WARM = vec3(1., .56, .26);

vec3 sky(vec3 rd){
  float y = max(rd.y, 0.);
  vec3 c = mix(vec3(.25, .30, .50), vec3(.03, .05, .14), pow(y, .38));
  float g = max(dot(normalize(rd.xz + 1e-4), normalize(vec2(-.8, -.6))), 0.);
  c += vec3(.10, .05, .05) * pow(g, 3.) * exp(-y * 10.);          // the last of the afterglow, low on the left
  return c;
}
// sky light arriving on a surface facing n (soft, from above; snow bounce from below)
vec3 skyIrr(vec3 n){ return mix(vec3(.07, .085, .14), vec3(.21, .26, .44), .5 + .5 * n.y) + vec3(.05, .045, .06) * max(dot(n, normalize(vec3(-.6, .35, -.7))), 0.); }

float sdBox(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.); }

// ---- the cabin, in its own frame: long axis x, front wall at +z ----
const vec3 CAB = vec3(8.5, 0., -42.);
const float YAW = -.32;
const float L = 3.4, D = 2.4, LR = .16, LH = .29, HW = 2.78;     // half length, half depth, log radius, course, wall top
const float PITCH = .7, RY = 4.85;                                  // roof pitch (rad), ridge height
vec3 toCab(vec3 p){ vec3 q = p - CAB; float c = cos(YAW), s = sin(YAW); return vec3(c * q.x + s * q.z, q.y, -s * q.x + c * q.z); }
vec3 toWorldDir(vec3 v){ float c = cos(YAW), s = sin(YAW); return vec3(c * v.x - s * v.z, v.y, s * v.x + c * v.z); }
const vec3 WIN = vec3(.9, 1.45, 0.);                                // window centre (x, y) on the front wall
const vec2 WSZ = vec2(.5, .44);
const vec3 CHIM = vec3(-(L + .55), 0., .3);

int gId;      // what map() found nearest: 1 tree, 2 log, 3 chinking/glass, 4 roof, 5 roof snow, 6 stone, 7 gable boards
vec4 gTree;   // tree: whorl phase, lobe, height fraction, depth into the crown
float gPx;    // world size of one pixel at the current march distance
vec3 gRd; bool gMarch;   // the ray, while marching (cells clamp the step to the cell exit)
float gHit;   // true distance to geometry (the step may be shorter: a cell exit is not a surface)

float cabin(vec3 q, inout float best){
  // logs along x (front and back walls) and along z (gable walls), half a course apart so the corners interlock
  float kx = clamp(floor((q.y - LR) / LH + .5), 0., 8.);
  float hx = hash(vec2(kx, sign(q.z)));
  float lx = max(length(vec2(q.y - LR - kx * LH, abs(q.z) - D)) - LR - (hx - .5) * .03, abs(q.x) - (L + .5 - hx * .2));
  float kz = clamp(floor((q.y - LR) / LH), 0., 8.);
  float hz = hash(vec2(kz + 20., sign(q.x)));
  float lz = max(length(vec2(q.y - LR - (kz + .5) * LH, abs(q.x) - L)) - LR - (hz - .5) * .03, abs(q.z) - (D + .5 - hz * .2));
  float logs = max(min(lx, lz), q.y - HW);
  float fill = sdBox(q - vec3(0, HW * .5, 0), vec3(L + .1, HW * .5, D + .1));   // chinking behind the logs
  float cut = sdBox(q - vec3(WIN.x, WIN.y, D + .3), vec3(WSZ, .45));            // the deep-set window
  logs = max(logs, -cut); fill = max(fill, -cut);
  // roof: two slabs at the pitch, then the snow on them with a rounded, overhanging lip
  float sp = sin(PITCH), cp = cos(PITCH);
  float dd = abs(q.z) * sp + (q.y - RY) * cp;
  float ext = max(abs(q.x) - (L + .85), abs(q.z) - (D + .75));
  float roof = max(abs(dd + .09) - .09, ext);
  float sn = dd - .42 + .05 * sin(q.x * 1.3 + 1.) * cp, se = max(abs(q.x) - (L + .95), abs(q.z) - (D + .88)) + .14;
  float snow = max(length(max(vec2(sn + .14, se), 0.)) + min(max(sn + .14, se), 0.) - .14, -dd);
  float gable = max(max(abs(q.x) - (L + .02), abs(q.z) - D), max(dd + .12, HW - .2 - q.y));
  // a fieldstone chimney outside the left gable, narrowing above the firebox
  vec3 c = q - CHIM;
  float chim = min(sdBox(c - vec3(0, .8, 0), vec3(.55, .8, .68)), sdBox(c - vec3(0, 3.3, 0), vec3(.36, 3.3, .44))) - .03;
  float d = min(min(logs, fill), min(min(roof, snow), min(gable, chim)));
  if (d < best) {
    best = d;
    gId = d == fill ? 3 : d == logs ? 2 : d == roof ? 4 : d == snow ? 5 : d == chim ? 6 : 7;
  }
  return d;
}

// ---- trees: a narrow spire of drooping whorls; each whorl reaches out unevenly ----
float tree(vec3 q, float H, float R, float sd, inout float best){
  float rho = length(q.xz);
  float sl = 1.25 * R / (1.3 * H);                                 // the whole crown fits a cone: cheap, full-size steps past tips
  float bound = max((rho - sl * (1.3 * H - q.y)) / sqrt(1. + sl * sl), max(-q.y, q.y - H));
  if (bound > best) return bound;
  float k = clamp(q.y / H, 0., 1.);
  float fir = step(.62, sd);                                        // subalpine fir: narrower, more columnar
  float prof = R * mix(pow(1. - k, 1.05), .8 * pow(1. - k, .72), fir);
  float s = .45 + .025 * H;
  vec2 dir = q.xz / max(rho, 1e-3);
  float ph = (q.y + rho * .6) / s + sd * 13. + .45 * noise(dir * 1.4 + sd * 7.);   // whorls droop outward and tilt unevenly
  float tier = floor(ph), f = ph - tier;
  float lob = noise(dir * 3.1 + vec2(tier * 1.73, tier * .91 + sd * 31.));
  float amp = 1. - smoothstep(s * .25, s * 1.2, gPx);              // fade the whorls to their mean before sub-pixel
  float fine = (noise(dir * 7.5 + vec2(q.y * 2.3, sd * 9.)) - .5) * (1. - smoothstep(.04, .15, gPx));
  float m = (.64 + .36 * pow(1. - f, 1.8)) * (.62 + .6 * lob) + fine * .35;   // tips spread widest at a whorl's lower edge
  m = mix(.86, m, amp);
  float d = max(rho - prof * m, -q.y) * .5;
  d = max(d, q.y - H);
  if (d < best) { best = d; gId = 1; gTree = vec4(mix(.55, f, amp), mix(.5, lob, amp), k, rho / max(prof, 1e-3)); }
  return d;
}

// forest density by cell centre: the edge runs diagonally behind the cabin and far back on the left
float forestProb(vec2 c, out float edge){
  float e = -c.y - (58. - 1.25 * c.x) + (noise(c * .045) - .5) * 18.;
  edge = smoothstep(-6., 14., e);
  float pr = .92 * edge;
  pr *= step(9.5, length(c - CAB.xz)) * step(-c.y, 128.);               // keep the cabin clear; the treeline takes over far out
  return pr * step(-c.y, 400.) * step(20., -c.y + c.x * .4);         // nothing near the camera
}
// placed trees: x, z, height, radius (a select chain: a const array indexed in a loop compiles slower here)
vec4 placed(int i){
  return i == 0 ? vec4(3.4, -48.5, 15., 2.5) : i == 1 ? vec4(14., -47., 19., 2.8) : i == 2 ? vec4(12.6, -38.2, 7., 1.5)
    : i == 3 ? vec4(16.4, -27., 21., 3.3) : vec4(-21., -95., 7., 1.5);
}

float map(vec3 p){
  float best = 1e9; gId = 0;
  if (length(p - CAB - vec3(0, 2.5, 0)) < 8.5 + best) cabin(toCab(p), best);
  // the forest only grows past its edge line (noise and cell jitter included): cross the clearing in big steps
  float reg = max((p.z - 1.25 * p.x + 43.) / 1.6 - 6.5, max(-134. - p.z, p.y - 26.));
  // the first placed tree stays outside the loop: best is still 1e9 there, so it is always evaluated in full, and with
  // its constants folded that is about 0.2 ms a frame cheaper; the other four rarely pass their bound
  tree(p - vec3(3.4, 0., -48.5), 15., 2.5, .11, best);
  for (int i = 1 + ZERO; i < 5; i++) { vec4 t = placed(i); tree(p - vec3(t.x, 0., t.y), t.z, t.w, fract(float(i) * .37 + .11), best); }
  if (gMarch && reg > 1.) { gHit = best; return min(best, reg); }
  // one cell from each of two interleaved forest grids
  float res = 1e9;
  for (int i = ZERO; i < 2; i++) {
    vec2 off = i == 0 ? vec2(0) : vec2(4.5, 3.1); float seed = i == 0 ? 11.3 : 47.9, CS = 9.;
    vec2 pp = p.xz - off;
    vec2 cid = floor(pp / CS), lc = pp - (cid + .5) * CS;
    // while marching, never step past where the ray leaves this cell (trees are confined to their cells)
    vec2 sg = vec2(gRd.x >= 0. ? 1. : -1., gRd.z >= 0. ? 1. : -1.);
    vec2 ex = (sg * CS * .5 - lc) / (sg * max(abs(gRd.xz), 1e-4));
    float db = gMarch ? min(ex.x, ex.y) + .05 : 1e9;
    vec2 cc = (cid + .5) * CS + off;
    float edge, pr = forestProb(cc, edge);
    float h1 = hash(cid + seed), h2 = hash(cid + seed + 4.7), h3 = hash(cid + seed + 9.1), h4 = hash(cid + seed + 2.9);
    if (h1 > pr) { res = min(res, max(db, p.y - 26.)); continue; }
    float H = mix(5., 25., h2 * (.35 + .65 * edge)) ;
    float R = min(H * mix(.15, .22, h3), CS * .5 - .3);
    vec2 o = (vec2(h3, h4) - .5) * 2. * (CS * .5 - R - .15);
    float d = tree(vec3(lc.x - o.x, p.y, lc.y - o.y), H, R, h4, best);
    res = min(res, max(min(d, db), p.y - 26.));
  }
  gHit = best;
  return min(best, res);
}

// window light: a warm point just outside the glass that only shines outward
vec3 winPos(){ return CAB + toWorldDir(vec3(WIN.x, WIN.y, D + .35)); }
vec3 winLight(vec3 p, vec3 n){
  vec3 L = winPos() - p; float d2 = dot(L, L); L *= inversesqrt(d2);
  float emit = max(dot(-L, toWorldDir(vec3(0, 0, 1))), 0.);
  return WARM * 12. * max(dot(n, L), 0.) * emit / (d2 + .4);
}

// the far treeline (spires on a plane) and a soft ridge behind it
float treeline(float x){
  float c = floor(x / 3.2), h = 0.;
  for (int i = -1; i <= 1; i++) {
    float ci = c + float(i), r = hash(vec2(ci, 5.));
    float cx = (ci + .2 + .6 * hash(vec2(ci, 8.))) * 3.2, hh = 7. + 13. * r * r + 5. * noise(vec2(ci * .07, 2.));
    h = max(h, hh * (1. - pow(abs(x - cx) / (1.6 + 2.6 * hash(vec2(ci, 3.))), 1.1)));
  }
  return max(h, 6. + 2. * noise(vec2(x * .3, 1.))) + (noise(vec2(x * 2.7, 4.)) - .5) * 1.6;   // ragged tips over a dense lower band
}
float ridge(float x){ return 55. + 90. * fbm(vec2(x * .0016 + 3., 1.)) + 6. * noise(vec2(x * .05, 3.)); }

vec4 render(vec2 fc){
  vec3 ro, rd = camRay(fc, ro);
  float pxk = tan(radians(uFov) * .5) * 2. / uRes.y;
  float tG = rd.y < 0. ? -ro.y / rd.y : 1e9;
  float tMax = min(tG, 150.);

  float t = .5; bool hit = false; gRd = rd; gMarch = true;
  for (int i = ZERO; i < 128; i++) {
    vec3 p = ro + rd * t;
    if ((p.y > 26. && rd.y > 0.) || (p.z < -135. && rd.z < 0.)) break;
    gPx = t * pxk;
    float d = map(p);
    if (gHit < gPx * .6) { hit = true; break; }
    t += d;
    if (t > tMax) break;
  }
  gMarch = false;
  // every map() after the march sits in this one loop, so the compiler inlines map() twice in all, not nine times:
  // 0 out of steps right at a tree: take it; then on a hit 1-4 the normal (tetrahedron taps), 5 the material, 6 occlusion;
  // on a miss, 6 occlusion on the ground
  float tT = rd.z < 0. ? (-140. - ro.z) / rd.z : 1e9;
  float tR = rd.z < 0. ? (-850. - ro.z) / rd.z : 1e9;
  vec3 pT = ro + rd * tT, pR = ro + rd * tR;
  vec3 p = ro + rd * t, n = vec3(0);
  int id = 0, miss = 0; vec4 tr = vec4(0); float ao = 1.;
  for (int i = ZERO; i < 7; i++) {
    vec3 q, e = vec3(0);
    if (i == 0) { if (hit || t >= tMax) continue; q = p; }
    else if (!hit) {
      if (i == 1) miss = tT < tG && pT.y < treeline(pT.x) ? 1 : tR < tG && pR.y < ridge(pR.x) ? 2 : tG < 1e8 ? 3 : 4;
      if (i != 6 || miss != 3) continue;
      gPx = tG * pxk; q = ro + rd * tG + vec3(0, .8, 0);
    } else if (i < 5) {
      if (i == 1) gPx = t * pxk;
      int j = i - 1;
      e = 2. * vec3((((j + 3) >> 1) & 1), ((j >> 1) & 1), (j & 1)) - 1.;
      q = p + e * max(.004, gPx * .5);
    } else if (i == 5) { n = normalize(n); q = p; }
    else q = p + n * .45;
    float d = map(q);
    if (i == 0) hit = d < gPx * 3.;
    else if (!hit) ao = .45 + .55 * clamp(d / 1.6, 0., 1.);
    else if (i < 5) n += e * d;
    else if (i == 5) { id = gId; tr = gTree; }
    else ao = clamp(d / .45, 0., 1.) * .6 + .4;
  }

  vec3 col; float dist;
  if (hit) {
    dist = t;
    vec3 irr = skyIrr(n) * ao + winLight(p, n);
    vec3 alb;
    if (id == 1) {
      // dark needles; snow clumps on the upper face of each whorl, more on top; darker deep in the crown
      float cf = 1. - smoothstep(.03, .12, gPx);
      float clump = mix(.5, noise(p.xz * 9. + p.y * 5.3), cf);
      float sn = smoothstep(.35, .85, n.y + (clump - .5) * .7 * cf) * (.45 + .55 * tr.y) * smoothstep(.35, .8, tr.w);
      alb = mix(vec3(.02, .03, .027), vec3(.8, .84, .94), sn * .8);
      alb *= mix(.35, 1., smoothstep(.55, 1., tr.w)) * (.8 + .4 * noise(p.xz * 4. + p.y * 6.) * cf + .2 * (1. - cf));
    } else {
      vec3 q = toCab(p), nq = vec3(cos(YAW) * n.x + sin(YAW) * n.z, n.y, -sin(YAW) * n.x + cos(YAW) * n.z);
      if (id == 2) {
        float endGrain = step(.8, abs(abs(q.x) > L + .15 ? nq.x : abs(q.z) > D + .15 ? nq.z : 0.));
        alb = vec3(.085, .062, .045) * (.75 + .5 * noise(vec2(q.x + q.z, q.y * 7.) * 3.));
        alb = mix(alb, vec3(.24, .19, .13), endGrain);              // pale cut ends at the corners
        if (nq.y > .55) alb = vec3(.75, .8, .9);                    // snow on the top of each log end
      } else if (id == 3) {
        alb = vec3(.42, .40, .37);                                  // chinking
        vec2 w = vec2(q.x - WIN.x, q.y - WIN.y);
        if (abs(w.x) < WSZ.x && abs(w.y) < WSZ.y && q.z < D) {
          // the window: a warm room behind small panes
          col = vec3(6., 3.3, 1.5) * (.75 + .25 * smoothstep(.5, -.3, w.y)) * (.8 + .2 * noise(w * 6.));
          if (abs(w.x) < .025 || abs(w.y + .02) < .022 || abs(w.x) > WSZ.x - .05 || abs(w.y) > WSZ.y - .05) col *= .05;
          alb = vec3(-1.);
        }
      } else if (id == 4) alb = vec3(.05, .045, .045);               // the underside of the eaves
      else if (id == 5) alb = vec3(.8, .84, .93) * (.92 + .08 * noise(q.xz * 3.));
      else if (id == 6) {
        vec2 st = vec2(q.y * 3.2, (q.x + q.z) * 2.6);
        alb = vec3(.16, .155, .16) * (.6 + .6 * noise(st + floor(st.x) * 1.7)) * (.8 + .2 * smoothstep(.0, .1, abs(fract(st.x) - .5)));
        if (nq.y > .6) alb = vec3(.75, .8, .9);
      } else alb = vec3(.06, .05, .04) * (.8 + .4 * step(.5, fract((q.z + 9.) * 4.)));   // vertical boards in the gable
      // a little warm spill on the logs right round the window
      if (id != 3 || alb.x >= 0.) {
        vec2 w = vec2(q.x - WIN.x, q.y - WIN.y);
        irr += WARM * .25 * exp(-dot(w, w) * 3.) * step(D, q.z) * step(.5, nq.z);
      }
    }
    if (alb.x >= 0.) col = alb * irr;
  } else {
    // the far treeline, then the ridge, then the ground or the sky
    if (miss == 1) {
      col = vec3(.03, .04, .055) + vec3(.2, .24, .36) * .18 * smoothstep(.2, 1., noise(pT.xy * vec2(.6, 1.5))); dist = tT;
    } else if (miss == 2) {
      col = mix(vec3(.08, .1, .16), vec3(.2, .24, .38), noise(pR.xy * .03)); dist = tR;
    } else if (miss == 3) {
      vec3 p = ro + rd * tG; dist = tG;
      float fade = 1. - smoothstep(.05, .4, tG * pxk);
      vec2 e = vec2(.15, 0);
      #define DRIFT(x) (noise((x) * .12) * 1.2 + noise((x) * .5) * .25 * fade)
      float h0 = DRIFT(p.xz);
      vec3 n = normalize(vec3(-(DRIFT(p.xz + e.xy) - h0) / e.x * .9, 1., -(DRIFT(p.xz + e.yx) - h0) / e.x * .9));
      col = vec3(.8, .85, .97) * (skyIrr(n) * ao + winLight(p, n));
    } else { col = sky(rd); dist = 4000.; }
  }
  // fog thickening with distance, thinning with height
  float fall = .045, b = rd.y * fall;
  float fa = 1. - exp(-.0075 * exp(-ro.y * fall) * (abs(b) < 1e-5 ? dist : (1. - exp(-min(dist, 2000.) * b)) / b));
  col = mix(col, FOGC, dist > 3000. ? 0. : fa);

  // chimney smoke: a thin wisp drifting right, on a plane through the chimney facing the camera
  vec3 S = CAB + toWorldDir(CHIM + vec3(0, 6.7, 0));
  vec3 fw = normalize(uTarget - uEye), rt = normalize(cross(fw, vec3(0, 1, 0)));
  float tS = dot(S - ro, fw) / dot(rd, fw);
  if (tS > 0. && tS < dist) {
    vec3 P = ro + rd * tS - S;
    float u = P.y, x = dot(P, rt) - .35 * pow(max(u, 0.), 1.25) - .3 * sin(u * .9 - uClock * .4) * min(u * .3, 1.);
    float w = .15 + .3 * u;
    float den = exp(-x * x / (w * w)) * smoothstep(0., .3, u) * (1. - smoothstep(1., 5.5, u)) / (1. + u * .6);
    den *= smoothstep(.25, .8, noise(vec2(u * 1.1 - uClock * .6, x * 1.8)) * .7 + noise(vec2(u * 3. - uClock, x * 4.)) * .4);
    col = mix(col, vec3(.31, .35, .49), clamp(den * .45, 0., 1.));
  }
  col += vec3(.7, .76, .9) * snow(ro, rd, dist) * .22;
  col = clamp(col, 0., 60.); if (any(isnan(col))) col = vec3(0.);
  return vec4(col, dist);
}`

// Camera: at the clearing's near edge, a slow drift to the right with a slight sway; the cabin sits in the right third.
export const remote = {
  frag,
  grade: { bloom: 0.38, vignette: 0.34, grain: 0.035, exposure: 0.92, tint: [0.97, 1, 1.04] },
  camera(t) {
    const s = sway(t), x = -1 + t * 0.06 + s[0]
    return { eye: [x, 2.2 + s[1], 4], target: [x - 1, 4.5, -60], fov: 40, focus: 46, aperture: 0.012 }
  },
}
