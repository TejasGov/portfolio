import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { loadTraveller, alohaLinear, loadClips, holdIn } from './films/kit'

/*
 * Chapter Five, world 8: the T. rex (Jurassic Park, a fan's homage to a famous night, not a copy of it).
 * Night and heavy rain at a jungle's edge: huge trunks, tree ferns and big-leaved undergrowth, a muddy
 * tour road with puddles, a tall electric fence on concrete posts (sagging cables, a generic warning sign;
 * no park name or logo anywhere) and a generic open tour jeep, its headlights on. The animal is a Meshy
 * model rigged in Blender (public/cinema/trex/trex.glb, trex_m.glb on a phone; see loadRex), posed here
 * from the gait and the beats, its hide wet with rain streaks in the shader.
 * He is in his own clothes (the traveller, his aloha shirt), the run from the henchman's clip (same rig),
 * the crouch, the dive and the lying low posed by hand.
 * Played for dread: underexposed, one hard source a shot, the animal mostly unseen (the mesh as a silhouette), and
 * the ray-marched head (rexImpostor) only in the one close-up. Beats in p (all from p and t, so it scrubs both ways):
 *   0    .19   the STORM cover's lightning opens on a cup of water on the jeep's dash: rings with each distant thud
 *   .19  .30   the fence's cables bow under a weight in the dark; two eyes catch the headlights' spill behind them
 *   .30  .43   from the driver's seat: a huge shape crosses the headlights; a strike silhouettes it through the glass;
 *              the cables part (SNAP) and it steps out onto the road
 *   .43  .47   across the road: only the strike shows it, black, the rain sparkling in front
 *   .47  .525  its head comes down into the beam; its breath steams into it
 *   .525 .574  THE shot: its eye through the beaded glass, out of the dark: the slit narrows, the third lid sweeps,
 *              a strike glints, a slow blink, and it pulls back into the dark (the SDF, the eye region only)
 *   .574 .60   the roar (ROAR), off-frame: the cup's water explodes in rings, the glass shakes
 *   .60  .785  he bolts from behind the jeep; it looms behind him in the dark, its teeth caught by his swinging flashlight
 *   .785 .86   he dives over a fallen log and lies flat as it thunders past
 *   .86  1     a strike: its black shape goes off into the rain; the COMIC cover closes over p .908 .. 1
 * Shots and lights: WIDE / TALL and KEYS below (each shot has a phone framing).
 *
 * CONTRACT (world.js, timeline.js and movies.js rely on it; do not change the export or its signature)
 *   export function createTrex(renderer, { loader, normalize, mobile }) -> { scene, camera, update, built }
 *     as vault.js's: update(state, t, aspect) once per drawn frame; state.p 0..1 (300 svh), scrubbed both
 *     ways, so nothing here keeps one-way state; state.still (reduced motion: no shake, sway or flicker,
 *     one soft flash for each strike), state.portrait, state.mobile, state.cover. Returns { here, dream,
 *     grade }. Units: metres, y up, the traveller 1.72 m tall, a 40 degree camera unless a shot says.
 *     The frame has no sRGB encode after tone mapping: colours below are what the frame shows.
 *     Built in ~4 ms steps (`built` false until whole); one shadow-casting light; no allocation in update().
 * THE SET (world space): the fence runs along x at z = 0, posts every 4.5 m (x = -27 .. 27); the span it
 * breaks is x 4.5 .. 9. The road runs along x over z 2.6 .. 9.8; the jeep stands on it at (0, 6.2), facing
 * +x (the fence on its left). Beyond the road (+z) a clearing among the trunks, a fallen log across it at
 * z = 19 (x -3.6 .. 2). Its paddock is behind the fence (-z).
 */
const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b)
const lerp = THREE.MathUtils.lerp
const clamp01 = x => Math.min(1, Math.max(0, x))
const PI = Math.PI
const UP = new THREE.Vector3(0, 1, 0)
let seed = 1
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647

/** A smooth curve through keys [p, ...values] (cubic Hermite, Catmull-Rom slopes, flat at turns): chase.js's. */
function keyed(keys) {
  const n = keys[0].length - 1, last = keys.length - 1
  const slope = (i, j) => {
    const a = keys[Math.max(0, i - 1)], c = keys[Math.min(last, i + 1)]
    return (c[j] - a[j]) / (c[0] - a[0])
  }
  return (p, out = []) => {
    const i = p <= keys[0][0] ? -1 : p >= keys[last][0] ? last : keys.findLastIndex(k => k[0] <= p)
    if (i < 0 || i === last) {
      for (let j = 0; j < n; j++) out[j] = keys[Math.max(0, i)][j + 1]
      return out
    }
    const k1 = keys[i], k2 = keys[i + 1], h = k2[0] - k1[0], s = (p - k1[0]) / h
    const s2 = s * s, s3 = s2 * s
    for (let j = 1; j <= n; j++) {
      const d = (k2[j] - k1[j]) / h
      let m1 = slope(i, j), m2 = slope(i + 1, j)
      if (d === 0 || m1 * d < 0) m1 = 0
      if (d === 0 || m2 * d < 0) m2 = 0
      out[j - 1] = (2 * s3 - 3 * s2 + 1) * k1[j] + (s3 - 2 * s2 + s) * h * m1 + (-2 * s3 + 3 * s2) * k2[j] + (s3 - s2) * h * m2
    }
    return out
  }
}

// ---------------------------------------------------------------- the set
const POST0 = -27, POST_DX = 4.5, POSTS = 13, POST_H = 7.4
const CABLES = 9, CABLE_Y0 = 0.75, CABLE_DY = 0.74
const BREAK_SPAN = 7 // between posts 7 and 8: x 4.5 .. 9
const JEEP = new THREE.Vector3(0, 0, 6.2)
const CUP = new THREE.Vector3(0.6, 1.205, 6.45) // the cup's base on the dash (world)
const LOG = { x0: -3.6, x1: 2.0, z: 19, r: 0.52 }

// ---------------------------------------------------------------- the beats
const SNAP = 0.335 // the cables part
const ROAR = [0.574, 0.6] // off-frame: the camera is on the cup
// Lightning: [p of the strike, strength, how fast it dies (per unit p), where in the sky (azimuth from +z)].
// Never more than one strike in ~0.035 of p (half a second at the scene player's pace).
const FLASHES = [[0.205, 0.35, 70, 2.6], [0.245, 0.45, 60, 3.0], [0.405, 0.9, 38, 1.75], [0.445, 1, 30, -2.06], [0.548, 0.9, 220, 1.45], [0.665, 0.75, 50, 0.4], [0.735, 0.8, 40, 3.1], [0.862, 0.95, 32, 0.15]]
// Seconds of the scene player per unit of p (autoplay.js WALK.trex): impulses that ring on (the cup, the cables, splashes) age in these.
const SEC = 15

// ---------------------------------------------------------------- the animal's walk, in p
// Its hips (x, z) and heading (yaw: 0 faces +z, -PI/2 faces -x). Out of the paddock, through the fence,
// onto the road turning to the jeep's lights, still through the roar, then round after him and away.
const REX = keyed([
  [0, 9.6, -19], [0.1, 9.2, -15.6], [0.2, 8.7, -11.4], [0.28, 8.2, -7.6], [0.3, 8.0, -6.3], [0.335, 7.8, -5.1],
  [0.36, 7.55, -3.2], [0.4, 7.2, -0.2], [0.44, 6.9, 2.6], [0.475, 6.65, 4.1], [0.5, 6.55, 4.55],
  [0.62, 6.55, 4.55], [0.66, 6.2, 5.6], [0.7, 5.2, 7.2], [0.74, 4.3, 9.3], [0.78, 3.8, 12.0], [0.81, 3.65, 14.4],
  [0.84, 3.7, 18.5], [0.87, 3.85, 23], [0.91, 4.05, 29], [0.96, 4.1, 36], [1, 4.0, 42],
])
const REXYAW = keyed([
  [0, -0.05], [0.3, -0.06], [0.4, -0.12], [0.44, -0.45], [0.48, -1.05], [0.52, -1.22], [0.62, -1.22],
  [0.66, -0.75], [0.7, -0.45], [0.74, -0.25], [0.78, -0.1], [0.84, 0.02], [1, -0.02],
])
const RUNK = p => ss(0.68, 0.8, p) // walk to run
const STRIDE = p => lerp(4.3, 7.4, RUNK(p)) // one cycle (two steps), m
const DUTY = p => lerp(0.62, 0.44, RUNK(p)) // a foot's share of the cycle on the ground
const LEGS = [[1, 0], [-1, 0.5]] // [side (+1 its left, +x when it faces +z), phase offset]
const GAUGE = 0.42 // each foot's plant from the midline: a narrow trackway

// The gait phase as a pure function of p: distance and turning walked, over the stride. Aligned so that
// both feet are down for the whole hold at the jeep (no foot hangs in the air while it stands and roars).
const GN = 4000
const PHI = (() => {
  const phi = new Float32Array(GN + 1), a = [0, 0], b = [0, 0], ya = [0], yb = [0]
  REX(0, a)
  REXYAW(0, ya)
  let acc = 0
  for (let i = 1; i <= GN; i++) {
    const p = i / GN
    REX(p, b)
    REXYAW(p, yb)
    acc += (Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.abs(yb[0] - ya[0]) * 1.5) / STRIDE(p)
    phi[i] = acc
    a[0] = b[0], a[1] = b[1], ya[0] = yb[0]
  }
  const raw = phi[GN / 2] // p = 0.5, the hold
  let corr = 0.06 - (((raw % 0.5) + 0.5) % 0.5)
  if (corr < -0.25) corr += 0.5
  if (corr > 0.25) corr -= 0.5
  for (let i = 0; i <= GN; i++) phi[i] += corr * ss(0.22, 0.5, i / GN)
  return phi
})()
const phiAt = p => {
  const x = clamp01(p) * GN, i = Math.min(GN - 1, Math.floor(x))
  return lerp(PHI[i], PHI[i + 1], x - i)
}
/** The p at which the phase first reaches `f` (clamped to 0..1). */
function pOf(f) {
  if (f <= PHI[0]) return 0
  if (f >= PHI[GN]) return 1
  let lo = 0, hi = GN
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (PHI[m] < f) lo = m
    else hi = m
  }
  return (lo + (f - PHI[lo]) / Math.max(1e-9, PHI[hi] - PHI[lo])) / GN
}
const _xz = [0, 0], _yw = [0]
/** Where a foot (side s) lands for the step that touches down at phase f: half a stance ahead of the hip then. */
function plantAt(f, s, v) {
  const pd = pOf(f)
  REX(pd, _xz)
  const yaw = REXYAW(pd, _yw)[0]
  const reach = DUTY(pd) * STRIDE(pd) * 0.5 + 0.15
  return v.set(_xz[0] + Math.sin(yaw) * reach + Math.cos(yaw) * s * GAUGE, 0, _xz[1] + Math.cos(yaw) * reach - Math.sin(yaw) * s * GAUGE)
}
/** A foot at p: { ball (world), yaw, lift (0 planted), c (0..1 through its cycle), down (p of the last touchdown) }. */
function footAt(p, leg, out) {
  const [s, off] = LEGS[leg]
  const ph = phiAt(p) + off, n = Math.floor(ph), c = ph - n, duty = DUTY(p)
  plantAt(n - off, s, out.a)
  out.down = pOf(n - off)
  out.c = c
  out.swing = 0
  if (c < duty) {
    out.ball.copy(out.a)
    out.lift = 0
    out.stance = c / duty
  } else {
    plantAt(n + 1 - off, s, out.b)
    const u = (c - duty) / (1 - duty), e = u * u * (3 - 2 * u)
    out.ball.lerpVectors(out.a, out.b, e)
    out.lift = Math.sin(PI * u) * lerp(0.55, 0.95, RUNK(p))
    out.ball.y += out.lift
    out.stance = 1
    out.swing = u
  }
  out.yaw = REXYAW(p, _yw)[0]
  return out
}

// ---------------------------------------------------------------- his run, in p
// Crouched by the jeep's right rear wheel until he bolts; across the clearing to the log, over it, flat behind it.
const MAN = keyed([[0, -1.9, 7.55], [0.6, -1.9, 7.55], [0.625, -1.75, 8.3], [0.66, -1.5, 10.1], [0.7, -1.15, 12.6], [0.74, -0.75, 15.1], [0.785, -0.45, 18.1], [0.81, -0.35, 20.55], [1, -0.35, 20.55]])
const MAN_STRIDE = 2.5 // metres a run cycle (two steps)
const MANPHI = (() => {
  const n = 2000, out = new Float32Array(n + 1), a = [0, 0], b = [0, 0]
  MAN(0, a)
  for (let i = 1; i <= n; i++) {
    MAN(i / n, b)
    out[i] = out[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]) / MAN_STRIDE
    a[0] = b[0], a[1] = b[1]
  }
  return out
})()
const manPhi = p => { const x = clamp01(p) * 2000, i = Math.min(1999, Math.floor(x)); return lerp(MANPHI[i], MANPHI[i + 1], x - i) }

// ---------------------------------------------------------------- the shots
// [p0, p1, from (x y z), to, look from, look to, follow, fov]. Hard cuts between them, a slow move within
// each. follow: 'head' (its head), 'rex' (its chest), 'man' (his chest), mixed into the look by the 9th field.
// The eye's place at the windshield (world, measured at p .55) and where the shot starts, off it in the dark.
const EYE = [2.44, 1.41, 5.67], EYE_IN = [2.44 + 0.12, 1.41 + 0.22, 5.67 - 0.32]
const WIDE = [
  [0, 0.19, [0.14, 1.42, 6.66], [0.2, 1.4, 6.6], [0.62, 1.25, 6.43], [0.62, 1.24, 6.43], null, 34], // close on the cup on the dash, the fence beyond the glass
  [0.19, 0.3, [4.5, 1.0, 4.3], [4.75, 1.05, 4.0], [7.2, 3.3, -0.6], [7.1, 3.5, -0.6], null, 50], // low under the cables: they bow under a weight in the dark; an eye
  [0.3, 0.43, [-0.3, 1.4, 6.0], [-0.22, 1.4, 5.95], [9, 1.7, 3.6], [9, 1.6, 4.4], null, 52], // the driver's seat, out through the glass: a huge shape crosses the headlights
  [0.43, 0.47, [13.2, 0.55, 9.4], [12.8, 0.55, 9.7], [3.6, 2.7, 3.8], [3.6, 2.7, 4.1], null, 46], // across the road: only the strike shows it, black
  [0.47, 0.525, [0.3, 2.3, 8.0], [0.45, 2.25, 7.8], [2.8, 2.9, 5.2], [2.7, 2.7, 5.2], 'head', 40, 0.8], // over the hood, three-quarter on its head: its breath steams into the beam
  [0.525, 0.574, [-0.2, 1.22, 6.6], [-0.19, 1.22, 6.59], EYE_IN, EYE, 'slide', 8], // THE shot: its eye, through the beaded glass, out of the dark
  [0.574, 0.6, [0.1, 1.38, 6.62], [0.16, 1.36, 6.56], [0.62, 1.23, 6.43], [0.62, 1.22, 6.43], null, 30], // the roar, off-frame: the cup's water explodes
  [0.6, 0.7, [0.6, 1.7, 26], [0.6, 1.7, 25.2], [1.6, 2.2, 9], [1.4, 2.1, 11], 'man', 32, 0.3], // long lens in the clearing: he bolts, a shape behind
  [0.7, 0.785, [-6.6, 1.25, 14.6], [-6.4, 1.25, 18.2], [1.0, 1.9, 11.5], [1.0, 1.8, 15], 'man', 44, 0.5], // beside them, tracking him: it looms behind
  [0.785, 0.862, [-2.6, 0.75, 22.6], [-2.55, 0.75, 22.7], [1.6, 1.5, 16.5], [2.4, 1.9, 18], null, 48], // low behind the log: he lands, it thunders past
  [0.862, 1.01, [-1.7, 0.55, 19.95], [-1.75, 0.6, 19.85], [2.8, 2.3, 32], [3.2, 2.6, 38], 'rex', 36, 0.35], // down the clearing: a black shape in the rain
]
const TALL = [
  [0, 0.19, [0.22, 1.5, 6.6], [0.26, 1.48, 6.56], [0.62, 1.22, 6.43], [0.62, 1.21, 6.43], null, 44],
  [0.19, 0.3, [5.3, 0.6, 3.9], [5.5, 0.65, 3.6], [6.9, 3.4, -0.4], [6.9, 3.7, -0.4], null, 60],
  [0.3, 0.43, [-0.3, 1.4, 6.0], [-0.22, 1.4, 5.95], [8, 1.6, 4.0], [8, 1.5, 4.8], null, 66],
  [0.43, 0.47, [13.0, 0.5, 11.2], [12.7, 0.5, 11.4], [5.4, 2.8, 2.6], [5.3, 2.8, 2.9], null, 64],
  [0.47, 0.525, [0.3, 2.3, 8.0], [0.45, 2.25, 7.8], [2.8, 2.9, 5.2], [2.7, 2.7, 5.2], 'head', 56, 0.8],
  [0.525, 0.574, [-0.2, 1.22, 6.6], [-0.19, 1.22, 6.59], EYE_IN, EYE, 'slide', 14],
  [0.574, 0.6, [0.2, 1.48, 6.6], [0.24, 1.46, 6.56], [0.62, 1.21, 6.43], [0.62, 1.2, 6.43], null, 42],
  [0.6, 0.7, [0.7, 2.1, 25.5], [0.7, 2.1, 24.8], [2.6, 1.8, 9], [2.4, 1.8, 11], 'man', 42, 0.12],
  [0.7, 0.785, [-5.8, 1.3, 15.0], [-5.6, 1.3, 18.0], [1.4, 2.0, 11.5], [1.2, 1.9, 14.5], 'man', 60, 0.4],
  [0.785, 0.862, [-2.4, 1.0, 23.6], [-2.35, 1.0, 23.7], [1.4, 1.6, 16.5], [2.2, 2.0, 18], null, 62],
  [0.862, 1.01, [-2.3, 0.8, 19.7], [-2.35, 0.85, 19.6], [2.6, 2.6, 32], [3.0, 3.0, 38], 'rex', 56, 0.35],
]

// The key (the one shadow) for each shot, lit for dread: one hard source, the animal mostly unseen. [position,
// target, intensity, colour, cone, struck (its strength follows the lightning), the SDF's march steps (0: the mesh)].
// The headlights' spill on the cables; the headlights themselves (its shadow crosses the road); the strike behind it;
// the headlights from under its head at the glass (the one premium shot, all the steps); behind them as they run.
const MOON = '#b8c8e8', HALOGEN = '#fff0dc'
const KEYS = [
  [[2.6, 2.9, 7.6], [0.6, 1.15, 6.45], 55, MOON, 0.4, 0, 0],
  [[2.6, 1.3, 6.4], [7.0, 2.6, -0.5], 140, HALOGEN, 0.42, 0, 0],
  [[2.3, 0.95, 6.2], [14, 0.6, 4.6], 260, HALOGEN, 0.5, 0, 0],
  [[-14, 26, -20], [6.0, 1.5, 3.5], 2600, MOON, 0.35, 1, 0],
  [[2.0, 1.3, 7.2], [2.8, 2.9, 5.2], 20, HALOGEN, 0.5, 0, 0],
  [[4.4, 0.3, 7.2], EYE, 34, '#f4ecdc', 0.16, 0, 28],
  [[2.6, 2.9, 7.6], [0.6, 1.15, 6.45], 55, MOON, 0.4, 0, 0],
  [[3, 16, -6], [2.0, 1.5, 12], 450, MOON, 0.45, 0, 0],
  [[2, 18, -8], [1.5, 0.5, 15], 160, MOON, 0.5, 0, 0],
  [[2, 16, 4], [1.5, 1.0, 19], 700, MOON, 0.45, 0, 0],
  [[14, 14, 44], [3.0, 2.0, 30], 500, MOON, 0.45, 0, 0],
]

// ---------------------------------------------------------------- allocation-free pose helpers (chase.js's)
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3()
const _u = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion()
function turnBone(bone, from, to) {
  _q.setFromUnitVectors(from, to)
  bone.parent.getWorldQuaternion(_pq)
  bone.quaternion.premultiply(_pq).premultiply(_q).premultiply(_pq.invert())
  bone.updateMatrixWorld(true)
}
function spinBone(bone, axis, angle) {
  if (!angle) return
  bone.parent.getWorldQuaternion(_pq)
  bone.quaternion.premultiply(_pq).premultiply(_q.setFromAxisAngle(axis, angle)).premultiply(_pq.invert())
  bone.updateMatrixWorld(true)
}
/** Turn `bone` so its child's head points at world `target`. */
function pointBone(bone, child, target) {
  bone.getWorldPosition(_a)
  child.getWorldPosition(_b)
  turnBone(bone, _v.subVectors(_b, _a).normalize(), _w.subVectors(target, _a).normalize())
}
/** Upper bone A, lower B, end C: C's head on world `target`, the bend toward world direction `pole`. */
function twoBone(A, B, C, target, pole) {
  A.getWorldPosition(_a)
  B.getWorldPosition(_b)
  C.getWorldPosition(_c)
  const la = _a.distanceTo(_b), lb = _b.distanceTo(_c)
  _n.subVectors(target, _a)
  const d = THREE.MathUtils.clamp(_n.length(), Math.abs(la - lb) + 1e-3, la + lb - 1e-3)
  _n.normalize()
  const ca = (la * la + d * d - lb * lb) / (2 * la * d), sa = Math.sqrt(Math.max(0, 1 - ca * ca))
  _u.copy(pole).addScaledVector(_n, -pole.dot(_n)).normalize()
  _u.multiplyScalar(la * sa).addScaledVector(_n, la * ca).add(_a)
  turnBone(A, _v.subVectors(_b, _a).normalize(), _w.subVectors(_u, _a).normalize())
  B.getWorldPosition(_b)
  C.getWorldPosition(_c)
  _a.addScaledVector(_n, d)
  turnBone(B, _v.subVectors(_c, _b).normalize(), _w.subVectors(_a, _b).normalize())
}

// ---------------------------------------------------------------- shader bits
const NOISE = /* glsl */ `
  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.0), f.x), f.y); }
  float fbm(vec2 p) { return vnoise(p) * 0.5 + vnoise(p * 2.03 + 3.1) * 0.3 + vnoise(p * 4.1 + 7.7) * 0.2; }
  float h31(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float vnoise3(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + 1.0), f.x), f.y), f.z);
  }
  float fbm3(vec3 p) { return vnoise3(p) * 0.5 + vnoise3(p * 2.1 + 1.7) * 0.3 + vnoise3(p * 4.3 + 4.1) * 0.2; }`
const ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }
// What the rain, spray and mud see of the lights: the three lamps' cones (position, direction, cos of the half angle) and the strike.
const LAMP_GLSL = /* glsl */ `
  uniform vec3 uLP[4]; uniform vec3 uLD[4]; uniform float uLC[4]; uniform float uLI[4]; uniform float uFlash, uAmb;
  float lampLight(vec3 p, vec3 cam) {
    float s = uAmb + uFlash * 0.9;
    for (int i = 0; i < 4; i++) {
      vec3 d = p - uLP[i]; float r = length(d); d /= r;
      float cone = smoothstep(uLC[i], uLC[i] + 0.12, dot(d, uLD[i]));
      float fwd = 0.35 + 2.2 * pow(max(dot(d, normalize(cam - p)), 0.0), 6.0); // rain shines most against the light
      s += uLI[i] * cone * fwd / (1.0 + r * r * 0.03);
    }
    return s;
  }`
// The fog's uniforms, cloned, with ours by reference (chase.js's).
const fogged = extra => Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), extra)
const FADE = /* glsl */ `
  #ifdef USE_FOG
    gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #endif`

// ---------------------------------------------------------------- the world
export function createTrex(renderer, { loader, mobile = false } = {}) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0.02, 0.03, 0.035)
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.03, 260)
  scene.add(camera)
  const here = new THREE.Vector3(-1.9, 0.9, 7.55)
  const grade = { bloom: 0.7, threshold: 0.7, vignette: 0.6, grain: 0.45, scan: 0 }
  const out = { here, dream: 0, grade }

  // ---- the camera: a table of shots, followed things mixed into the look
  const _cp = new THREE.Vector3(), _lk = new THREE.Vector3(), _f = new THREE.Vector3()
  const shot = { i: 0 }
  const EYE_V = new THREE.Vector3(...EYE), _qr = new THREE.Quaternion()
  const follow = { head: new THREE.Vector3(2.4, 2.2, 6.1), rex: new THREE.Vector3(4, 3, 30), man: new THREE.Vector3(-1, 1.2, 12) }
  const shotOf = (p, portrait) => {
    const list = portrait ? TALL : WIDE
    let s = list[0]
    for (let i = 1; i < list.length; i++) if (p >= list[i][0]) s = list[i]
    // the phone has no SDF eye: the breath shot holds on its head at the glass instead
    return mobile && s[6] === 'slide' ? list[list.indexOf(s) - 1] : s
  }
  const aim = (p, portrait, t, still, shake = 0) => {
    const s = shotOf(p, portrait)
    const e = clamp01((p - s[0]) / (s[1] - s[0]))
    _cp.set(lerp(s[2][0], s[3][0], e), lerp(s[2][1], s[3][1], e), lerp(s[2][2], s[3][2], e))
    _lk.set(lerp(s[4][0], s[5][0], e), lerp(s[4][1], s[5][1], e), lerp(s[4][2], s[5][2], e))
    if (s[6] === 'slide') { const k = ss(0, 0.32, e); _lk.set(lerp(s[4][0], s[5][0], k), lerp(s[4][1], s[5][1], k), lerp(s[4][2], s[5][2], k)) }
    else if (s[6]) _lk.lerp(follow[s[6]], s[8] ?? 0.5)
    shot.i = (portrait ? TALL : WIDE).indexOf(s)
    camera.fov = s[7] ?? 40
    camera.updateProjectionMatrix()
    if (!still) {
      const k = Math.min(1, _cp.distanceTo(_lk) / 4) * 0.014 // a held camera's breath
      _cp.x += Math.sin(t * 0.53) * k
      _cp.y += Math.sin(t * 0.71 + 1) * k * 0.6
      if (shake > 0) {
        _cp.x += Math.sin(t * 37) * shake * 0.6
        _cp.y += Math.sin(t * 43 + 1) * shake
        _lk.y += Math.sin(t * 31 + 2) * shake * 2
      }
    }
    camera.position.copy(_cp)
    camera.lookAt(_lk)
    return s
  }
  const frame = (state, aspect) => {
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    aim(state.p ?? 0, !!state.portrait, 0, true)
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
    const loads = Promise.all([loadTraveller(loader), loadClips(loader, '/cinema/dance/henchman.glb')])
    const rexLoad = loadRex(loader, mobile)
    rexLoad.catch(() => {})
    loads.catch(() => {})
    const T = { value: 0 } // seconds, shared by every shader that moves on its own

    // ------------------------------------------------------------ night, rain haze and the strike's light
    scene.fog = new THREE.FogExp2(new THREE.Color(0.03, 0.045, 0.05), mobile ? 0.052 : 0.048)
    const FOG = scene.fog.color.clone()
    const FLASHFOG = new THREE.Color(0.32, 0.36, 0.45)
    const skyU = { uFlash: { value: 0 }, uBolt: { value: new THREE.Vector3(0, 0.5, -1).normalize() }, uT: T, uFog: { value: scene.fog.color } }
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(200, 32, 16),
      new THREE.ShaderMaterial({
        uniforms: skyU,
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = (projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0)).xyww; }',
        fragmentShader: /* glsl */ `
          uniform float uFlash, uT; uniform vec3 uBolt, uFog; varying vec3 vDir;
          ${NOISE}
          void main() {
            vec3 d = normalize(vDir);
            float h = max(d.y, 0.0);
            vec2 q = d.xz / (h + 0.12) * 0.9 + vec2(uT * 0.012, 0.0);
            float c = fbm(q) * 0.65 + fbm(q * 3.1 + 2.0) * 0.35;
            vec3 col = mix(vec3(0.03, 0.045, 0.05), vec3(0.012, 0.016, 0.022), smoothstep(0.0, 0.45, h)) * (0.65 + 0.7 * c);
            float near = pow(max(dot(d, uBolt), 0.0), 4.0);
            col += vec3(0.5, 0.58, 0.78) * uFlash * (0.18 + near * 1.6) * (0.3 + c * c * 1.4);
            col = mix(uFog, col, smoothstep(0.0, 0.22, d.y)); // the horizon is the rain's haze, as everything far is
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    )
    dome.frustumCulled = false
    dome.renderOrder = -1
    scene.add(dome)
    // The wet things' reflections: a night sky over the canopy, lit low on one side (the headlights' glow in the rain).
    {
      const env = new THREE.Scene()
      env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.065, 0.075), side: THREE.BackSide })))
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(40, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 0.55, 0.45), side: THREE.DoubleSide }))
      glow.position.set(30, 2, 0)
      glow.lookAt(0, 0, 0)
      const top = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.14, 0.16, 0.2), side: THREE.DoubleSide }))
      top.position.set(0, 40, 0)
      top.rotation.x = PI / 2
      env.add(glow, top)
      await new Promise(r => setTimeout(r))
      const pm = new THREE.PMREMGenerator(renderer)
      scene.environment = pm.fromScene(env, 0, 0.1, 100, { size: 64 }).texture
      scene.environmentIntensity = 0.45
      pm.dispose()
      env.traverse(o => { o.geometry?.dispose(); o.material?.dispose() })
      await new Promise(r => setTimeout(r))
      t0 = performance.now()
    }
    const hemi = new THREE.HemisphereLight('#3a5068', '#141810', 1.15)
    // The one shadow: moved and aimed for each shot (KEYS), as a night film is lit.
    const key = new THREE.SpotLight('#ffe9c8', 260, 90, 0.62, 0.6, 1.2)
    key.castShadow = true
    key.shadow.mapSize.setScalar(mobile ? 1024 : 2048)
    key.shadow.bias = -0.0005
    key.shadow.normalBias = 0.03
    key.shadow.camera.near = 0.6
    key.shadow.camera.far = 60
    // The two headlights themselves (no shadow), so the beams down the road stay when the key moves.
    const lamps = [-1, 1].map(() => new THREE.SpotLight('#ffefd6', 0, 45, 0.42, 0.6, 1.5))
    const strike = new THREE.DirectionalLight('#c4d2ff', 0)
    strike.position.set(-30, 60, -40)
    // his flashlight, swinging as he runs (no shadow): on only in the chase
    const torch = new THREE.SpotLight('#fff1dc', 0, 32, 0.22, 0.4, 1.4)
    scene.add(hemi, key, key.target, ...lamps, ...lamps.map(l => l.target), strike, strike.target, torch, torch.target)
    const lampU = { uLP: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) }, uLD: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(1, 0, 0)) }, uLC: { value: [0.85, 0.9, 0.9, 0.9] }, uLI: { value: [1, 0.6, 0.6, 0] }, uFlash: { value: 0 }, uAmb: { value: 0.05 } }
    await step()

    // ------------------------------------------------------------ the ground: road mud, ruts, puddles in the rain, forest floor
    const groundU = { uT: T }
    const groundMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0, envMapIntensity: 1.2 })
    groundMat.onBeforeCompile = sh => {
      sh.uniforms.uT = groundU.uT
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform float uT; float wet; vec2 rip;\n' + NOISE + /* glsl */ `
          // Rain on standing water: a ring from each drop, two layers of cells, each cell's drop at its own time.
          vec2 ripples(vec2 q, float t) {
            vec2 g = vec2(0.0);
            for (int l = 0; l < 2; l++) {
              vec2 s = q * (l == 0 ? 3.3 : 5.1) + float(l) * 17.3, c = floor(s), f = fract(s) - 0.5;
              float ph = h21(c), age = fract(t * (1.1 + 0.6 * ph) + ph * 7.0);
              vec2 o = f - (vec2(h21(c + 3.1), h21(c + 7.7)) - 0.5) * 0.5;
              float r = length(o), R = age * 0.42, x = r - R;
              float d = cos(x * 70.0) * exp(-x * x * 900.0) * (1.0 - age) * (1.0 - age);
              g += o / max(r, 1e-3) * d;
            }
            return g;
          }`)
        .replace('#include <map_fragment>', /* glsl */ `
          vec2 q = vW.xz;
          float n = fbm(q * 0.35), n2 = vnoise(q * 2.7), n3 = fbm(q * 1.3 + 5.0);
          float road = 1.0 - smoothstep(3.3, 4.2, abs(vW.z - 6.2));
          float rut = (1.0 - smoothstep(0.12, 0.38, abs(vW.z - 5.42))) + (1.0 - smoothstep(0.12, 0.38, abs(vW.z - 6.98)));
          float clearing = (1.0 - smoothstep(4.0, 7.5, abs(vW.x - 1.5))) * smoothstep(9.0, 12.0, vW.z);
          // standing water: in the ruts and hollows of the road, a little in the clearing's trampled mud
          wet = smoothstep(0.52, 0.6, n * 0.75 + rut * 0.34 * road + n2 * 0.06) * max(road, 0.55 * clearing);
          vec3 mud = vec3(0.075, 0.058, 0.04) * (0.7 + 0.5 * n2) * (0.8 + 0.4 * n3);
          vec3 litter = mix(vec3(0.05, 0.045, 0.03), vec3(0.03, 0.05, 0.022), smoothstep(0.35, 0.7, n3)) * (0.65 + 0.6 * n2);
          vec3 col = mix(litter, mud, max(road, clearing * 0.8));
          col *= 1.0 - 0.35 * rut * road;
          float footing = 1.0 - smoothstep(0.35, 0.5, abs(vW.z)); // the fence's concrete footing
          col = mix(col, vec3(0.11, 0.11, 0.1) * (0.7 + 0.4 * n2), footing);
          col *= mix(1.0, 0.45, wet); // standing water is dark: it shows the sky
          diffuseColor.rgb = col;`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(0.62, 0.42, smoothstep(0.3, 0.7, n2)), 0.09, wet);')
        .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
          {
            rip = ripples(vW.xz, uT) * wet * 0.55;
            vec2 bump = (vec2(vnoise(vW.xz * 9.0), vnoise(vW.xz * 9.0 + 3.3)) - 0.5) * 0.35 * (1.0 - wet);
            vec3 nw = normalize(vec3(rip.x + bump.x, 1.0, rip.y + bump.y));
            normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
          }`)
    }
    groundMat.customProgramCacheKey = () => 'trex-ground'
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), groundMat)
    ground.rotation.x = -PI / 2
    ground.receiveShadow = true
    scene.add(ground)
    await step()

    // ------------------------------------------------------------ the fence: concrete posts, cables, the sign
    const concrete = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 })
    concrete.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 wq = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nwq = instanceMatrix * wq;\n#endif\nvW = (modelMatrix * wq).xyz;')
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW;\n' + NOISE)
        .replace('#include <map_fragment>', /* glsl */ `
          float n = fbm(vW.xy * vec2(3.0, 0.6) + vW.z), s = vnoise(vec2(vW.x * 7.0 + vW.z * 7.0, vW.y * 0.8));
          vec3 col = vec3(0.21, 0.21, 0.2) * (0.75 + 0.4 * n);
          col *= 1.0 - 0.45 * smoothstep(0.45, 0.9, s) * smoothstep(7.5, 2.0, vW.y); // rain streaks and grime run down
          col = mix(col * 0.55, col, smoothstep(0.0, 0.9, vW.y)); // splashed mud at the foot
          diffuseColor.rgb = col;`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.45, 0.85, n);')
    }
    concrete.customProgramCacheKey = () => 'trex-concrete'
    const postGeo = new THREE.BoxGeometry(0.36, POST_H, 0.36, 1, 4, 1).translate(0, POST_H / 2, 0)
    // a cap and the cables' insulator arms on the front face
    const posts = new THREE.InstancedMesh(postGeo, concrete, POSTS)
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler()
    const postX = i => POST0 + i * POST_DX
    const leanOf = i => (i === BREAK_SPAN + 1 ? 0.12 : i === BREAK_SPAN ? -0.04 : 0) // the posts either side of the break, pushed over a little
    for (let i = 0; i < POSTS; i++) posts.setMatrixAt(i, M.compose(P.set(postX(i), 0, 0), Q.setFromEuler(E.set(leanOf(i) * 0.6, 0, -leanOf(i))), S.set(1, 1, 1)))
    posts.castShadow = posts.receiveShadow = true
    const footing = new THREE.Mesh(new THREE.BoxGeometry(POSTS * POST_DX + 2, 0.14, 0.7).translate(0, 0.07, 0), concrete)
    footing.receiveShadow = true
    const insGeo = new THREE.CylinderGeometry(0.035, 0.045, 0.14, 8).rotateX(PI / 2).translate(0, 0, 0.25)
    const insulators = new THREE.InstancedMesh(insGeo, new THREE.MeshStandardMaterial({ color: '#8a8478', roughness: 0.25 }), POSTS * CABLES)
    // the insulators follow a leaning post
    for (let i = 0; i < POSTS; i++) for (let k = 0; k < CABLES; k++) {
      const y = CABLE_Y0 + k * CABLE_DY, l = leanOf(i)
      insulators.setMatrixAt(i * CABLES + k, M.compose(P.set(postX(i) + Math.sin(l) * y, Math.cos(l) * y, Math.sin(l * 0.6) * y), Q.setFromEuler(E.set(l * 0.6, 0, -l)), S.set(1, 1, 1)))
    }
    scene.add(posts, footing, insulators)
    // The cables: camera-facing ribbons laid out in the vertex shader along each span's sag, twitching with
    // each footfall, pushed in by its head and chest, and on the broken span parting into two hanging ends.
    const cableU = fogged({ uT: T, uTwitch: { value: 0 }, uPush: { value: new THREE.Vector4(6.75, 3.6, 0, 0.7) }, uSnap: { value: 0 }, uSwing: { value: 0 }, ...lampU })
    {
      const SEG = 20, pos = [], aA = [], aB = [], aU = [], aSide = [], aK = [], idx = []
      let v = 0
      for (let i = 0; i < POSTS - 1; i++) for (let k = 0; k < CABLES; k++) {
        const y = CABLE_Y0 + k * CABLE_DY, la = leanOf(i), lb = leanOf(i + 1)
        const A = [postX(i) + Math.sin(la) * y, Math.cos(la) * y, 0.32 + Math.sin(la * 0.6) * y], B = [postX(i + 1) + Math.sin(lb) * y, Math.cos(lb) * y, 0.32 + Math.sin(lb * 0.6) * y]
        const broken = i === BREAK_SPAN ? 1 : 0
        const r = rnd()
        // the broken span is two strips, parted at its middle, so nothing joins the two hanging ends
        const us = []
        for (let s2 = 0; s2 <= SEG; s2++) us.push(s2 / SEG)
        if (broken) us.splice(SEG / 2, 1, 0.5 - 1e-3, 0.5 + 1e-3)
        us.forEach((u, j) => {
          for (const side of [-1, 1]) {
            pos.push(0, 0, 0)
            aA.push(...A)
            aB.push(...B)
            aU.push(u)
            aSide.push(side)
            aK.push(k, broken, r)
          }
          if (j < us.length - 1 && !(broken && j === SEG / 2)) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
          v += 2
        })
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setAttribute('aA', new THREE.Float32BufferAttribute(aA, 3))
      g.setAttribute('aB', new THREE.Float32BufferAttribute(aB, 3))
      g.setAttribute('aU', new THREE.Float32BufferAttribute(aU, 1))
      g.setAttribute('aSide', new THREE.Float32BufferAttribute(aSide, 1))
      g.setAttribute('aK', new THREE.Float32BufferAttribute(aK, 3))
      g.setIndex(idx)
      const m = new THREE.ShaderMaterial({
        uniforms: cableU,
        fog: true,
        vertexShader: /* glsl */ `
          #include <common>
          #include <fog_pars_vertex>
          attribute vec3 aA, aB, aK; attribute float aU, aSide;
          uniform float uT, uTwitch, uSnap, uSwing; uniform vec4 uPush;
          varying vec3 vP;
          vec3 at(float u) {
            vec3 p = mix(aA, aB, u);
            float sag = 0.09 + 0.04 * aK.z;
            p.y -= sag * 4.0 * u * (1.0 - u);
            float bell = sin(3.14159 * u);
            // the footfalls: each cable rings on its own
            p.z += uTwitch * bell * sin(uT * (19.0 + aK.z * 9.0) + aK.x * 1.7) * 0.06;
            p.y += uTwitch * bell * sin(uT * (23.0 + aK.z * 7.0) + aK.x) * 0.035;
            // pushed: a broad dent toward the road round the contact, on the cables at its height
            float near = exp(-pow((p.x - uPush.x) / 2.2, 2.0)) * exp(-pow((p.y - uPush.y) / uPush.w, 2.0));
            p.z += uPush.z * near * bell;
            if (aK.y > 0.5 && uSnap > 0.0) {
              // parted in the middle: each half hangs from its post, swinging, the low ones lying in the mud
              bool left = u < 0.5;
              float v = left ? u * 2.0 : (1.0 - u) * 2.0; // 0 at its post, 1 at its free end
              vec3 post = left ? aA : aB;
              float len = length(aB - aA) * 0.5;
              float side = left ? 1.0 : -1.0;
              float ang = mix(0.0, 1.45 + 0.12 * aK.z, uSnap) + uSwing * sin(uT * 3.1 + aK.x) * 0.25;
              vec3 hang = post + vec3(side * cos(ang), -sin(ang), 0.25 * sin(ang) * (0.5 + aK.z)) * len * v;
              hang.x -= side * 0.15 * v * v * sin(ang);
              hang.y = max(hang.y, 0.03 + 0.02 * v);
              p = mix(p, hang, smoothstep(0.0, 0.25, uSnap));
            }
            return p;
          }
          void main() {
            vec3 p = at(aU), q = at(min(aU + 0.02, 1.0)) - at(max(aU - 0.02, 0.0));
            vec3 toCam = normalize(cameraPosition - p);
            vec3 side = normalize(cross(q, toCam));
            float dist = length(cameraPosition - p);
            float w = max(0.007, dist * 0.0011); // never under about a pixel
            p += side * aSide * w;
            vP = p;
            vec4 mvPosition = viewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <common>
          #include <fog_pars_fragment>
          ${LAMP_GLSL}
          varying vec3 vP;
          void main() {
            float l = lampLight(vP, cameraPosition);
            gl_FragColor = vec4(vec3(0.06, 0.065, 0.07) + vec3(0.55, 0.55, 0.52) * l * 0.9, 1.0);
            #include <fog_fragment>
          }`,
      })
      const cables = new THREE.Mesh(g, m)
      cables.frustumCulled = false
      scene.add(cables)
    }
    // The sign: hung on the broken span's low cables; it jumps with them, and drops into the mud when they part.
    const signTex = (() => {
      const c = document.createElement('canvas')
      c.width = 512
      c.height = 320
      const g = c.getContext('2d')
      g.fillStyle = '#b8901c'
      g.fillRect(0, 0, 512, 320)
      g.fillStyle = '#141210'
      g.fillRect(0, 0, 512, 92)
      g.fillStyle = '#d6aa2a'
      g.font = '800 74px "Archivo Variable", "Arial Black", sans-serif'
      g.textAlign = 'center'
      g.fillText('DANGER', 256, 72)
      g.fillStyle = '#141210'
      // a bolt in a triangle
      g.beginPath(); g.moveTo(92, 120); g.lineTo(160, 236); g.lineTo(24, 236); g.closePath(); g.lineWidth = 10; g.strokeStyle = '#141210'; g.stroke()
      g.beginPath(); g.moveTo(100, 140); g.lineTo(78, 190); g.lineTo(96, 190); g.lineTo(82, 226); g.lineTo(114, 176); g.lineTo(96, 176); g.lineTo(108, 140); g.closePath(); g.fill()
      g.textAlign = 'left'
      g.font = '800 46px "Archivo Variable", "Arial Black", sans-serif'
      g.fillText('HIGH VOLTAGE', 186, 160)
      g.font = '700 34px "Archivo Variable", "Arial", sans-serif'
      g.fillText('KEEP BACK', 186, 210)
      g.fillText('FROM THE FENCE', 186, 250)
      // weathering
      for (let i = 0; i < 900; i++) {
        g.fillStyle = `rgba(30,22,10,${Math.random() * 0.18})`
        const x = Math.random() * 512, y = Math.random() * 320
        g.fillRect(x, y, 1 + Math.random() * 3, 2 + Math.random() * 30)
      }
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.NoColorSpace
      t.anisotropy = 8
      return t
    })()
    const sign = new THREE.Group()
    {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.51, 0.012), [0, 0, 0, 0, 0, 0].map((_, i) => (i === 4 ? new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.35, metalness: 0.2 }) : new THREE.MeshStandardMaterial({ color: '#3a3630', roughness: 0.5, metalness: 0.5 }))))
      plate.castShadow = true
      plate.position.y = -0.3
      sign.add(plate)
    }
    sign.position.set(5.9, CABLE_Y0 + CABLE_DY * 2, 0.36)
    scene.add(sign)
    await step()

    // ------------------------------------------------------------ the jeep: a generic open tour jeep, wet
    const jeep = new THREE.Group()
    jeep.position.copy(JEEP)
    const paint = new THREE.MeshPhysicalMaterial({ color: '#4a5236', roughness: 0.42, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.28 })
    const black = new THREE.MeshStandardMaterial({ color: '#1a1b1c', roughness: 0.55 })
    const metal = new THREE.MeshStandardMaterial({ color: '#8b8d8f', roughness: 0.28, metalness: 0.9 })
    const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.9, 2.4) })
    const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.06, 0.04) })
    const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.5, 0.15) })
    {
      const rb = (w, h, d, x, y, z, r = 0.04) => new RoundedBoxGeometry(w, h, d, 2, r).translate(x, y, z)
      const bx = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)
      const tube = (pts, r = 0.028) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), 24, r, 8)
      const nonIdx = g => (g.index ? g.toNonIndexed() : g)
      const merge = list => mergeGeometries(list.map(nonIdx).map(g => { g.deleteAttribute('uv'); return g }))
      // the body: the tub, the hood, the fenders, the tailgate; the dash's top inside
      const body = merge([
        rb(3.5, 0.62, 1.72, -0.2, 0.86, 0, 0.07), // the tub
        rb(1.22, 0.4, 1.56, 1.36, 1.0, 0, 0.06), // the hood's block
        rb(1.0, 0.06, 1.6, 1.3, 1.2, 0, 0.03), // the hood's top
        rb(0.9, 0.12, 0.32, 1.25, 0.98, 0.86, 0.05), rb(0.9, 0.12, 0.32, 1.25, 0.98, -0.86, 0.05), // front fenders
        rb(0.9, 0.12, 0.3, -1.2, 0.98, 0.86, 0.05), rb(0.9, 0.12, 0.3, -1.2, 0.98, -0.86, 0.05), // rear fenders
        rb(0.3, 0.3, 1.62, 0.58, 1.08, 0, 0.04), // the cowl under the windshield, the dash inside it
      ])
      const dark = merge([
        rb(0.22, 0.2, 1.9, 2.05, 0.56, 0, 0.04), rb(0.22, 0.2, 1.9, -2.0, 0.56, 0, 0.04), // bumpers
        ...[-1, 1].flatMap(s => [rb(1.02, 0.1, 0.18, 1.25, 0.92, s * 0.97, 0.04), rb(1.02, 0.1, 0.18, -1.2, 0.92, s * 0.97, 0.04)]), // fender flares
        bx(0.04, 0.34, 1.0, 1.98, 0.98, 0), // the grille's back
        rb(0.5, 0.12, 0.55, 0.0, 0.92, -0.4, 0.05), rb(0.12, 0.62, 0.55, -0.24, 1.2, -0.4, 0.05), // driver's seat
        rb(0.5, 0.12, 0.55, 0.0, 0.92, 0.4, 0.05), rb(0.12, 0.62, 0.55, -0.24, 1.2, 0.4, 0.05), // passenger's
        rb(0.5, 0.12, 1.4, -1.25, 0.92, 0, 0.05), rb(0.12, 0.55, 1.4, -1.5, 1.18, 0, 0.05), // the bench
        new THREE.TorusGeometry(0.17, 0.018, 8, 28).rotateY(PI / 2).rotateZ(-0.45).translate(0.36, 1.26, -0.4), // the wheel
        bx(0.25, 0.04, 0.04, 0.47, 1.18, -0.4).rotateZ(0), // its column
        tube([[0.7, 1.95, -0.83], [-0.3, 2.0, -0.83], [-1.7, 1.95, -0.83], [-1.75, 1.2, -0.83]]), tube([[0.7, 1.95, 0.83], [-0.3, 2.0, 0.83], [-1.7, 1.95, 0.83], [-1.75, 1.2, 0.83]]), // the roll cage
        tube([[-0.25, 1.2, -0.83], [-0.25, 1.98, -0.83]]), tube([[-0.25, 1.2, 0.83], [-0.25, 1.98, 0.83]]), tube([[-0.25, 1.98, -0.83], [-0.25, 2.0, 0.83]]), tube([[-1.72, 1.95, -0.83], [-1.72, 1.95, 0.83]]),
        new THREE.CylinderGeometry(0.36, 0.36, 0.26, 20).rotateZ(PI / 2).translate(-2.28, 1.0, 0), // the spare
      ])
      const frame = merge([
        bx(0.05, 0.75, 0.05, 0.66, 1.58, -0.8).rotateZ(0), bx(0.05, 0.75, 0.05, 0.66, 1.58, 0.8), bx(0.06, 0.06, 1.66, 0.66, 1.95, 0), // the windshield's frame
        ...[[1.25, 1], [1.25, -1], [-1.2, 1], [-1.2, -1]].map(([x, s]) => new THREE.CylinderGeometry(0.2, 0.2, 0.25, 16).rotateX(PI / 2).translate(x, 0.42, s * 0.8)), // rims
        ...[-1, 1].map(s => new THREE.CylinderGeometry(0.1, 0.1, 0.06, 18).rotateZ(PI / 2).translate(1.98, 0.95, s * 0.6)), // lamp bezels
      ])
      const tyreGeo = new THREE.TorusGeometry(0.31, 0.12, 10, 28)
      const tyres = merge([[1.25, 1], [1.25, -1], [-1.2, 1], [-1.2, -1]].map(([x, s]) => tyreGeo.clone().scale(1, 1, 1.3).translate(x, 0.42, s * 0.8)))
      const lampsG = merge([-1, 1].map(s => new THREE.CircleGeometry(0.085, 20).rotateY(PI / 2).translate(2.015, 0.95, s * 0.6)))
      const tails = merge([-1, 1].map(s => bx(0.02, 0.14, 0.09, -1.96, 0.9, s * 0.72)))
      const dials = merge([[0.47, 1.2, -0.52], [0.47, 1.2, -0.3]].map(([x, y, z]) => new THREE.CircleGeometry(0.035, 14).rotateY(-PI / 2).translate(x, y, z)))
      const add = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; jeep.add(m); return m }
      add(body, paint)
      add(dark, black)
      add(frame, metal)
      add(tyres, black)
      add(lampsG, lampMat, false)
      add(tails, tailMat, false)
      add(dials, glowMat, false)
      // the grille's bars
      const bars = merge(Array.from({ length: 5 }, (_, i) => bx(0.03, 0.025, 0.9, 2.0, 0.86 + i * 0.05, 0)))
      add(bars, metal)
      await step()
    }
    // The windshield: rain beads and runs on it, lit by what's beyond it.
    const glassU = { uT: T, ...lampU }
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(1.56, 0.7).rotateY(PI / 2).translate(0.66, 1.58, 0),
      new THREE.ShaderMaterial({
        uniforms: glassU,
        ...{ transparent: true, depthWrite: false },
        side: THREE.DoubleSide,
        vertexShader: 'varying vec2 vUv; varying vec3 vW; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: /* glsl */ `
          uniform float uT; varying vec2 vUv; varying vec3 vW;
          ${NOISE}
          ${LAMP_GLSL}
          void main() {
            vec2 q = vUv * vec2(1.56, 0.7) * 48.0;
            vec2 c = floor(q), f = fract(q) - 0.5;
            float big = step(0.62, h21(c)), r = 0.18 + 0.22 * h21(c + 1.7);
            vec2 o = f - (vec2(h21(c + 4.1), h21(c + 2.3)) - 0.5) * 0.4;
            float drop = big * smoothstep(r, r - 0.08, length(o));
            float rim = big * smoothstep(r, r - 0.05, length(o)) * smoothstep(r - 0.16, r - 0.04, length(o));
            // runs: a few beads sliding down the glass, each leaving a trail
            float col = floor(vUv.x * 40.0), sp = 0.25 + 0.4 * h21(vec2(col, 3.0));
            float y = fract(vUv.y + uT * sp * 0.25 + h21(vec2(col, 9.0)));
            float lane = smoothstep(0.012, 0.0, abs(fract(vUv.x * 40.0) - 0.5) / 40.0) * step(0.8, h21(vec2(col, 1.0)));
            float run = lane * (smoothstep(0.06, 0.0, y) + 0.25 * smoothstep(0.0, 0.5, y));
            float light = lampLight(vW, cameraPosition) + 0.15;
            float glint = big * smoothstep(0.09, 0.0, length(o - vec2(-0.06, 0.07) * r * 3.0)); // the lamp caught in each bead
            float a = 0.04 + drop * 0.1 + rim * 0.12 + run * 0.25 + glint * 0.6;
            gl_FragColor = vec4(vec3(0.55, 0.6, 0.65) * light * (0.25 + rim * 0.4 + run + glint * 2.0), a);
          }`,
      }),
    )
    jeep.add(glass)
    // The cup on the dash, and its water: rings with each thud.
    const cupU = { uAmp: { value: 0 }, uAge: { value: 9 }, uT: T, ...lampU }
    {
      const cupGlass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.043, 0.036, 0.12, 32, 1, true).translate(0, 0.06, 0),
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          uniforms: { ...lampU },
          vertexShader: 'varying vec3 vN, vV, vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
          fragmentShader: /* glsl */ `
            varying vec3 vN, vV, vW;
            ${LAMP_GLSL}
            void main() {
              float f = pow(1.0 - abs(dot(normalize(vN), vV)), 3.0);
              float l = lampLight(vW, cameraPosition) * 0.5 + 0.12;
              gl_FragColor = vec4(vec3(0.75, 0.82, 0.88) * (0.25 + 2.5 * f) * l, 0.08 + 0.6 * f);
            }`,
        }),
      )
      const water = new THREE.Mesh(
        new THREE.CircleGeometry(0.0395, 48).rotateX(-PI / 2).translate(0, 0.085, 0),
        new THREE.ShaderMaterial({
          uniforms: cupU,
          transparent: true,
          vertexShader: 'varying vec2 vQ; varying vec3 vW; void main() { vQ = position.xz / 0.0395; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
          fragmentShader: /* glsl */ `
            uniform float uAmp, uAge, uT; varying vec2 vQ; varying vec3 vW;
            ${LAMP_GLSL}
            void main() {
              float r = length(vQ);
              // the thud: rings from the wall and the middle that meet and stand, dying away
              float w = uAmp * exp(-uAge * 1.6);
              float k = 40.0;
              float dh = w * (cos(k * r - uAge * 26.0) + 0.8 * cos(k * (1.0 - r) - uAge * 26.0)) + 0.05 * uAmp * cos(k * r) * sin(uT * 22.0);
              vec2 g = vQ / max(r, 1e-3) * dh;
              vec3 n = normalize(vec3(-g.x * 0.5, 1.0, -g.y * 0.5));
              vec3 v = normalize(cameraPosition - vW);
              vec3 rf = reflect(-v, n);
              // what it mirrors: the bright windscreen and the headlit road beyond it (+x), the dark cab above
              float sky = smoothstep(-0.2, 0.9, rf.x) * smoothstep(-0.1, 0.4, rf.y);
              float light = lampLight(vW + vec3(1.5, 0.5, 0.0), cameraPosition);
              vec3 col = vec3(0.02, 0.025, 0.03) + vec3(0.55, 0.58, 0.6) * sky * (0.2 + light * 0.5);
              col += vec3(1.0, 0.95, 0.85) * pow(max(dot(rf, normalize(vec3(1.0, 0.25, -0.15))), 0.0), 90.0) * 2.0;
              float edge = smoothstep(0.9, 1.0, r);
              gl_FragColor = vec4(col + edge * 0.15, 0.92);
            }`,
        }),
      )
      const cup = new THREE.Group()
      cup.add(cupGlass, water)
      cup.position.copy(CUP).sub(JEEP)
      jeep.add(cup)
    }
    // The headlights' glow and their beams in the rain.
    const flareTex = (() => {
      const c = document.createElement('canvas')
      c.width = c.height = 128
      const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64)
      gr.addColorStop(0, 'rgba(255,255,255,1)')
      gr.addColorStop(0.15, 'rgba(255,240,210,0.6)')
      gr.addColorStop(0.5, 'rgba(255,220,180,0.1)')
      gr.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = gr
      g.fillRect(0, 0, 128, 128)
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.NoColorSpace
      return t
    })()
    for (const s of [-1, 1]) {
      const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: flareTex, color: new THREE.Color(1.3, 1.15, 0.95), ...ADD, fog: false }))
      f.scale.setScalar(0.9)
      f.position.set(2.1, 0.95, s * 0.6)
      jeep.add(f)
    }
    const beamU = fogged({ uT: T, uK: { value: 1 } })
    const beamMat = new THREE.ShaderMaterial({
      uniforms: beamU,
      fog: true,
      ...ADD,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        #include <common>
        #include <fog_pars_vertex>
        varying float vL; varying vec3 vN, vV, vW;
        void main() {
          vL = 0.5 - position.y; // 0 at the lamp, 1 at the beam's end
          vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
          vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz);
          vec4 mvPosition = viewMatrix * w;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <fog_pars_fragment>
        uniform float uT, uK; varying float vL; varying vec3 vN, vV, vW;
        ${NOISE}
        void main() {
          float edge = pow(abs(dot(normalize(vN), vV)), 1.5);
          float rain = 0.75 + 0.5 * vnoise(vec2(vW.x * 3.0 + vW.z * 2.0, vW.y * 9.0 + uT * 14.0));
          float a = edge * exp(-vL * 2.6) * rain * 0.09 * uK;
          gl_FragColor = vec4(vec3(1.0, 0.92, 0.78) * a, 1.0);
          ${FADE}
        }`,
    })
    const beams = [-1, 1].map(s => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 3.4, 1, 20, 1, true), beamMat)
      b.rotation.z = PI / 2 - 0.05 // narrow end (local +y) at the lamp, flaring forward along +x and a little down
      b.scale.set(1, 16, 1)
      b.position.set(2.1 + 8, 0.95 - 0.5, s * 0.6)
      b.renderOrder = 2
      jeep.add(b)
      return b
    })
    scene.add(jeep)
    await step()

    // ------------------------------------------------------------ the jungle: trunks, tree ferns, ferns, big leaves, the log, the canopy
    const barkMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 })
    barkMat.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vL; varying vec3 vNw;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 wq = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nwq = instanceMatrix * wq;\n#endif\nvW = (modelMatrix * wq).xyz; vL = position; vNw = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);')
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vL; varying vec3 vNw; float rid;\n' + NOISE)
        .replace('#include <map_fragment>', /* glsl */ `
          float a = atan(vL.z, vL.x);
          rid = vnoise(vec2(a * 9.0, vL.y * 0.6)) * 0.6 + vnoise(vec2(a * 23.0, vL.y * 1.6)) * 0.4;
          float n = fbm(vW.xz * 0.4 + vW.y * 0.3);
          vec3 col = mix(vec3(0.07, 0.06, 0.05), vec3(0.11, 0.1, 0.08), rid) * (0.7 + 0.5 * n);
          float moss = smoothstep(0.2, 0.75, vNw.y + 0.35 * fbm(vW.xz * 2.0 + vW.y)) + smoothstep(1.6, 0.2, vW.y) * 0.5 * n;
          col = mix(col, vec3(0.04, 0.075, 0.025) * (0.7 + 0.6 * n), clamp(moss, 0.0, 1.0));
          diffuseColor.rgb = col;`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.35, 0.8, rid);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(vec3(dFdx(rid), 0.0, dFdy(rid)) * 6.0, 0.0)).xyz);')
    }
    barkMat.customProgramCacheKey = () => 'trex-bark'
    // A trunk with buttress roots flaring at its foot; 1 m radius, 30 m tall (scaled per instance).
    const trunkGeo = (() => {
      const g = new THREE.CylinderGeometry(0.55, 1, 30, 22, 30, true).translate(0, 15, 0)
      const p = g.attributes.position
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), r = Math.hypot(x, z)
        const fin = Math.pow(Math.max(0, Math.cos(a * 5 + 0.7)), 4) * 1.6 * Math.exp(-y / 1.3) + Math.exp(-y / 0.6) * 0.3
        const k = (r + fin) / Math.max(r, 1e-4) * (1 + 0.05 * Math.sin(y * 0.7 + a * 3))
        p.setXYZ(i, x * k, y, z * k)
      }
      g.computeVertexNormals()
      return g
    })()
    seed = 11
    const isClear = (x, z, pad = 0) =>
      (z > 1.5 - pad && z < 10.8 + pad && Math.abs(x) < 60) || // the road
      (Math.abs(z) < 1.4 + pad) || // the fence
      (x > 3 - pad && x < 14 + pad && z < 0 && z > -32) || // its way through the paddock
      (x > -5 - pad && x < 8.5 + pad && z > 8 && z < 70) // the clearing it runs down
    const trunkList = []
    for (let i = 0; trunkList.length < (mobile ? 22 : 34) && i < 600; i++) {
      const x = (rnd() - 0.5) * 90, z = -40 + rnd() * 110
      if (isClear(x, z, 1.5) || trunkList.some(([a, b]) => Math.hypot(a - x, b - z) < 6)) continue
      trunkList.push([x, z, 0.7 + rnd() * 0.8, rnd() * PI * 2, (rnd() - 0.5) * 0.08])
    }
    trunkList.push([-6.5, 24, 1.4, 0.4, 0.02], [10.5, 17, 1.2, 1.2, -0.03], [-4.4, -4.5, 1.1, 2, 0.02], [15, -3.5, 1.3, 0.3, 0]) // framing trunks by the shots
    const trunks = new THREE.InstancedMesh(trunkGeo, barkMat, trunkList.length)
    trunkList.forEach(([x, z, s, a, l], i) => trunks.setMatrixAt(i, M.compose(P.set(x, 0, z), Q.setFromEuler(E.set(l, a, l * 0.7)), S.set(s, s * (0.8 + 0.3 * ((i * 7) % 5) / 5), s))))
    // the fallen log across the clearing: the same bark, lying down
    const logGeo = (() => {
      const g = new THREE.CylinderGeometry(LOG.r, LOG.r * 1.08, LOG.x1 - LOG.x0, 26, 14, false)
      const p = g.attributes.position
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x)
        const k = 1 + 0.06 * Math.sin(a * 7 + y * 2) + 0.04 * Math.sin(y * 5.3)
        p.setXYZ(i, x * k, y, z * k)
      }
      g.computeVertexNormals()
      return g
    })()
    const logs = new THREE.InstancedMesh(logGeo, barkMat, 1)
    logs.setMatrixAt(0, M.compose(P.set((LOG.x0 + LOG.x1) / 2, LOG.r * 0.86, LOG.z), Q.setFromEuler(E.set(0, 0.04, PI / 2)), S.set(1, 1, 1)))
    trunks.castShadow = logs.castShadow = true
    trunks.receiveShadow = logs.receiveShadow = true
    trunks.frustumCulled = false
    scene.add(trunks, logs)
    await step()

    // Leaves: a fern frond (pinnate) and a big heart-shaped leaf, painted with alpha; double-sided, alpha-tested.
    const paintLeaf = (w, h, draw) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      draw(c.getContext('2d'), w, h)
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.NoColorSpace
      t.anisotropy = 4
      return t
    }
    const LS = mobile ? 0.5 : 1
    const frondTex = paintLeaf(256 * LS, 1024 * LS, (g, w, h) => {
      g.clearRect(0, 0, w, h)
      for (let i = 0; i < 46; i++) {
        const y = h * (0.04 + (i / 46) * 0.92), k = Math.sin(Math.min(1, (i + 3) / 46) * PI * 0.92), len = w * 0.47 * k
        for (const s of [-1, 1]) {
          g.save()
          g.translate(w / 2, y)
          g.rotate(s * (PI / 2 - 0.5))
          const gr = g.createLinearGradient(0, 0, 0, -len)
          gr.addColorStop(0, '#1c3314')
          gr.addColorStop(1, '#34532a')
          g.fillStyle = gr
          g.beginPath()
          g.moveTo(-1, 0)
          for (let j = 0; j <= 10; j++) { const yy = -len * (j / 10), ww = (len * 0.11) * Math.sin((j / 10) * PI) * (1 + 0.25 * Math.sin(j * 2.6)); g.lineTo(-ww, yy) }
          for (let j = 10; j >= 0; j--) { const yy = -len * (j / 10), ww = (len * 0.11) * Math.sin((j / 10) * PI) * (1 + 0.25 * Math.sin(j * 2.6 + 1)); g.lineTo(ww, yy) }
          g.fill()
          g.restore()
        }
      }
      g.strokeStyle = '#4a5a2c'
      g.lineWidth = 5 * LS
      g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke()
    })
    const leafTex = paintLeaf(512 * LS, 512 * LS, (g, w, h) => {
      g.clearRect(0, 0, w, h)
      g.save()
      g.translate(w / 2, h * 0.96)
      const gr = g.createLinearGradient(0, 0, 0, -h * 0.9)
      gr.addColorStop(0, '#16300f')
      gr.addColorStop(1, '#2c4a1f')
      g.fillStyle = gr
      g.beginPath()
      g.moveTo(0, 0)
      g.bezierCurveTo(-w * 0.55, -h * 0.25, -w * 0.4, -h * 0.85, 0, -h * 0.93)
      g.bezierCurveTo(w * 0.4, -h * 0.85, w * 0.55, -h * 0.25, 0, 0)
      g.fill()
      g.strokeStyle = 'rgba(140,170,90,0.6)'
      g.lineWidth = 4 * LS
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -h * 0.9); g.stroke()
      g.lineWidth = 2 * LS
      for (let i = 1; i < 9; i++) for (const s of [-1, 1]) { g.beginPath(); g.moveTo(0, -h * 0.1 * i); g.quadraticCurveTo(s * w * 0.15, -h * (0.1 * i + 0.04), s * w * 0.32 * Math.sin((i / 9) * PI), -h * (0.1 * i + 0.1)); g.stroke() }
      g.restore()
    })
    const plantMat = (map, sway) => {
      const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.42, metalness: 0, envMapIntensity: 0.8 })
      m.onBeforeCompile = sh => {
        sh.uniforms.uT = T
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uT; attribute float aFlex;')
          .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
            {
              vec3 ip = vec3(0.0);
              #ifdef USE_INSTANCING
                ip = instanceMatrix[3].xyz;
              #endif
              float ph = ip.x * 0.37 + ip.z * 0.61;
              // rain beating on the leaves: a quick shiver, and a slow sway
              float k = aFlex * aFlex;
              transformed.y += k * (sin(uT * 7.0 + ph + position.x * 3.0) * 0.03 + sin(uT * 1.3 + ph) * 0.05) * ${sway.toFixed(2)};
              transformed.x += k * sin(uT * 0.9 + ph * 1.3) * 0.06 * ${sway.toFixed(2)};
            }`)
      }
      m.customProgramCacheKey = () => 'trex-plant'
      return m
    }
    const frondMat = plantMat(frondTex, 1)
    const leafMat = plantMat(leafTex, 1)
    // a frond: a strip arching out and drooping, its flex 0 at the base
    const frond = (len, wid, arch, droop) => {
      const n = 10, pos = [], uv = [], flex = [], idx = []
      for (let i = 0; i <= n; i++) {
        const u = i / n, y = Math.sin(u * PI * 0.5) * arch - u * u * droop, z = u * len
        for (const s of [-1, 1]) {
          pos.push(s * wid * 0.5 * (1 - 0.3 * u), y + Math.abs(s) * 0.02 * u, z)
          uv.push(s < 0 ? 0 : 1, u)
          flex.push(u)
        }
        if (i < n) { const v = i * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2) }
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      g.setAttribute('aFlex', new THREE.Float32BufferAttribute(flex, 1))
      g.setIndex(idx)
      return g
    }
    const crown = (count, len, wid, arch, droop, tilt, lift = 0) => {
      const list = []
      for (let i = 0; i < count; i++) {
        const g = frond(len * (0.8 + 0.4 * rnd()), wid, arch, droop)
        g.rotateX(-tilt - rnd() * 0.3)
        g.rotateY((i / count) * PI * 2 + rnd() * 0.4)
        g.translate(0, lift, 0)
        list.push(g)
      }
      const m = mergeGeometries(list)
      m.computeVertexNormals()
      return m
    }
    seed = 5
    const fernGeo = crown(11, 1.5, 0.48, 0.55, 0.9, 0.5) // a ground fern
    const treeFernGeo = crown(12, 2.6, 0.7, 0.7, 1.5, 0.2, 0) // a tree fern's crown (sits on its trunk)
    const leafGeo = (() => { // a clump of big leaves on stalks
      const list = []
      for (let i = 0; i < 6; i++) {
        const g = new THREE.PlaneGeometry(0.75, 0.9, 2, 4).translate(0, 0.45, 0)
        const f = new Float32Array(g.attributes.position.count)
        for (let k = 0; k < f.length; k++) f[k] = clamp01(g.attributes.position.getY(k) / 0.9)
        g.setAttribute('aFlex', new THREE.BufferAttribute(f, 1))
        g.rotateX(-0.9 - rnd() * 0.5)
        g.translate(0, 0.02 + rnd() * 0.04, 0) // from the ground, not floating
        g.rotateY((i / 6) * PI * 2 + rnd())
        list.push(g)
      }
      const m = mergeGeometries(list)
      m.computeVertexNormals()
      return m
    })()
    const scatter = (n, test, size) => {
      const list = []
      for (let i = 0; list.length < n && i < n * 30; i++) {
        const x = (rnd() - 0.5) * 80, z = -30 + rnd() * 90
        if (!test(x, z)) continue
        list.push([x, z, size[0] + rnd() * (size[1] - size[0]), rnd() * PI * 2])
      }
      return list
    }
    const placeAll = (geo, mat, list, y = 0) => {
      const m = new THREE.InstancedMesh(geo, mat, list.length)
      list.forEach(([x, z, s, a], i) => m.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromEuler(E.set(0, a, 0)), S.set(s, s, s))))
      m.frustumCulled = false
      m.receiveShadow = true
      scene.add(m)
      return m
    }
    const CAMS = [...WIDE, ...TALL].flatMap(sh => [sh[2], sh[3]])
    const nearCam = (x, z) => CAMS.some(c => Math.hypot(x - c[0], z - c[2]) < 1.6) // nothing in front of a lens
    const ferns = scatter(mobile ? 160 : 340, (x, z) => !isClear(x, z, -0.6) && !nearCam(x, z), [0.7, 1.6])
    // ferns round the log and along the clearing's edges, near the lens
    ferns.push([2.6, 18.6, 1.0, 1], [-4.2, 19.6, 1.3, 2], [1.9, 24.5, 1.1, 2.2], [-1.6, 27.5, 1.2, 0.3], [3.8, 27, 0.9, 1.5], [4.2, 1.3, 1.1, 0], [10.4, 1.5, 1.3, 2], [-3.3, 1.6, 1.2, 1], [1.2, 1.4, 0.9, 3])
    placeAll(fernGeo, frondMat, ferns)
    const tf = scatter(mobile ? 22 : 40, (x, z) => !isClear(x, z, 0.5) && !nearCam(x, z), [0.8, 1.2])
    tf.push([2.2, -3.2, 1.1, 0.4], [11.8, -2.6, 1.2, 2.2], [-6.5, 13.5, 1.0, 1.2], [9.5, 12.5, 1.1, 0.7])
    const tfH = tf.map(() => 2.5 + rnd() * 2.5)
    const tfTrunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.17, 1, 8).translate(0, 0.5, 0), barkMat, tf.length)
    tf.forEach(([x, z, s, a], i) => tfTrunk.setMatrixAt(i, M.compose(P.set(x, 0, z), Q.setFromEuler(E.set(0, a, 0)), S.set(s, tfH[i], s))))
    tfTrunk.castShadow = true
    tfTrunk.frustumCulled = false
    scene.add(tfTrunk)
    const tfCrown = new THREE.InstancedMesh(treeFernGeo, frondMat, tf.length)
    tf.forEach(([x, z, s, a], i) => tfCrown.setMatrixAt(i, M.compose(P.set(x, tfH[i], z), Q.setFromEuler(E.set(0, a, 0)), S.set(s, s, s))))
    tfCrown.frustumCulled = false
    scene.add(tfCrown)
    placeAll(leafGeo, leafMat, scatter(mobile ? 60 : 130, (x, z) => !isClear(x, z, -0.4) && !nearCam(x, z), [0.8, 1.5]))
    // the canopy: leaf clusters high in the trunks, dark against the sky until the lightning lights it
    const canopy = []
    for (const [x, z, s] of trunkList) for (let k = 0; k < (mobile ? 3 : 6); k++) canopy.push([x + (rnd() - 0.5) * 9, z + (rnd() - 0.5) * 9, 4 + rnd() * 4, rnd() * PI * 2, 9 + rnd() * 12 * s])
    const canopyM = new THREE.InstancedMesh(treeFernGeo, frondMat, canopy.length)
    canopy.forEach(([x, z, s, a, y], i) => canopyM.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromEuler(E.set((rnd() - 0.5) * 0.6, a, (rnd() - 0.5) * 0.6)), S.set(s, s * 0.5, s))))
    canopyM.frustumCulled = false
    scene.add(canopyM)
    await step()

    // ------------------------------------------------------------ the animal
    const rex = await rexLoad
    // the eye close-up alone is ray-marched (rexImpostor, desktop); the model is the animal everywhere else
    const imp = mobile ? null : rexImpostor(rex, T)
    scene.add(rex.group)
    const eyes = rex.eyesL.map(at => {
      const e = new THREE.Sprite(new THREE.SpriteMaterial({ map: flareTex, color: new THREE.Color(0, 0, 0), ...ADD, fog: false }))
      e.position.copy(at)
      e.scale.setScalar(0.16)
      holdIn(rex.bones.head, e) // (sized in metres whatever the bone's scale)
      return e
    })
    if (imp) scene.add(imp.mesh)
    await step()

    // ------------------------------------------------------------ him
    const man = new THREE.Group() // his ground point, turned to his heading
    const pivot = new THREE.Group() // at his hips: the dive turns him about it
    man.add(pivot)
    scene.add(man)
    let you = null, runClip = null
    const B = {}, restB = [], restQ = [], clipQ = []
    try {
      const [trav, clips] = await loads
      you = trav.make({ look: 'pbr' })
      you.root.traverse(o => {
        if (!o.isSkinnedMesh) return
        o.material.map = alohaLinear()
        o.material.roughness = 0.6 // soaked
        o.castShadow = true
      })
      runClip = clips.find(c => c.name === 'run_fast_2_inplace')
      if (runClip) {
        runClip = runClip.clone()
        runClip.tracks = runClip.tracks.filter(k => k.name.endsWith('.quaternion')) // his own proportions: the hips' bounce is ours
        you.add([runClip])
        you.actions[runClip.name].play()
      }
      for (const n of ['Hips', 'Spine', 'Spine01', 'Spine02', 'neck', 'Head', 'LeftShoulder', 'RightShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']) B[n] = you.bone(n)
      you.root.traverse(o => { if (o.isBone) { restB.push(o); restQ.push(o.quaternion.clone()); clipQ.push(new THREE.Quaternion()) } })
      you.root.updateMatrixWorld(true)
      const hipY = B.Hips.getWorldPosition(new THREE.Vector3()).y
      pivot.position.y = hipY
      you.root.position.y = -hipY
      pivot.add(you.root)
    } catch (e) {
      console.warn('trex: the traveller did not load', e)
      you = null
    }
    await step()

    // ------------------------------------------------------------ rain, splashes, the roar's spray, mud, the bolt
    const rainU = fogged({ uT: T, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(26, 16, 26) }, uLen: { value: 0.42 }, ...lampU })
    {
      const N = mobile ? 5000 : 11000
      const g = new THREE.InstancedBufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3))
      g.setIndex([0, 1, 2, 0, 2, 3])
      const sd = new Float32Array(N * 4)
      seed = 3
      for (let i = 0; i < N * 4; i++) sd[i] = rnd()
      g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 4))
      g.instanceCount = N
      const m = new THREE.ShaderMaterial({
        uniforms: rainU,
        fog: true,
        ...ADD,
        vertexShader: /* glsl */ `
          #include <common>
          #include <fog_pars_vertex>
          attribute vec4 aSeed; uniform vec3 uCam, uBox; uniform float uT, uLen;
          varying vec3 vP; varying float vA; varying vec2 vQ;
          void main() {
            float speed = 8.5 + 2.5 * aSeed.w;
            vec3 vel = vec3(1.1, -speed, 0.4);
            vec3 base = aSeed.xyz * uBox + vel * uT;
            vec3 lo = uCam - uBox * 0.5;
            vec3 p = mod(base - lo, uBox) + lo;
            vec3 dir = normalize(vel);
            vec3 toCam = cameraPosition - p;
            float dist = length(toCam);
            vec3 side = normalize(cross(dir, toCam / dist) + vec3(1e-5, 0.0, 1e-5));
            float px = dist * 0.0013; // about a pixel there
            float w = max(0.0035, px);
            vA = 0.0035 / w * smoothstep(0.35, 1.6, dist);
            p += dir * position.y * uLen * (0.7 + 0.6 * aSeed.w) + side * position.x * w;
            vP = p; vQ = position.xy;
            vec4 mvPosition = viewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <common>
          #include <fog_pars_fragment>
          ${LAMP_GLSL}
          varying vec3 vP; varying float vA; varying vec2 vQ;
          void main() {
            float l = lampLight(vP, cameraPosition);
            float a = vA * (1.0 - abs(vQ.x) * 2.0) * smoothstep(0.5, 0.2, abs(vQ.y));
            gl_FragColor = vec4(vec3(0.75, 0.82, 0.9) * l * a * 0.55, 1.0);
            ${FADE}
          }`,
      })
      const rain = new THREE.Mesh(g, m)
      rain.frustumCulled = false
      rain.renderOrder = 3
      scene.add(rain)
    }
    // Splashes: drops landing round the camera, each a quick bright crown low on the ground.
    const splashU = fogged({ uT: T, uCam: rainU.uCam, uScale: { value: 900 }, ...lampU })
    {
      const N = mobile ? 900 : 2200
      const g = new THREE.BufferGeometry()
      const sd = new Float32Array(N * 3)
      seed = 9
      for (let i = 0; i < N * 3; i++) sd[i] = rnd()
      g.setAttribute('position', new THREE.BufferAttribute(sd, 3))
      const m = new THREE.ShaderMaterial({
        uniforms: splashU,
        fog: true,
        ...ADD,
        vertexShader: /* glsl */ `
          #include <common>
          #include <fog_pars_vertex>
          uniform vec3 uCam; uniform float uT, uScale; varying vec3 vP; varying float vAge;
          void main() {
            float age = fract(uT * (2.5 + position.z * 2.0) + position.z * 13.0);
            vec2 box = vec2(18.0);
            vec2 cyc = floor(uT * (2.5 + position.z * 2.0) + position.z * 13.0) * vec2(0.37, 0.71);
            vec2 xz = fract(position.xy + cyc) * box;
            vec2 lo = uCam.xz - box * 0.5;
            xz = mod(xz - lo, box) + lo;
            vec3 p = vec3(xz.x, 0.03, xz.y);
            vP = p; vAge = age;
            vec4 mvPosition = viewMatrix * vec4(p, 1.0);
            gl_PointSize = max(1.5, 0.05 * uScale / max(0.5, -mvPosition.z)) * (age < 0.15 ? 1.0 : 0.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <common>
          #include <fog_pars_fragment>
          ${LAMP_GLSL}
          varying vec3 vP; varying float vAge;
          void main() {
            vec2 q = gl_PointCoord - vec2(0.5, 0.8);
            float r = length(q * vec2(1.0, 2.2));
            float crown = smoothstep(0.5, 0.3, r) * smoothstep(0.1, 0.3, r) * step(q.y, 0.05);
            float l = lampLight(vP + vec3(0.0, 0.2, 0.0), cameraPosition);
            gl_FragColor = vec4(vec3(0.8, 0.85, 0.9) * crown * l * (1.0 - vAge / 0.15) * 0.5, 1.0);
            ${FADE}
          }`,
      })
      const splashes = new THREE.Points(g, m)
      splashes.frustumCulled = false
      scene.add(splashes)
    }
    // The roar's spray: the rain and spit blown off its breath, a cone of droplets out of the mouth.
    const sprayU = fogged({ uT: T, uOn: { value: 0 }, uSpeed: { value: 1 }, uGrav: { value: 1 }, uMouth: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3(1, 0, 0) }, uScale: splashU.uScale, ...lampU })
    {
      const N = mobile ? 500 : 1400
      const sd = new Float32Array(N * 3)
      seed = 21
      for (let i = 0; i < N * 3; i++) sd[i] = rnd()
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(sd, 3))
      const m = new THREE.ShaderMaterial({
        uniforms: sprayU,
        fog: true,
        ...ADD,
        vertexShader: /* glsl */ `
          #include <common>
          #include <fog_pars_vertex>
          uniform vec3 uMouth, uDir; uniform float uT, uOn, uScale, uSpeed, uGrav; varying vec3 vP; varying float vK;
          void main() {
            float life = 0.55 + 0.4 * position.z;
            float age = fract(uT / life + position.x * 7.0);
            vec3 d = normalize(uDir);
            vec3 s1 = normalize(cross(d, vec3(0.0, 1.0, 0.0))), s2 = cross(s1, d);
            float a = position.x * 6.2832, r = sqrt(position.y) * 0.55;
            vec3 dir = normalize(d + (s1 * cos(a) + s2 * sin(a)) * r);
            float speed = (7.0 + 6.0 * position.z) * uSpeed;
            vec3 p = uMouth + dir * speed * age * (1.0 - 0.35 * age) + vec3(0.0, -4.9, 0.0) * age * age * uGrav;
            vP = p; vK = (1.0 - age) * uOn;
            vec4 mvPosition = viewMatrix * vec4(p, 1.0);
            gl_PointSize = vK > 0.001 ? clamp(0.035 * uScale / max(0.3, -mvPosition.z), 1.2, 7.0) : 0.0;
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <common>
          #include <fog_pars_fragment>
          ${LAMP_GLSL}
          varying vec3 vP; varying float vK;
          void main() {
            float r = length(gl_PointCoord - 0.5) * 2.0;
            float l = lampLight(vP, cameraPosition) + 0.25;
            gl_FragColor = vec4(vec3(0.85, 0.88, 0.9) * exp(-r * r * 4.0) * vK * l * 0.6, 1.0);
            ${FADE}
          }`,
      })
      const spray = new THREE.Points(g, m)
      spray.frustumCulled = false
      scene.add(spray)
    }
    // Mud thrown up where a foot comes down: two bursts, one per foot, aged from its touchdown.
    const mudU = fogged({ uFoot: { value: [new THREE.Vector4(0, -50, 0, 9), new THREE.Vector4(0, -50, 0, 9)] }, uRun: { value: 0 }, uScale: splashU.uScale, ...lampU })
    {
      const N = mobile ? 160 : 360
      const sd = new Float32Array(N * 3)
      seed = 31
      for (let i = 0; i < N * 3; i++) sd[i] = rnd()
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(sd, 3))
      const m = new THREE.ShaderMaterial({
        uniforms: mudU,
        fog: true,
        ...ADD,
        vertexShader: /* glsl */ `
          #include <common>
          #include <fog_pars_vertex>
          uniform vec4 uFoot[2]; uniform float uRun, uScale; varying vec3 vP; varying float vK;
          void main() {
            vec4 f = position.z < 0.5 ? uFoot[0] : uFoot[1];
            float age = f.w; // seconds since it came down
            float a = position.x * 6.2832, up = 2.0 + 4.0 * position.y * (0.5 + uRun);
            vec3 v = vec3(cos(a), 0.0, sin(a)) * (1.0 + 3.0 * fract(position.y * 7.3)) + vec3(0.0, up, 0.0);
            vec3 p = f.xyz + vec3(cos(a), 0.0, sin(a)) * 0.5 + v * age + vec3(0.0, -4.9, 0.0) * age * age;
            vK = step(0.0, p.y) * step(age, 1.2) * (1.0 - age / 1.2);
            vP = p;
            vec4 mvPosition = viewMatrix * vec4(p, 1.0);
            gl_PointSize = vK > 0.001 ? max(1.5, 0.05 * uScale / max(0.3, -mvPosition.z)) : 0.0;
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <common>
          #include <fog_pars_fragment>
          ${LAMP_GLSL}
          varying vec3 vP; varying float vK;
          void main() {
            float r = length(gl_PointCoord - 0.5) * 2.0;
            float l = lampLight(vP, cameraPosition) + 0.15;
            gl_FragColor = vec4(vec3(0.5, 0.45, 0.38) * smoothstep(1.0, 0.4, r) * vK * l * 0.5, 1.0);
            ${FADE}
          }`,
      })
      const mud = new THREE.Points(g, m)
      mud.frustumCulled = false
      scene.add(mud)
    }
    // The bolt: a jagged, branching ribbon far off in the sky, turned to the camera.
    const boltU = { uOn: { value: 0 } }
    const bolt = (() => {
      seed = 41
      const segs = []
      const grow = (x, y, dx, len, depth) => {
        for (let i = 0; i < len; i++) {
          const nx = x + dx + (rnd() - 0.5) * 6, ny = y - 3 - rnd() * 4
          segs.push([x, y, nx, ny, depth])
          if (depth < 2 && rnd() < 0.18) grow(nx, ny, (rnd() - 0.5) * 4, Math.floor(len * 0.4), depth + 1)
          x = nx
          y = ny
        }
      }
      grow(0, 90, 0.4, 24, 0)
      const pos = [], a = []
      for (const [x0, y0, x1, y1, d] of segs) {
        const w = [0.9, 0.45, 0.25][d], k = [1, 0.5, 0.3][d]
        pos.push(x0 - w, y0, 0, x0 + w, y0, 0, x1 + w, y1, 0, x0 - w, y0, 0, x1 + w, y1, 0, x1 - w, y1, 0)
        for (let i = 0; i < 6; i++) a.push(k, i === 0 || i === 3 || i === 5 ? -1 : 1)
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setAttribute('aK', new THREE.Float32BufferAttribute(a, 2))
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
        uniforms: boltU,
        ...ADD,
        fog: false,
        vertexShader: 'attribute vec2 aK; varying vec2 vK; void main() { vK = aK; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform float uOn; varying vec2 vK; void main() { float c = 1.0 - abs(vK.y); gl_FragColor = vec4(vec3(0.75, 0.82, 1.0) * (c * c * 2.5 + 0.3) * vK.x * uOn, 1.0); }',
      }))
      m.frustumCulled = false
      return m
    })()
    scene.add(bolt)
    await step()

    // ------------------------------------------------------------ the frame
    const F = [{ a: new THREE.Vector3(), b: new THREE.Vector3(), ball: new THREE.Vector3() }, { a: new THREE.Vector3(), b: new THREE.Vector3(), ball: new THREE.Vector3() }]
    const _m2 = [0, 0], _m3 = [0, 0], _y2 = [0], _h = new THREE.Vector3(), _d = new THREE.Vector3(), _t = new THREE.Vector3()
    const _hd = new THREE.Vector3(), _hp = new THREE.Vector3(), _pole = new THREE.Vector3(), _tg = new THREE.Vector3(), _side = new THREE.Vector3(), _fw = new THREE.Vector3()
    const flashAt = (p, still) => {
      let f = 0, at = FLASHES[0]
      for (const fl of FLASHES) {
        const d = p - fl[0]
        if (d < -0.004) continue
        const rise = ss(-0.004, 0, d)
        let k = fl[1] * rise * Math.exp(-Math.max(0, d) * fl[2])
        if (!still) k *= d > 0.004 && d < 0.009 ? 0.35 : 1 // one flicker in the strike
        else k *= 0.55
        if (k > f) { f = k; at = fl }
      }
      return [f, at]
    }

    run = (state, t, aspect) => {
      const p = state.p ?? 0, still = !!state.still, portrait = !!state.portrait
      T.value = t
      camera.aspect = aspect

      // ---- the strike
      const [flash, fl] = flashAt(p, still)
      skyU.uFlash.value = flash
      skyU.uBolt.value.set(Math.sin(fl[3]), 0.35, Math.cos(fl[3])).normalize()
      strike.intensity = flash * 12
      strike.position.set(Math.sin(fl[3]) * 50, 60, Math.cos(fl[3]) * 50)
      scene.fog.color.copy(FOG).lerp(FLASHFOG, flash * 0.55)
      scene.environmentIntensity = 0.45 + flash * 0.7
      lampU.uFlash.value = flash
      boltU.uOn.value = flash > 0.2 ? flash : 0
      hemi.intensity = 0.5 + flash * 0.35

      // ---- the animal: hips on its path, the gait, the head's aim
      REX(p, _m2)
      const yaw = REXYAW(p, _y2)[0]
      const runK = RUNK(p), phi = phiAt(p)
      const R = rex.bones
      rex.reset()
      REX_T.value = t
      // the hold: lowered to the jeep, roaring, then up and round after him
      const lower = ss(0.47, 0.52, p) * (1 - 0.55 * ss(0.563, 0.585, p)) * (1 - ss(0.6, 0.64, p)) // down to the glass; back into the dark
      const roar = ss(ROAR[0], ROAR[0] + 0.012, p) * (1 - ss(ROAR[1] - 0.012, ROAR[1], p))
      const bob = lerp(0.07, 0.15, runK) * (0.5 + 0.5 * Math.cos(4 * PI * (phi - 0.18)))
      const hipY = rex.hipH - bob - lower * 0.3 + roar * 0.05
      rex.group.position.set(_m2[0], hipY, _m2[1])
      // leaning into the run; down to the jeep (the tail comes up to balance the head going down)
      const pitch = runK * 0.2 + lower * 0.2 - roar * 0.04 + Math.sin(2 * PI * phi * 2) * 0.015
      rex.group.quaternion.setFromEuler(E.set(pitch, yaw + Math.sin(2 * PI * phi) * 0.05 * (1 - lower), Math.sin(2 * PI * (phi - 0.18)) * 0.03, 'YXZ'))
      const breath = still ? 0 : Math.sin(t * 1.9) * 0.5 + 0.5
      // the tail: a slow wave down it, counter to the hips, lifted as the head goes down
      for (let i = 0; i < R.tail.length; i++) {
        const k = (i + 1) / R.tail.length
        const sway = Math.sin(2 * PI * phi - k * 1.6) * (0.06 + 0.07 * runK) * (0.4 + k) + (still ? 0 : Math.sin(t * 0.7 - k * 2) * 0.03 * k)
        rex.rel(R.tail[i], _qr.setFromEuler(E.set(-lower * 0.04 - 0.01 + (still ? 0 : Math.sin(t * 0.5 - k) * 0.01), -sway, 0)))
      }
      rex.rel(R.spine, _qr.setFromEuler(E.set(lower * 0.05 - breath * 0.01, -Math.sin(2 * PI * phi) * 0.03, 0)))
      rex.rel(R.chest, _qr.setFromEuler(E.set(lower * 0.06 + breath * 0.012, -Math.sin(2 * PI * phi) * 0.02, 0)))
      rex.group.updateMatrixWorld(true)
      // the head's target: ahead, then the jeep's lights, its hood, him
      const ahead = _tg.set(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(14).add(rex.group.position).setY(2.8)
      if (p > 0.38) ahead.lerp(_t.set(2.3, 2.4, 6.2), ss(0.4, 0.46, p)) // the lamps
      if (p > 0.46) ahead.lerp(_t.set(0.0, 1.8, 4.2), ss(0.47, 0.53, p)) // down over the hood to the glass, looking along it past the passenger
      MAN(p, _m2)
      if (p > 0.58) ahead.lerp(_t.set(_m2[0], 1.2, _m2[1] + 1.5), ss(0.6, 0.63, p) * (1 - ss(0.8, 0.84, p)))
      if (p > 0.8) { ahead.set(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(20).add(rex.group.position).setY(3); }
      follow.head.copy(R.head.getWorldPosition(_hp)).addScaledVector(_fw.set(Math.sin(yaw), 0, Math.cos(yaw)), 0.6)
      // distribute the turn to the target down the neck: yaw and pitch relative to the chest
      R.neck[0].getWorldPosition(_h)
      _d.subVectors(ahead, _h)
      R.chest.getWorldQuaternion(_pq)
      _d.applyQuaternion(_pq.invert())
      const yawRel = THREE.MathUtils.clamp(Math.atan2(_d.x, _d.z), -0.9, 0.9)
      const pitchRel = THREE.MathUtils.clamp(Math.atan2(-_d.y, Math.hypot(_d.x, _d.z)), -0.5 + 0.5 * runK, 0.9)
      const jitter = still ? 0 : (Math.sin(t * 0.83) * Math.sin(t * 2.3) * 0.05) * (1 - roar) * (1 - ss(0.515, 0.525, p) * (1 - ss(0.563, 0.57, p))) // held still, staring, at the glass
      const shakeR = still ? 0 : roar * Math.sin(t * 11) * 0.06
      const nk = [0.35, 0.3, 0.2]
      for (let i = 0; i < 3; i++) rex.rel(R.neck[i], _qr.setFromEuler(E.set((pitchRel - 0.08) * nk[i] + lower * [0.55, 0.32, -0.05][i] - roar * [0.1, 0.05, 0][i] + runK * [0.3, 0.16, 0.0][i] * (1 - ss(0.84, 0.9, p)), (yawRel + jitter) * nk[i], shakeR * 0.5, 'YXZ')))
      rex.rel(R.head, _qr.setFromEuler(E.set((pitchRel - 0.08) * 0.15 - lower * 0.08 - roar * 0.28, // (more lift crushes the throat skin into folds)
         (yawRel + jitter) * 0.15 + shakeR, shakeR * 0.6, 'YXZ')))
      // the jaw: the lips are uncut skin (a lipped animal), so it only ever parts a little: breathing, the roar (off-frame), the run
      const pant = still ? 0.01 : 0.005 + 0.01 * breath
      rex.rel(R.jaw, _qr.setFromAxisAngle(_v.set(1, 0, 0), pant + roar * (0.04 + (still ? 0 : Math.sin(t * 13) * 0.005)) + runK * 0.035 * (1 - ss(0.86, 0.9, p)) + ss(0.6, 0.62, p) * (1 - ss(0.66, 0.7, p)) * 0.015))
      // the arms: held up under the chest, flexing a little with its stride
      for (const s of [0, 1]) {
        const a = R.arms[s]
        rex.rel(a[0], _qr.setFromEuler(E.set(Math.sin(2 * PI * phi + s * PI) * 0.08, 0, 0)))
        rex.rel(a[1], _qr.setFromEuler(E.set(-roar * 0.35, 0, 0)))
      }
      rex.group.updateMatrixWorld(true)
      // the legs: each foot on its own plant (or swinging to the next), the ankle behind and above the ball
      let thud = 0, near = 0
      for (let s = 0; s < 2; s++) {
        const f = footAt(p, s, F[s]), L = R.legs[s]
        _fw.set(Math.sin(f.yaw), 0, Math.cos(f.yaw))
        const lift = f.swing > 0 ? Math.sin(PI * f.swing) : 0
        // the metatarsus: 55 degrees off the ground in stance, up as the heel lifts, hanging as it swings
        const ang = f.swing > 0 ? lerp(1.35, 0.95, f.swing) : lerp(0.95, 1.25, ss(0.55, 1, f.stance))
        const ballY = f.ball.y + rex.ballH
        _tg.copy(f.ball).setY(ballY).addScaledVector(_fw, -Math.cos(ang) * rex.metaLen)
        _tg.y += Math.sin(ang) * rex.metaLen
        L[0].getWorldPosition(_h)
        _pole.copy(_fw).multiplyScalar(2).addScaledVector(UP, -0.4)
        twoBone(L[0], L[1], L[2], _tg, _pole)
        pointBone(L[2], L[3], _t.copy(f.ball).setY(ballY))
        // the toes: flat on the mud in stance, curled down in the swing
        _t.copy(f.ball).setY(ballY).addScaledVector(_fw, rex.toeLen)
        _t.y -= lift * 0.3 + (f.swing > 0 ? 0 : rex.ballH - 0.05)
        pointBone(L[3], L[4], _t)
        // a footfall: how hard and how lately (a thud rings for a while after)
        const since = p - f.down
        if (since >= 0) {
          const k = Math.exp(-since * 70) * (f.swing > 0 ? 0 : 1)
          thud = Math.max(thud, k)
          near = Math.max(near, k)
        }
        const age = since * SEC
        mudU.uFoot.value[s].set(f.a.x, 0, f.a.z, f.swing > 0 ? 9 : age)
      }
      mudU.uRun.value = runK
      R.head.getWorldPosition(_hd)
      follow.rex.copy(R.chest.getWorldPosition(_t))
      // the spray off its breath, from the mouth along the snout
      rex.mouth(_hp, _fw)
      imp?.update(EYE_V)
      sprayU.uMouth.value.copy(_hp)
      sprayU.uDir.value.copy(_fw)
      // the roar's spray; before it, its breath steaming into the beam
      const steam = ss(0.47, 0.49, p) * (1 - ss(0.52, 0.53, p)) * (0.55 + 0.45 * Math.sin(t * 1.7))
      sprayU.uOn.value = Math.max(roar, steam * 0.6)
      sprayU.uSpeed.value = roar > 0.02 ? 1 : 0.1
      sprayU.uGrav.value = roar > 0.02 ? 1 : -0.05
      // how near the thuds are to the jeep and the fence
      const dist = Math.hypot(rex.group.position.x - JEEP.x, rex.group.position.z - JEEP.z)
      const loud = thud * clamp01(1.4 - dist / 26)

      // ---- the fence: twitching, pushed, parting; the sign
      const pushed = ss(0.235, SNAP, p)
      cableU.uTwitch.value = (p < SNAP ? loud * 2.2 + ss(0.29, 0.31, p) * 0.4 : 0) * (still ? 0.3 : 1)
      cableU.uPush.value.set(lerp(7.4, _hd.x, ss(0.29, 0.31, p)), lerp(3.3, _hd.y - 0.6, ss(0.29, 0.31, p)), pushed * (1 - ss(SNAP, SNAP + 0.004, p)) * 0.9, 1.6)
      cableU.uSnap.value = ss(SNAP, SNAP + 0.02, p)
      cableU.uSwing.value = still ? 0 : Math.exp(-Math.max(0, p - SNAP) * 25) * (p > SNAP ? 1 : 0)
      {
        const tw = cableU.uTwitch.value
        const fall = ss(SNAP, SNAP + 0.025, p)
        sign.position.set(5.9 - fall * 0.4, lerp(CABLE_Y0 + CABLE_DY * 2 + (still ? 0 : Math.sin(t * 21) * tw * 0.03), 0.04, fall * fall), lerp(0.36, 1.1, fall) + pushed * (1 - fall) * 0.4)
        sign.rotation.set(lerp(still ? 0 : Math.sin(t * 17) * tw * 0.08, -PI / 2, fall), lerp(0, 0.4, fall), lerp(0, 0.2, fall))
      }

      // ---- the cup: rings from each thud while it is still far off
      {
        // the age of the latest footfall (either foot), in the scene player's seconds
        const sinceL = (p - F[0].down) * SEC, sinceR = (p - F[1].down) * SEC
        cupU.uAge.value = Math.max(0, Math.min(sinceL, sinceR))
        cupU.uAmp.value = 0.35 * clamp01(1.4 - dist / 26)
        if (p > ROAR[0]) { cupU.uAge.value = (p - ROAR[0]) * SEC * 0.6; cupU.uAmp.value = 2.6 } // the roar, off-frame: the water jumps
      }

      // ---- him: crouched by the wheel, the bolt, the run, the dive, flat behind the log
      MAN(p, _m2)
      const mp = clamp01(p + 0.004)
      const nx = MAN(mp, _m3)
      let heading = Math.atan2(nx[0] - _m2[0], nx[1] - _m2[1])
      if (!(Math.abs(nx[0] - _m2[0]) + Math.abs(nx[1] - _m2[1]) > 1e-5)) heading = p < 0.62 ? 1.25 : 0.05
      heading = lerp(1.25, heading, ss(0.6, 0.625, p)) // he crouches facing the front of the jeep, then turns away to run
      man.position.set(_m2[0], 0, _m2[1])
      man.rotation.set(0, heading, 0)
      if (you) {
        const running = ss(0.605, 0.63, p) * (1 - ss(0.78, 0.792, p))
        const dive = ss(0.783, 0.81, p)
        const ph = manPhi(p)
        // the clip's pose
        if (runClip && running > 0) {
          you.mixer.setTime((ph % 1) * runClip.duration)
          for (let i = 0; i < restB.length; i++) clipQ[i].copy(restB[i].quaternion)
        }
        for (let i = 0; i < restB.length; i++) restB[i].quaternion.copy(restQ[i])
        man.position.set(_m2[0], 0, _m2[1])
        pivot.position.set(0, 0.93, 0)
        pivot.rotation.set(0, 0, 0)
        man.updateMatrixWorld(true)
        // crouched: low, leaning in at the wheel arch, watching it over the hood
        const crouch = 1 - ss(0.6, 0.625, p)
        if (crouch > 0) {
          pivot.position.y = lerp(0.93, 0.56, crouch)
          pivot.rotation.x = 0.35 * crouch
          man.updateMatrixWorld(true)
          spinBone(B.Spine01, _side.set(1, 0, 0).applyQuaternion(man.quaternion), 0.15 * crouch)
          spinBone(B.neck, _side, -0.35 * crouch)
          spinBone(B.Head, _side, -0.25 * crouch - lower * 0.15)
          for (const s of [1, -1]) {
            const up = s > 0 ? B.LeftUpLeg : B.RightUpLeg, lo = s > 0 ? B.LeftLeg : B.RightLeg, ft = s > 0 ? B.LeftFoot : B.RightFoot
            _t.set(s * 0.17, 0.09, s > 0 ? 0.12 : -0.12).applyMatrix4(man.matrixWorld)
            _pole.set(0, 0.3, 1).applyQuaternion(man.quaternion)
            twoBone(up, lo, ft, _t, _pole)
          }
          // a hand on the jeep's side, the other on his knee
          _t.set(-0.25, 0.95, 0.35).applyMatrix4(man.matrixWorld)
          _t.z = Math.min(_t.z, 7.18)
          _pole.set(-1, -0.5, 0).applyQuaternion(man.quaternion)
          twoBone(B.RightArm, B.RightForeArm, B.RightHand, _t, _pole)
          _t.set(0.22, 0.55, 0.35).applyMatrix4(man.matrixWorld)
          _pole.set(1, -0.5, 0).applyQuaternion(man.quaternion)
          twoBone(B.LeftArm, B.LeftForeArm, B.LeftHand, _t, _pole)
        }
        // the run: the clip, and a hard bounce of the hips at each step
        if (running > 0) {
          for (let i = 0; i < restB.length; i++) restB[i].quaternion.slerp(clipQ[i], running)
          pivot.position.y = lerp(pivot.position.y, 0.9 + Math.abs(Math.sin(ph * 2 * PI)) * 0.06, running)
          pivot.rotation.x = lerp(pivot.rotation.x, 0.2, running)
          man.updateMatrixWorld(true)
          // the lower foot on the mud: the clip's hips are its own height, not his
          const sole = Math.min(B.LeftToeBase.getWorldPosition(_t).y - 0.03, B.RightToeBase.getWorldPosition(_t).y - 0.03, B.LeftFoot.getWorldPosition(_t).y - 0.09, B.RightFoot.getWorldPosition(_t).y - 0.09)
          pivot.position.y -= sole * running
          man.updateMatrixWorld(true)
        }
        // the dive: up over the log, flat, and down on his front behind it; hands over his head
        if (dive > 0) {
          const arc = ss(0.783, 0.797, p), land = ss(0.797, 0.81, p)
          const lie = ss(0.81, 0.83, p)
          pivot.position.y = lerp(lerp(0.93, 1.35, arc), 0.17, land)
          pivot.rotation.x = lerp(0.2, PI / 2 - 0.06, ss(0.783, 0.8, p))
          man.updateMatrixWorld(true)
          for (let i = 0; i < restB.length; i++) restB[i].quaternion.slerp(restQ[i], dive)
          man.updateMatrixWorld(true)
          // arms out ahead in the air, then in over his head
          for (const s of [1, -1]) {
            const ua = s > 0 ? B.LeftArm : B.RightArm, fa = s > 0 ? B.LeftForeArm : B.RightForeArm, h = s > 0 ? B.LeftHand : B.RightHand
            const fwd = _fw.set(0, 0, 1).applyQuaternion(man.quaternion)
            _t.copy(man.position).addScaledVector(fwd, lerp(0.95, 0.62, lie)).add(_side.set(s * lerp(0.22, 0.16, lie), 0, 0).applyQuaternion(man.quaternion))
            _t.y = pivot.position.y + lerp(0.05, 0.16, lie)
            _pole.set(s, -0.6 * lie, 0).applyQuaternion(man.quaternion)
            twoBone(ua, fa, h, _t, _pole)
          }
          // legs straight out behind, a knee bent as he lands
          for (const s of [1, -1]) {
            const ul = s > 0 ? B.LeftUpLeg : B.RightUpLeg, ll = s > 0 ? B.LeftLeg : B.RightLeg, ft = s > 0 ? B.LeftFoot : B.RightFoot
            const fwd = _fw.set(0, 0, 1).applyQuaternion(man.quaternion)
            _t.copy(man.position).addScaledVector(fwd, -0.88 + (s > 0 ? 0.1 * lie : 0)).add(_side.set(s * 0.18, 0, 0).applyQuaternion(man.quaternion))
            _t.y = pivot.position.y + lerp(0.25, 0.0, land) + (s > 0 ? 0.08 * lie : 0)
            _pole.set(0, -1, 0)
            twoBone(ul, ll, ft, _t, _pole)
          }
          // his head: down in the mud, then up to watch it go
          const watch = ss(0.88, 0.93, p)
          spinBone(B.neck, _side.set(1, 0, 0).applyQuaternion(man.quaternion), -0.5 * watch + 0.2 * lie * (1 - watch))
          spinBone(B.Head, _side, -0.35 * watch)
        }
        here.copy(man.position).setY(pivot.position.y)
        follow.man.copy(here).setY(here.y + 0.5)
      }

      // ---- the camera, then the key for its shot
      const shake = still ? 0 : roar * 0.012 + near * clamp01(1.2 - camera.position.distanceTo(F[0].a) / 18) * 0.05
      aim(p, portrait, t, still, shake)
      const K = KEYS[shot.i]
      key.position.fromArray(K[0])
      key.target.position.fromArray(K[1])
      key.intensity = K[5] ? K[2] * flash : K[2]
      if (shot.i === 5) key.intensity *= 1 - ss(0.563, 0.571, p) // it pulls back out of the light, into the dark
      // the phone's dark beats, a touch lifted so they read on a small screen
      if (portrait && (shot.i === 1 || shot.i === 2)) hemi.intensity += 0.5
      key.color.set(K[3])
      key.angle = K[4]
      for (const s of [0, 1]) {
        lamps[s].position.set(2.1, 0.95, 6.2 + (s ? 0.6 : -0.6))
        lamps[s].target.position.set(14, 0.2, 6.2 + (s ? 1.2 : -1.2))
        lamps[s].intensity = 120
      }
      lampU.uLP.value[0].copy(key.position)
      lampU.uLD.value[0].subVectors(key.target.position, key.position).normalize()
      lampU.uLC.value[0] = Math.cos(key.angle)
      lampU.uLI.value[0] = Math.min(1.6, key.intensity / 400)
      // the SDF animal only where its head is close; the mesh (a silhouette) everywhere else
      if (imp) {
        const on = K[6] > 0
        imp.mesh.visible = on
        imp.uniforms.uSteps.value = K[6] || 1
        // the eye: the pupil narrows in the light, the third lid sweeps across, a slow blink
        imp.uniforms.uPupil.value = lerp(0.5, 0.13, ss(0.53, 0.546, p))
        imp.uniforms.uNict.value = ss(0.549, 0.553, p) * (1 - ss(0.555, 0.559, p))
        imp.uniforms.uBlink.value = ss(0.558, 0.562, p) * (1 - ss(0.564, 0.569, p))
        for (const m of rex.meshes) m.visible = !on
      }
      for (const s of [0, 1]) {
        lampU.uLP.value[s + 1].copy(lamps[s].position)
        lampU.uLD.value[s + 1].subVectors(lamps[s].target.position, lamps[s].position).normalize()
        lampU.uLC.value[s + 1] = Math.cos(lamps[s].angle)
        lampU.uLI.value[s + 1] = 0.55
      }
      beamU.uK.value = shot.i === 2 ? 3 : 1 // the beams in the dark, for the shape to cross
      // the flashlight: in his hand, thrown ahead and, as his arm swings, back over his shoulder into its face
      const chase = ss(0.6, 0.615, p) * (1 - ss(0.86, 0.87, p))
      torch.intensity = chase * 30
      if (chase > 0 && you) {
        B.RightHand.getWorldPosition(torch.position)
        const sw = 0.5 + 0.5 * Math.sin(manPhi(p) * 2 * PI + 1)
        _fw.set(Math.sin(man.rotation.y), -0.25, Math.cos(man.rotation.y)).normalize()
        _t.subVectors(_hd, torch.position).normalize()
        _fw.lerp(_t, ss(0.35, 0.85, sw)).normalize()
        torch.target.position.copy(torch.position).addScaledVector(_fw, 10)
      }
      lampU.uLP.value[3].copy(torch.position)
      lampU.uLD.value[3].subVectors(torch.target.position, torch.position).normalize()
      lampU.uLC.value[3] = Math.cos(torch.angle)
      lampU.uLI.value[3] = chase * 0.8
      // its eyes in the dark, catching the spill behind the cables and the lamps
      const eyeK = ss(0.22, 0.25, p) * (1 - ss(0.42, 0.43, p))
      for (const e of eyes) e.material.color.setRGB(1.4 * eyeK, 0.8 * eyeK, 0.22 * eyeK)

      rainU.uCam.value.copy(camera.position)
      splashU.uScale.value = renderer.getDrawingBufferSize(_v2).y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
      // the bolt, far off where the strike is, turned to the camera
      bolt.position.set(camera.position.x + Math.sin(fl[3]) * 150, 0, camera.position.z + Math.cos(fl[3]) * 150)
      bolt.lookAt(camera.position.x, 0, camera.position.z)
      // the grade: the close shots hold their bloom down; a strike blooms
      const close = p < 0.19 || (p > 0.525 && p < 0.6) ? 1 : 0
      grade.bloom = 0.7 - 0.2 * close + flash * 0.4
      grade.threshold = 0.7 + 0.08 * close
      out.dream = 0.2 * roar
      return out
    }
  })()

  const _v2 = new THREE.Vector2()
  return { scene, camera, update: (state, t, aspect) => (run ? run(state, t, aspect) : frame(state, aspect)), get built() { return !!run } }
}

// ======================================================================== the animal: the rigged model
/*
 * public/cinema/trex/trex.glb (trex_m.glb on a phone): a Meshy model, rigged in Blender (scratchpad rig.py: heat
 * weights, the lower jaw rigid on the jaw and the skull and upper teeth on the head, the lips cut apart and a dark
 * lining inside the mouth, compress.py to Draco and WebP). Metres, facing +z, its left +x, the ground at y 0, the hip
 * joints over the origin, bound in its own mid-stride pose. Bones: root, tail0..7, spine, chest, neck0..2, head, jaw,
 * thigh/shin/meta/toe/tip L and R, arm/fore/hand/finger L and R. trex.js poses it by rotations relative to each bone's
 * rest (rel), so the bind pose's stride doesn't matter, and by two-bone IK on the legs.
 */
async function loadRex(loader, mobile) {
  const gltf = await loader.loadAsync(mobile ? '/cinema/trex/trex_m.glb' : '/cinema/trex/trex.glb')
  const model = gltf.scene
  model.updateMatrixWorld(true)
  const byName = n => model.getObjectByName(n)
  const meshes = []
  model.traverse(o => { if (o.isSkinnedMesh) meshes.push(o) })
  for (const m of meshes) {
    m.castShadow = true
    m.receiveShadow = true
    m.frustumCulled = false
    const mat = m.material
    mat.side = THREE.FrontSide
    if (mat.map) {
      // wet at night: darker, glossier, rain running down it
      mat.color.setScalar(1.8)
      mat.roughness = 0.62
      mat.envMapIntensity = 1.3
      mat.onBeforeCompile = sh => {
        sh.uniforms.uT = REX_T
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;')
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vRest; uniform float uT;\n' + NOISE)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
            float run = smoothstep(0.6, 0.85, vnoise(vec2((vRest.x + vRest.z) * 6.0, vRest.y * 2.2 + uT * 1.4))) * smoothstep(0.25, 0.9, vnoise(vec2((vRest.x + vRest.z) * 1.7, vRest.y * 0.8)));
            roughnessFactor *= 1.0 - 0.55 * run;
            diffuseColor.rgb *= 1.0 - 0.18 * run;`)
      }
      mat.customProgramCacheKey = () => 'trex-hide'
    }
  }
  const B = {
    root: byName('root'), tail: [0, 1, 2, 3, 4, 5, 6, 7].map(i => byName('tail' + i)), spine: byName('spine'), chest: byName('chest'),
    neck: [0, 1, 2].map(i => byName('neck' + i)), head: byName('head'), jaw: byName('jaw'),
    legs: ['L', 'R'].map(s => ['thigh', 'shin', 'meta', 'toe', 'tip'].map(n => byName(n + s))),
    arms: ['L', 'R'].map(s => ['arm', 'fore', 'hand', 'finger'].map(n => byName(n + s))),
  }
  const bones = []
  B.root.traverse(o => { if (o.isBone) bones.push(o) })
  // each bone's rest, and its rest orientation in the model's frame (for rotations given in the body's axes)
  const restQ = new Map(), restP = new Map(), W0 = new Map(), W0i = new Map(), _mq = new THREE.Quaternion()
  model.getWorldQuaternion(_mq).invert()
  for (const b of bones) {
    restQ.set(b, b.quaternion.clone())
    restP.set(b, b.position.clone())
    const w = b.getWorldQuaternion(new THREE.Quaternion()).premultiply(_mq)
    W0.set(b, w)
    W0i.set(b, w.clone().invert())
  }
  const wp = b => b.getWorldPosition(new THREE.Vector3())
  const hip = wp(B.legs[0][0]).add(wp(B.legs[1][0])).multiplyScalar(0.5)
  const ballH = (wp(B.legs[1][3]).y + wp(B.legs[0][3]).y) / 2 // the balls of the feet above the ground at rest
  const metaLen = wp(B.legs[1][2]).distanceTo(wp(B.legs[1][3]))
  const toeLen = wp(B.legs[1][3]).distanceTo(wp(B.legs[1][4]))
  // the skull's frame for the eye close-up's SDF head (origin at the back of the skull, z down the snout), in the head bone's
  const skullRest = new THREE.Matrix4().makeRotationX(0.137).setPosition(wp(B.head)) // (the model's skull pitches 0.137 nose-down)
  const skullLocal = B.head.matrixWorld.clone().invert().multiply(skullRest)
  const jawRest = skullRest.clone().multiply(new THREE.Matrix4().makeTranslation(0, -0.2, 0))
  const jawLocal = B.jaw.matrixWorld.clone().invert().multiply(jawRest)
  // the mouth (for the spray) and the eyes (their shine), in the head bone's frame
  const mouthL = B.head.worldToLocal(new THREE.Vector3(0, (0.19 + 0.387) * 6.47, (0.85 - 0.11) * 6.47))
  const fwdL = new THREE.Vector3(0, -0.12, 1).normalize().applyQuaternion(W0i.get(B.head))
  const eyesL = [1, -1].map(s => B.head.worldToLocal(new THREE.Vector3(s * 0.078 * 6.47, (0.3 + 0.387) * 6.47, (0.756 - 0.11) * 6.47)))
  // the container: its origin at the hip joints, so the body pitches and rolls about them
  const group = new THREE.Group(), inner = new THREE.Group()
  inner.position.set(-hip.x, -hip.y, -hip.z)
  inner.add(model)
  group.add(inner)
  const _r = new THREE.Quaternion(), _hq = new THREE.Quaternion()
  return {
    group, meshes, bones: B, hipH: hip.y, ballH, metaLen, toeLen, eyesL,
    reset() { for (const b of bones) { b.quaternion.copy(restQ.get(b)); b.position.copy(restP.get(b)) } },
    /** Turn a bone from its rest by R, given in the body's axes (x its left, y up, z ahead). */
    rel(b, R) { b.quaternion.copy(restQ.get(b)).multiply(_r.copy(W0i.get(b)).multiply(R).multiply(W0.get(b))) },
    mouth(at, dir) {
      at.copy(mouthL).applyMatrix4(B.head.matrixWorld)
      dir.copy(fwdL).applyQuaternion(B.head.getWorldQuaternion(_hq)).normalize()
    },
    skull(out) { return out.copy(B.head.matrixWorld).multiply(skullLocal) },
    jawFrame(out) { return out.copy(B.jaw.matrixWorld).multiply(jawLocal) },
  }
}
const REX_T = { value: 0 }

// Self-check: the gait's phase never runs backward, and both feet are down through the hold at the jeep.
{
  let ok = true
  for (let i = 1; i <= GN; i++) if (PHI[i] < PHI[i - 1] - 1e-6) ok = false
  const o = { a: new THREE.Vector3(), b: new THREE.Vector3(), ball: new THREE.Vector3() }
  const down = [0, 1].every(l => footAt(0.55, l, o).swing === 0)
  console.assert(ok && down, 'trex: the gait runs forward and stands still for the roar')
}

// ======================================================================== the eye close-up, ray-marched
/*
 * The one shot that is not the model: an extreme close-up of its eye. A signed-distance head, drawn through an impostor:
 * a sphere round the eye is the proxy, each of its fragments marches the SDF from where the view ray enters, writes the
 * hit's depth (a first pass) and is shaded by three's physical lighting with the hit's position, normal and spot-shadow
 * coordinates (a second pass, which writes no depth and so keeps the early depth test). Only the eye region is drawn.
 * Geometry: a deep skull and jaw as tapered rounded sections, brows, bosses, jaw muscles, the eye in its socket, lids;
 * bone knobs on the brow and folds round the eye as displacement. Shading: bead scales, wrinkles, scars, rain running,
 * a gold iris with a slit pupil that narrows, a third lid. One call site per heavy function, loops bounded by ZERO.
 */
const SDF_GLSL = /* glsl */ `
  uniform float uTime, uDetail, uBlink, uPupil, uNict; uniform vec4 uFocus; uniform mat4 uHeadM, uJawM; uniform vec4 uHeadC;
  #define ZERO min(int(uTime), 0)
  float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
  float smax(float a, float b, float k) { return -smin(-a, -b, k); }
  float sdEll(vec3 p, vec3 r) { float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-5); }
  float sdRBox(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
  float sdRC(vec3 p, vec3 a, vec3 b, float r1, float r2) {
    vec3 ba = b - a; float l2 = dot(ba, ba), rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1.0 / l2;
    vec3 pa = p - a; float y = dot(pa, ba), z = y - l2;
    vec3 xv = pa * l2 - ba * y; float x2 = dot(xv, xv), y2 = y * y * l2, z2 = z * z * l2;
    float k = sign(rr) * rr * rr * x2;
    if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
    if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
    return (sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
  }
  // the skull and the lower jaw as tapered rounded sections along z (their own frames; the lip line flat at y -0.15
  // in the skull's, the jaw's top at +0.02 in its own), capped and rounded at the snout: (half width, half height, centre y)
  vec3 skullSec(float z) { float w = mix(0.56, 0.21, smoothstep(0.15, 1.55, z)), h = mix(0.42, 0.27, smoothstep(0.3, 1.7, z)); return vec3(w, h, h - 0.15); }
  vec3 jawSec(float z) { float w = mix(0.46, 0.17, smoothstep(0.1, 1.5, z)), h = mix(0.38, 0.17, smoothstep(0.1, 1.5, z)); return vec3(w, h, 0.02 - h); }
  float sdSec(vec3 p, vec3 s, float z0, float z1) {
    float r = 0.6 * min(s.x, s.y);
    vec2 dq = abs(vec2(p.x, p.y - s.z)) - s.xy + r;
    float d2 = length(max(dq, 0.0)) + min(max(dq.x, dq.y), 0.0) - r;
    vec2 wv = vec2(d2, max(p.z - z1, z0 - p.z)) + 0.1;
    return (length(max(wv, 0.0)) + min(max(wv.x, wv.y), 0.0) - 0.1) * 0.9; // the taper stretches distance a little
  }
  // bumps on the skull, mirrored: centre, radii (brow, the boss behind it, the jaw muscles, the hornlet, the cheek)
  vec3 blobC(int i) {
    return i == 0 ? vec3(0.44, 0.43, 0.45) : i == 1 ? vec3(0.37, 0.52, 0.22) : i == 2 ? vec3(0.49, 0.12, 0.04) : i == 3 ? vec3(0.3, 0.46, 0.68) : i == 4 ? vec3(0.52, -0.02, 0.3)
      : vec3(0.1, 0.62 - float(i - 5) * 0.06, 0.58 + float(i - 5) * 0.24); // 5..8: the rugose lumps down the nasals
  }
  vec3 blobR(int i) { return i >= 5 ? vec3(0.06, 0.035, 0.12) : i == 0 ? vec3(0.14, 0.085, 0.22) : i == 1 ? vec3(0.11, 0.06, 0.12) : i == 2 ? vec3(0.17, 0.24, 0.26) : i == 3 ? vec3(0.07, 0.05, 0.13) : vec3(0.1, 0.15, 0.25); }
  float snoutW(float z) { return skullSec(z).x; }
  float hn(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float vn(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hn(i), hn(i + vec3(1, 0, 0)), f.x), mix(hn(i + vec3(0, 1, 0)), hn(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hn(i + vec3(0, 0, 1)), hn(i + vec3(1, 0, 1)), f.x), mix(hn(i + vec3(0, 1, 1)), hn(i + 1.0), f.x), f.y), f.z);
  }
  int gId; // 0 skin, 1 mouth, 2 teeth, 3 eye, 4 claw (set when asked)
  float map(vec3 p, bool wantId) {
    float d = 1e3, best = 1e3;
    if (wantId) gId = 0;
    bool whole = false; // (the eye close-up: the head alone)
    // the head
    if (length(p - uHeadC.xyz) - uHeadC.w < d) {
      vec3 hp = (uHeadM * vec4(p, 1.0)).xyz; hp.x = abs(hp.x);
      vec3 jp = (uJawM * vec4(p, 1.0)).xyz; jp.x = abs(jp.x);
      float sk = sdSec(hp, skullSec(hp.z), -0.12, 1.47);
      float jw = sdSec(jp, jawSec(jp.z), -0.14, 1.41);
      vec3 ec = vec3(0.485, 0.3, 0.45);
      float eye = length(hp - ec) - 0.044;
      if (sk < 0.3) { // the details only near the skull's surface
        for (int i = ZERO; i < 5; i++) sk = smin(sk, sdEll(hp - blobC(i), blobR(i)), i == 2 || i == 4 ? 0.1 : 0.05);
        // the eye sunk in its socket under the brow; the hollow in front of it (the antorbital opening, skinned over); the nostrils
        sk = smax(sk, -(length(hp - ec - vec3(0.035, -0.01, 0.0)) - 0.078), 0.03);
        sk = smax(sk, -sdEll(hp - vec3(0.47, 0.2, 0.82), vec3(0.07, 0.11, 0.22)), 0.08);
        sk = smax(sk, -sdEll(hp - vec3(0.11, 0.21, 1.4), vec3(0.035, 0.025, 0.06)), 0.02);
        // the lip: a fold of big scales along the upper jaw's edge
        sk = smin(sk, min(sdRC(hp, vec3(0.53, -0.12, 0.15), vec3(0.4, -0.125, 0.8), 0.05, 0.042), sdRC(hp, vec3(0.4, -0.125, 0.8), vec3(0.2, -0.13, 1.4), 0.042, 0.035)), 0.05);
        // rugose bone under the skin: lumps over the brow, the bosses and the nasals
        if (sk < 0.045) { // (only on the last approach to the surface: the noise is the cost)
          float rug = smoothstep(0.1, 0.32, hp.y) * (smoothstep(0.8, 0.3, hp.z) * smoothstep(0.22, 0.4, hp.x) + smoothstep(0.2, 0.05, hp.x) * step(0.4, hp.z));
          sk -= rug * (vn(hp * 16.0) * 0.65 + vn(hp * 37.0) * 0.35 - 0.35) * (0.028 + 0.014 * uDetail);
          if (uDetail > 0.5) {
            // the close-up's own detail: fine knobs of bone on the brow; deep folds of skin round the eye
            sk -= rug * (vn(hp * 85.0) - 0.5) * 0.004;
            vec3 he = hp - ec;
            float er = length(he.yz), ring = smoothstep(0.26, 0.12, er) * smoothstep(0.05, 0.075, er);
            sk += ring * (0.5 + 0.5 * sin(er * 85.0 + vn(hp * 11.0) * 9.0 + 2.5 * sin(atan(he.y, he.z) * 3.0))) * 0.01;
          }
        }
        // the lids: the upper comes down to blink, the lower holds
        vec3 le = hp - ec;
        float shell = length(le) - 0.053, front = -(le.x + 0.012);
        sk = smin(sk, max(max(shell, front), -(le.y - mix(0.032, -0.046, uBlink))), 0.012);
        sk = smin(sk, max(max(shell, front), le.y + 0.018), 0.012);
      }
      // the teeth: a cone at the nearest of fourteen places along each side, under the lip; and on the jaw
      float teeth = 1e3;
      if (whole && min(sk, jw) < 0.25) {
      float zi = clamp(floor((hp.z - 0.28) / 0.08 + 0.5), 0.0, 13.0), zc = 0.28 + zi * 0.08;
      float L = (0.012 + 0.05 * fract(sin(zi * 12.9898) * 43758.5)) * (0.5 + 0.6 * sin(clamp((zc - 0.15) / 1.1, 0.0, 1.0) * 2.8)); // worn, broken, new: peeking under the lip
      float tx = snoutW(zc) * 0.72; // under the flat of the lip, inside the rounded edge
      float tj = fract(sin(zi * 4.1) * 917.3) - 0.5;
      teeth = sdRC(hp, vec3(tx, -0.11, zc), vec3(tx + 0.01 + tj * 0.02, -0.15 - L, zc - 0.03 + tj * 0.03), 0.024, 0.003);
      float zj = clamp(floor((jp.z - 0.3) / 0.085 + 0.5), 0.0, 11.0), zcj = 0.3 + zj * 0.085;
      float Lj = (0.0 + 0.035 * fract(sin(zj * 78.233) * 43758.5)) * (0.5 + 0.6 * sin(clamp((zcj - 0.2) / 1.0, 0.0, 1.0) * 2.8));
      float txj = jawSec(zcj).x * 0.7;
      teeth = min(teeth, sdRC(jp, vec3(txj, -0.04, zcj), vec3(txj - 0.01, -0.01 + Lj, zcj - 0.02), 0.018, 0.003));
      }
      // the throat behind the gape
      float thr = 1e3;
      float h = smin(sk, jw, 0.035);
      h = smin(h, thr, 0.08);
      float hd = min(min(h, eye), teeth);
      d = smin(d, hd, 0.2);
      if (wantId) {
        if (hd < best + 0.02) {
          // the palate and the tongue: only inside the tooth rows
          gId = (hp.y < -0.13 && hp.z > 0.0 && hp.x < snoutW(hp.z) * 0.62 && sk < 0.03 && sk < jw + 0.01) || (jp.y > -0.01 && jp.z > 0.0 && jp.x < jawSec(jp.z).x * 0.62 && jw < 0.03 && jw < sk) ? 1 : 0;
          if (thr < sk - 0.01 && thr < jw - 0.01 && hp.y < -0.05 && hp.z > -0.1) gId = 1; // the throat only inside the gape
          if (teeth < h + 0.002) gId = 2;
          if (eye < h) gId = 3;
        }
      }
    }
    return d;
  }`

function rexImpostor(rex, T) {
  const U = {
    uTime: T, uHeadM: { value: new THREE.Matrix4() }, uJawM: { value: new THREE.Matrix4() }, uHeadC: { value: new THREE.Vector4() },
    uInflate: { value: 0 }, uSteps: { value: 28 }, uFocus: { value: new THREE.Vector4(0, 0, 0, 1e4) }, uDetail: { value: 1 }, uBlink: { value: 0 }, uPupil: { value: 0.5 }, uNict: { value: 0 },
  }
  const headFrame = new THREE.Matrix4(), jawFrame = new THREE.Matrix4(), v = new THREE.Vector3(), jawRel = new THREE.Matrix4()
  const turn = new THREE.Matrix4().makeRotationY(0.25) // the cheek turned a little more into the key than the bones have it
  // Two passes. The first marches only and writes the hit's depth (a shader writing depth gets no early depth test, so
  // every layer of the proxy runs it). The second shades without writing depth, testing against the first's: the
  // early test drops every fragment that enters behind the visible surface; any that remain march to that same hit.
  const MARCH = /* glsl */ `
        // ---- the march, from where the view ray enters the proxy
        if (length(vEntry - uFocus.xyz) > uFocus.w) discard;
        vec3 ro = vEntry, rd = normalize(vEntry - cameraPosition);
        float camD = length(vEntry - cameraPosition), t = 0.0, dd = 1.0;
        bool hit = false;
        for (int i = ZERO; i < 128; i++) {
          if (float(i) >= uSteps) break;
          dd = map(ro + rd * t, false);
          if (dd < 0.0013 * (camD + t) + 0.001) { hit = true; break; }
          t += max(dd, 0.006);
          if (t > 1.5) break; // through the proxy without touching it
        }
        if (!hit) discard;
        vec3 hitW = ro + rd * t;`
  const inflateVS = sh => {
    Object.assign(sh.uniforms, U)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uInflate; varying vec3 vEntry;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvEntry = (modelMatrix * vec4(transformed, 1.0)).xyz;')
  }
  const pre = new THREE.MeshBasicMaterial({ colorWrite: false })
  pre.onBeforeCompile = sh => {
    inflateVS(sh)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEntry; uniform float uSteps; uniform mat4 projectionMatrix;\n' + SDF_GLSL)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + MARCH + '\n{ vec4 clip = projectionMatrix * viewMatrix * vec4(hitW, 1.0); gl_FragDepth = clip.z / clip.w * 0.5 + 0.5; }')
  }
  pre.customProgramCacheKey = () => 'trex-sdf-depth'
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4, metalness: 0, envMapIntensity: 1.2, depthWrite: false })
  mat.onBeforeCompile = sh => {
    inflateVS(sh)
    const lights = THREE.ShaderChunk.lights_fragment_begin
      .replace('vec3 geometryPosition = - vViewPosition;', 'vec3 geometryPosition = hitV;')
      .replace('normalize( vViewPosition )', 'normalize( -hitV )')
      .replace(/vSpotLightCoord/g, 'hitSpotCoord')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEntry; uniform float uSteps; uniform mat4 projectionMatrix;\n#if NUM_SPOT_LIGHT_COORDS > 0\nuniform mat4 spotLightMatrix[ NUM_SPOT_LIGHT_COORDS ];\n#endif\n' + SDF_GLSL + NOISE + SKIN_GLSL)
      .replace('#include <clipping_planes_fragment>', /* glsl */ `#include <clipping_planes_fragment>
        ${MARCH}
        // ---- one loop for the rest: the id at the hit, four taps for the normal, two for the occlusion
        vec3 nW = vec3(0.0); float occ = 0.0; int id = 0;
        for (int i = ZERO; i < 6; i++) {
          vec3 k = i == 1 ? vec3(1, -1, -1) : i == 2 ? vec3(-1, -1, 1) : i == 3 ? vec3(-1, 1, -1) : vec3(1, 1, 1);
          float h = 0.12;
          vec3 at = i == 0 ? hitW : i < 5 ? hitW + k * 0.0018 : hitW + normalize(nW) * h;
          float m = map(at, i == 0);
          if (i == 0) id = gId;
          else if (i < 5) nW += k * m;
          else occ += (h - m) * 2.2;
        }
        nW = normalize(nW);
        float ao = clamp(1.0 - occ * 1.6, 0.25, 1.0);
        vec3 hitV = (viewMatrix * vec4(hitW, 1.0)).xyz;
        #if NUM_SPOT_LIGHT_COORDS > 0
          vec4 hitSpotCoord[ NUM_SPOT_LIGHT_COORDS ];
          for (int i = 0; i < NUM_SPOT_LIGHT_COORDS; i++) hitSpotCoord[i] = spotLightMatrix[i] * vec4(hitW + nW * 0.14, 1.0);
        #endif
        vec3 albedo, emis; float rough;
        nW = skin(hitW, nW, id, albedo, rough, emis);`)
      .replace('#include <map_fragment>', 'diffuseColor.rgb = albedo;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += emis;')
      .replace('#include <lights_fragment_begin>', lights)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao; reflectedLight.directDiffuse *= mix(1.0, ao, 0.5);')
  }
  mat.customProgramCacheKey = () => 'trex-sdf'
  // the proxy: a sphere round the eye (the shot never sees past it)
  const geo = new THREE.IcosahedronGeometry(0.75, 3)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  mesh.receiveShadow = true
  mesh.userData.sdf = U // (for measuring)
  const depth = new THREE.Mesh(geo, pre)
  depth.frustumCulled = false
  depth.renderOrder = 1
  const group = new THREE.Group()
  group.add(mesh, depth)
  return {
    mesh: group, uniforms: U,
    /** Its head where the model's is; the proxy round the eye at `eye` (world). */
    update(eye) {
      rex.skull(headFrame)
      rex.jawFrame(jawFrame)
      jawRel.copy(headFrame).invert().multiply(jawFrame)
      // the SDF head is smaller than the model's: slid so its near eye sits on the shot's mark
      headFrame.multiply(turn)
      v.set(0.485, 0.3, 0.45).applyMatrix4(headFrame).subVectors(eye, v)
      headFrame.elements[12] += v.x; headFrame.elements[13] += v.y; headFrame.elements[14] += v.z
      jawFrame.multiplyMatrices(headFrame, jawRel)
      U.uHeadM.value.copy(headFrame).invert()
      U.uJawM.value.copy(jawFrame).invert()
      v.set(0, 0, 0.7).applyMatrix4(headFrame)
      U.uHeadC.value.set(v.x, v.y, v.z, 1.35)
      group.position.copy(eye)
      U.uFocus.value.set(eye.x, eye.y, eye.z, 1e4)
    },
  }
}

// The hide: colour, scales, osteoderms, folds and wrinkles, wet; the mouth, teeth, eye and claws. Returns the shading normal.
const SKIN_GLSL = /* glsl */ `
  vec3 h33(vec3 p) { p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6))); return fract(sin(p) * 43758.5453); }
  // two layers of cells (one call site): the nearest cell's offset and its distance
  vec4 cells(vec3 x) {
    // the eight cells round the nearest corner (jitter kept under 0.6, so the nearest centre is always among them)
    vec3 i = floor(x), f = fract(x), o = step(0.5, f) - 1.0; float best = 9.0; vec3 bv = vec3(0.0);
    for (int k = ZERO; k < 8; k++) {
      vec3 g = o + vec3(float(k & 1), float((k >> 1) & 1), float(k >> 2));
      vec3 r = g + 0.2 + h33(i + g) * 0.6 - f;
      float dd = dot(r, r);
      if (dd < best) { best = dd; bv = r; }
    }
    return vec4(bv, sqrt(best));
  }
  vec3 skin(vec3 p, vec3 n, int id, out vec3 albedo, out float rough, out vec3 emis) {
    vec3 hp = (uHeadM * vec4(p, 1.0)).xyz, pb = hp;
    bool onHead = true;
    vec3 sp = hp + vec3(0.0, 0.0, 20.0); // the hide's own coordinates
    vec3 nb = mat3(uHeadM) * n; // the normal in the skull's frame
    float m = fbm3(sp * 1.1), m2 = vnoise3(sp * 3.7 + 3.0);
    vec3 warp = vec3(fbm3(sp * 3.0) * 1.5); // one warp for both layers of cells
    float dors = smoothstep(-0.45, 0.55, nb.y);
    vec3 back = vec3(0.115, 0.105, 0.066), belly = vec3(0.27, 0.25, 0.18);
    albedo = mix(belly, back, dors) * (0.72 + 0.56 * m) * (0.88 + 0.24 * m2);
    albedo = mix(albedo, albedo * vec3(1.1, 0.97, 0.82), smoothstep(0.55, 0.75, m2) * 0.4);
    float band = smoothstep(0.3, 0.85, sin(pb.z * 2.1 + m * 4.0 + pb.y * 1.5) * 0.5 + 0.5) * smoothstep(0.1, 0.7, nb.y) * smoothstep(3.2, 2.4, pb.z);
    albedo *= 1.0 - 0.28 * band;
    // scales: fine pebbles and bigger tubercles, domed; osteoderm-like bosses down the back and over the brow
    vec3 tilt = vec3(0.0); float crev = 0.0, scar = 0.0;
    for (int l = ZERO + 1; l < 3; l++) { // (the finest pebbles are below a pixel in every shot: left out)
      float lipRow = onHead ? smoothstep(0.07, 0.02, abs(hp.y + 0.115)) : 0.0; // the big scales along the lips
      float sc = l == 0 ? 60.0 : l == 1 ? mix(onHead ? 34.0 : 27.0, 13.0, lipRow) : 7.0;
      float wgt = l == 0 ? 0.22 : l == 1 ? 0.34 : 0.45 * smoothstep(0.6, 0.92, nb.y) * smoothstep(0.3, 0.08, abs(pb.x)) + (onHead ? 0.3 * smoothstep(0.2, 0.42, hp.y) : 0.0);
      if (wgt < 0.01) continue; // the osteoderm layer only where it shows
      vec3 x = sp * sc + warp; // warped, so the cells are uneven
      vec4 c = cells(x);
      vec3 tv = -c.xyz - n * dot(-c.xyz, n);
      tilt += tv * wgt * 1.9 * smoothstep(0.0, 0.55, c.w) * (1.0 - 0.6 * smoothstep(0.5, 0.75, c.w)); // domed beads, softened at their rims
      if (l == 1) crev = smoothstep(0.66, 0.92, c.w) * 0.45;
    }
    // wrinkles round the eye, scars
    if (onHead) {
      vec3 ec = vec3(0.485, 0.3, 0.45); vec3 he = vec3(abs(hp.x), hp.y, hp.z) - ec;
      float er = length(he.yz), ring = smoothstep(0.2, 0.08, er) * smoothstep(0.04, 0.07, er);
      vec3 rw = vec3(0.0, he.y, he.z) / max(er, 1e-3);
      vec3 rwW = normalize(inverse(mat3(uHeadM)) * rw);
      tilt += rwW * sin(er * 95.0 + vnoise3(hp * 9.0) * 4.0) * 0.75 * ring; // deep wrinkles round the eye
      // old scars across the snout and the cheek: raised, pale, rough
      vec3 ha = vec3(abs(hp.x), hp.y, hp.z);
      float d1 = abs(ha.y - 0.12 - 0.3 * (ha.z - 0.9) + 0.03 * sin(ha.z * 17.0)), m1 = step(0.3, ha.x) * smoothstep(0.55, 0.7, ha.z) * smoothstep(1.25, 1.1, ha.z);
      float d2 = abs(ha.z - 0.62 + 0.4 * (ha.y - 0.05)), m2 = step(0.35, ha.x) * smoothstep(-0.1, 0.0, ha.y) * smoothstep(0.28, 0.18, ha.y) * smoothstep(0.4, 0.5, ha.z) * smoothstep(0.85, 0.75, ha.z);
      scar = max(smoothstep(0.012, 0.0, d1) * m1, smoothstep(0.01, 0.0, d2) * m2);
    }
    n = normalize(n + tilt * (onHead ? 0.3 : 0.42));
    albedo *= 1.0 - 0.28 * crev;
    albedo = mix(albedo, vec3(0.2, 0.17, 0.14), scar * 0.7);
    // wet: water in the creases, rivulets running down
    // rain running down: streaks moving down the hide
    float run = smoothstep(0.6, 0.85, vnoise(vec2((sp.x + sp.z) * 7.0, sp.y * 2.5 + uTime * 1.6))) * smoothstep(0.2, 0.9, vnoise(vec2((sp.x + sp.z) * 2.0, sp.y)));
    rough = mix(0.42, 0.24, crev) * (1.0 - 0.5 * run) + scar * 0.25;
    albedo *= 1.0 - 0.15 * run;
    emis = vec3(0.0);
    if (id == 1) { albedo = vec3(0.1, 0.03, 0.025) * (0.6 + 0.7 * m2); rough = 0.22; emis = vec3(0.006, 0.001, 0.0005); n = normalize(n - tilt * 0.4); }
    if (id == 2) { albedo = vec3(0.34, 0.28, 0.18) * (0.7 + 0.5 * m2); rough = 0.38; }
    if (id == 3) {
      vec3 e = normalize(vec3(abs(hp.x), hp.y, hp.z) - vec3(0.485, 0.3, 0.45));
      vec3 n0 = normalize(vec3(0.62, 0.05, 0.78)), vv = normalize(vec3(0.0, 1.0, 0.0) - n0 * n0.y), uu = cross(vv, n0);
      float pu = dot(e, uu), pv = dot(e, vv), c = dot(e, n0), r = length(vec2(pu, pv));
      float iris = smoothstep(0.56, 0.62, c);
      float pupil = step(pow(pu / (0.5 * uPupil), 2.0) + pow(pv / 0.38, 2.0), 1.0) * step(0.0, c); // upright, narrowing in the light
      float streak = 0.7 + 0.3 * sin(atan(pv, pu) * 46.0 + vnoise3(e * 7.0) * 7.0);
      vec3 gold = mix(vec3(0.5, 0.3, 0.05), vec3(0.36, 0.18, 0.03), smoothstep(0.15, 0.6, r)) * streak;
      albedo = mix(vec3(0.04, 0.03, 0.02), gold, iris) * mix(0.3, 1.0, smoothstep(0.57, 0.68, c)); // the dark limbal ring
      albedo = mix(albedo, vec3(0.004), pupil);
      rough = 0.03; emis = gold * iris * (1.0 - pupil) * 0.05;
      // the third lid, a milky film sweeping back across from the front corner
      float film = smoothstep(1.0 - 2.2 * uNict, 1.05 - 2.2 * uNict, dot(e, vec3(0.0, 0.0, 1.0)));
      albedo = mix(albedo, vec3(0.32, 0.3, 0.27), film * 0.75); emis *= 1.0 - film;
      n = normalize(n - tilt * 0.4);
    }
    if (id == 4) { albedo = vec3(0.05, 0.045, 0.04); rough = 0.3; }
    return n;
  }`
