import * as THREE from 'three'
import { LENS, SCREEN, SCREEN_W, SCREEN_H, insideDistance, CARDS } from './world'
import { BACK, LAST as FOUR_LAST, levelAt } from './levels'
import * as five from './movies'

/*
 * Scroll → the cinema. One function maps the store (prologue / work / epilogue progress) to what the
 * world renders: camera, lamp, the takeover, which project is being screened and how far it has formed.
 * Tune timing here.
 */
const ss = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const V = (x, y, z) => new THREE.Vector3(x, y, z)

// The prologue camera: booth → out through the window down the beam → over the seats → turn back to
// face the booth → rise into the light. Keys are evenly spaced in time.
const PRO_POS = new THREE.CatmullRomCurve3([
  V(3.1, 8.5, -14.7), V(1.7, 7.95, -13.0), V(0.95, 7.75, -10.6), V(-2.6, 5.0, 1.5),
  V(-6.9, 2.6, 8.6), V(-6.2, 3.6, 4.0), V(-3.4, 6.2, -3.8), V(0.78, 7.55, -9.7),
], false, 'centripetal')
const PRO_LOOK = new THREE.CatmullRomCurve3([
  V(0.9, 7.55, -12.3), V(0.9, 7.6, -10.5), V(0.5, 5.4, 8), V(0, 3.8, 15),
  V(0.5, 6.4, -11.2), V(0.7, 6.9, -11.4), V(0.9, 7.4, -11.6), V(0.9, 7.58, -12.15),
], false, 'centripetal')

// The paper behind Projects uses the same camera as the start of the epilogue.
const WORK_POS = V(0, 4.0, -4.8)
const WORK_LOOK = V(0.5, 3.2, 15)
const WORK_POS_PORTRAIT = V(0, 5.4, -8.2)
const WORK_LOOK_PORTRAIT = V(0.2, 3.6, 15)
// Epilogue: back up the rake as the house lights come up.
const EPI_POS = new THREE.CatmullRomCurve3([V(0, 4.0, -4.8), V(-1.4, 5.2, -7.4), V(-2.6, 6.4, -9.4)], false, 'centripetal')
const EPI_LOOK = new THREE.CatmullRomCurve3([V(0.5, 3.2, 15), V(0.2, 3.7, 15), V(0, 4.1, 15)], false, 'centripetal')
// Your seat, where a game is left on the screen: Four's back-out ends here, and Five settles from it and back to it.
const SEAT_POS = EPI_POS.getPoint(0), SEAT_LOOK = EPI_LOOK.getPoint(0)
/*
 * Chapter Five's seat: the reader watches its ten scenes from here, on the screen. wide: where Four leaves you,
 * on the aisle in row nine at a seated eye's height, looking a little lower and through a longer lens: the screen
 * fills most of the frame, the rows in front are two banks of seat backs under it with the aisle between.
 * tall (a portrait frame): the back row, so the whole screen fits the frame's width with the hall above and below.
 * share / high: how much of the frame's width / height the screen may take (the smaller wins; it sets the lens).
 * head: the site's header strip, in px (its pills end 72 px down): the screen's top edge never rises into it.
 * foot: the share of the frame's height kept under the screen for the seats, the slate and the scene player.
 * haze, dust: the projector's beam (it lies over the picture too, so they stay low). drift: the seat's slow breathing, in metres (world.js adds it).
 * exposure: the hall's own (baked) light under a picture. hand: how much of the pointer's parallax the seat keeps.
 */
export const THEATER = {
  wide: { pos: V(0, 3.91, -4.8), look: V(0, 2.76, 15.44), share: 0.84, high: 0.66, haze: 0.07, dust: 0.03 },
  tall: { pos: V(0, 5.29, -8.9), look: V(0, 2.82, 15.44), share: 0.97, high: 0.5, haze: 0.095, dust: 0.018 },
  drift: 0.014, exposure: 1.7, hand: 0.24, head: 84, foot: 0.27,
}
const lerp = THREE.MathUtils.lerp
const seatLook = V(0, 0, 0)
// The tangent of the angle from the seat's line of sight up to the screen's top edge.
const topTan = seat => (d => Math.tan(Math.atan((SCREEN.y + SCREEN_H / 2 - seat.pos.y) / d) + Math.atan((seat.pos.y - seat.look.y) / d)))(SCREEN.z - seat.pos.z)
/**
 * Five's seat for a frame of this aspect and height (px): { pos, look, fov, share (the screen's share of the frame's width, on its axis) }.
 * On a wide or short frame the header's strip is a bigger part of the height: the screen gives up a little size (foot) and the
 * look lifts, so the picture sits lower and its top edge stays under the pills. The look is one shared vector: copy it.
 */
export function theaterSeat(aspect, height = globalThis.innerHeight || 900) {
  const seat = aspect < 0.85 ? THEATER.tall : THEATER.wide, d = SCREEN.z - seat.pos.z
  const head = Math.min(0.3, THEATER.head / height), high = Math.min(seat.high, 1 - head - THEATER.foot)
  const tan = Math.max(SCREEN_W / 2 / (seat.share * d * aspect), SCREEN_H / 2 / (high * d))
  const down = Math.atan(tan * (1 - 2 * head)) - Math.atan((SCREEN.y + SCREEN_H / 2 - seat.pos.y) / d) // the most the seat may look down
  const look = seatLook.copy(seat.look).setY(Math.max(seat.look.y, seat.pos.y - d * Math.tan(down)))
  return { ...seat, look, fov: THREE.MathUtils.radToDeg(2 * Math.atan(tan)), share: SCREEN_W / 2 / (d * tan * aspect) }
}

const BEAM_WHITE = new THREE.Color(0.6, 0.76, 1.0)
const HOUSE_UP = 0.1 // how far the house lights are up when Five hands over to the epilogue

/** Which world section is driving: the one whose progress is mid-way. */
export function section(s) {
  if (s.epilogue > 0 || s.epiIn > 0) return 'epilogue'
  if (s.five > 0) return 'five'
  if (s.four > 0) return 'four'
  if (s.three > 0) return 'three'
  if (s.work > 0 || s.workIn > 0) return 'work'
  return 'prologue'
}


const out = { pos: V(0, 0, 0), target: V(0, 0, 0) }
const inPos = V(0, 0, 0)
const ALONG = V(1, 0, 0) // the journey's path runs along +x
const R3 = 30 // the journey's front runs this far ahead of the traveller: past the right edge, far ground included
// Each seam's own light (sketch.js): the projector's warm white in the hall, neon in the game, and
// in the films and the journey the hue of whatever the wave reveals.
const PROJECTOR = { tint: '#ffd394', tint2: '#fff3dc', grid: 0.3, shimmer: 0.7 }
const NEON = { tint: '#ff4fc3', tint2: '#4fe3ff', grid: 0.6, shimmer: 0.25 }

export function stateAt(s, mouse, aspect) {
  const portrait = aspect < 0.85
  const sec = section(s)
  const st = { pos: out.pos, target: out.target, fov: portrait ? 62 : 40, lamp: 1, pull: 0, swirl: 1, bloom: 1, house: 0, exposure: 3, focus: 9, flare: 1, project: null, card: null, beamColor: BEAM_WHITE, flood: 0, sweep: 0 }

  if (sec === 'prologue') {
    const p = s.prologue
    const u = ss(0.0, 0.88, p)
    PRO_POS.getPoint(u, out.pos)
    PRO_LOOK.getPoint(u, out.target)
    st.lamp = 1 + 7 * ss(0.7, 0.82, p)
    st.pull = ss(0.62, 0.84, p)
    st.swirl = 1 + st.pull * 6
    st.bloom = 1 + 3.2 * ss(0.7, 0.84, p)
    st.flare = 1 + 9 * ss(0.68, 0.82, p)
    st.focus = THREE.MathUtils.lerp(4, 11, ss(0.1, 0.4, p))
    // A short flash: the flood is up by .82, then the pixel front crosses it and the screen is all
    // paper (>= 1.25) by p ~.89, just as Chapter One's title (rising from p ~.76, --one-overlap) arrives.
    st.flood = ss(0.72, 0.82, p)
    st.sweep = ss(0.79, 0.9, p) * 1.3
    st.card = { key: 'prologue', kicker: 'Portfolio', title: 'Tejas Govind' }
    // Clear the air while the camera faces the screen, so the name reads through the beam.
    const facingScreen = ss(0.16, 0.26, p) * (1 - ss(0.42, 0.52, p))
    st.density = 0.6 * (1 - 0.8 * facingScreen)
    st.dust = 1 - 0.7 * facingScreen
    // A booth this close to the lens: the projector's own glow is softer until you leave it.
    st.exposure = 3
    // A portrait frame is mostly the dark hall around a thin beam: widen, thicken, brighten and lift it
    // there (the lift waits until the name has left the screen, so the title card keeps its framing).
    if (portrait) {
      const w = ss(0.22, 0.3, p) * (1 - ss(0.66, 0.74, p))
      st.fov = 62 + 10 * w
      st.density = (0.6 + 0.6 * w) * (1 - 0.8 * facingScreen)
      st.lamp *= 1 + 2.2 * w
      st.exposure = 3 + 3 * w
      out.target.y += 2.5 * w * (1 - facingScreen)
    }
  } else if (sec === 'work') {
    // Projects and the lobby cover the stage. Hold bare paper under their edges.
    out.pos.copy(portrait ? WORK_POS_PORTRAIT : WORK_POS)
    out.target.copy(portrait ? WORK_LOOK_PORTRAIT : WORK_LOOK)
    st.sketch = { r: 40, origin: SCREEN, band: 1.6, colourBehind: false, ink: 0, ...PROJECTOR }
  } else if (sec === 'three') {
    // The journey: drawn onto the page, colour blooms around the traveller and travels with him,
    // and at the end the colour recedes to a faint drawing that Chapter Four's drawing replaces (never bare paper).
    const p = s.three
    st.journey = { p }
    const q = ss(0.97, 0.99, p) // the recede; its tail sweeps past the far ground too, so none is left in colour
    const r = THREE.MathUtils.lerp(-6, R3, ss(0.025, 0.06, p)) - q * 60 - q ** 6 * 2000
    st.sketch = { follow: true, dir: ALONG, r, band: 1.0, ink: ss(0, 0.02, p) * (1 - 0.65 * ss(0.99, 0.999, p)), grid: 0.3, shimmer: 0.6, tint: '#3b2f22', tint2: '#7a6448' } // an ink crest, not the grass's lime
  } else if (sec === 'four') {
    // Press Start: drawn onto the page around you and blooming into the neon coast; the wave to the
    // block world is the coast's own (arcade.js), then clouds to the village and a console boot to
    // night ops (levels.js: one world at a time, swapped under a covering transition). It ends as a
    // film does: the game is on the cinema's screen, and the camera backs out of it to your seat in
    // the hall, where Chapter Five begins.
    const p = s.four
    st.game = levelAt(p, s.still) // { level, p (the level's own), kind, phase, cover }
    st.game.still = s.still // reduced motion: the wave and the transitions are cuts
    const ap = st.game.i === 0 ? st.game.p : 1 // the coast's own progress, for its opening seam
    const bloom = ss(0.012, 0.07, ap)
    if (bloom < 1) st.sketch = { follow: true, r: -4 + bloom * 70, origin: SCREEN, band: 1.4, ink: 0.35 + 0.65 * ss(0, 0.012, ap), cell: s.still ? 0 : 22, ...NEON }
    else if (p > BACK) {
      const back = ss(BACK, 0.995, p)
      st.game.onScreen = true
      st.game.back = back
      inPos.copy(SCREEN).setZ(SCREEN.z - insideDistance(st.fov, aspect)) // where the screen exactly fills the frame
      out.pos.copy(inPos).lerp(SEAT_POS, back)
      out.target.copy(SCREEN).lerp(SEAT_LOOK, back)
      Object.assign(st, { focus: 15, exposure: 3, lamp: 1.6, density: 0.08 * back, dust: 0.05 * back })
    }
  } else if (sec === 'five') {
    // The Big Screen: ten scenes watched from a seat, on the cinema's screen (the camera never enters it).
    // It opens where Four left you, with Four's last world on the screen: that fades to black, the projector
    // flares for a new reel, the curtains part and the first scene comes up while the seat settles a few
    // rows closer (THEATER). The ten worlds swap under covering transitions that play on the screen too
    // (movies.js). At the end the final holds on the screen, the house lights begin to rise and the seat
    // settles back to where the epilogue begins (and fades the picture).
    const P = s.five
    const IN = five.LEVELS[0].walk[0] // the first scene's own walk starts here
    // The open and the close keep their length in svh as the chapter grows: timed in the three-world chapter's
    // P (where the open ended at 0.06 and the close ran 0.93..1), mapped from today's.
    const p = P < IN ? (P / IN) * 0.06 : P > five.BACK ? 0.93 + ((P - five.BACK) / (1 - five.BACK)) * 0.07 : P
    const seat = theaterSeat(aspect)
    const settle = P < IN ? ss(0.004, 0.05, p) : P > five.BACK ? 1 - ss(0.94, 0.995, p) : 1
    out.pos.copy(SEAT_POS).lerp(seat.pos, settle)
    out.target.copy(SEAT_LOOK).lerp(seat.look, settle)
    st.fov = lerp(st.fov, seat.fov, settle)
    st.breathe = settle * THEATER.drift
    st.screening = settle // fade the auditorium lighting and upholstery in and out with this seat
    st.hand = lerp(1, THEATER.hand, settle) // the rows in front are close: the pointer moves the seat less
    Object.assign(st, { focus: 15, exposure: lerp(3, THEATER.exposure, settle), lamp: 1.6, density: lerp(0.08, seat.haze, settle), dust: lerp(0.05, seat.dust, settle) })
    if (P < IN) {
      // The screen's own light: the lamp dims with Four's world (so the bare screen is dark when it goes),
      // flares on the white leader, goes dark again, and is back under the first scene (lighting only the haze).
      const flare = s.still ? 0 : ss(0.014, 0.019, p) * (1 - ss(0.021, 0.028, p))
      const up = ss(0.04, 0.056, p)
      // Meet under the leader and part on the first frame. The Contents jump lands
      // at .03, with both panels at rest. Under reduced motion cut on black.
      st.curtain = s.still ? +(p >= 0.028 && p < 0.04) : ss(0.005, 0.019, p) * (1 - ss(0.032, 0.055, p))
      st.game = p < 0.0125
        ? { level: FOUR_LAST, p: 1, onScreen: true, show: 1 - ss(0.002, 0.012, p) } // as Four left it: through the hall's own grade
        : { level: five.FIRST, p: 0, onScreen: true, show: up, theater: ss(0.0125, 0.03, p) }
      st.card = CARDS.leader // Five's new reel: a blank white leader, which the projector flares on
      st.lamp = 1.6 * (1 - ss(0.002, 0.012, p)) + 9 * flare + 1.6 * up
      st.density += 0.3 * flare
      st.dust += 0.2 * flare
      st.bloom = 1 + 1.5 * flare
    } else if (P > five.BACK) {
      st.game = { level: five.LAST, p: 1, onScreen: true, theater: 1 }
      st.house = HOUSE_UP * ss(0.94, 1, p) // the house lights start to come up under the final; the epilogue takes them on
    } else {
      st.game = five.levelAt(P, s.still) // { level, p (the world's own), kind, phase, cover }
      st.game.onScreen = true
      st.game.theater = 1
    }
    st.game.share = seat.share // the picture is drawn at the size the screen has from the seat (world.js)
    st.game.still = s.still // reduced motion: the transitions are cuts, the suit-up is shown finished
  } else {
    const e = s.epilogue
    const u = ss(0.05, 1.0, e) // the dolly runs to the last frame, so the house never freezes under the panel
    EPI_POS.getPoint(u, out.pos)
    EPI_LOOK.getPoint(u, out.target)
    const up = ss(0.08, 0.6, e)
    // The house lights wash the screen (their light floors its dark field), so they stop at 45%, the hall's
    // exposure holds it bright, and the projector rises well above them while the beam's haze and bloom
    // thin out: the end card stays lit on a dark field. The screen keeps only the name: the address lives only
    // in the contact card below it (Epilogue.jsx), so it is never shown twice.
    // The projector leads the house, on the arrival: the lamp is up and haze, dust and bloom are cleared
    // by the time the epilogue is 40% risen, so the end card is lit as the contact card arrives below it.
    const lampUp = ss(0.12, 0.4, s.epiIn)
    // The end card sends one reflection across the carpet and over the recliners.
    // Travel and intensity both follow the lamp, including a backwards scrub.
    if (!s.still && s.epiIn > 0.12 && s.epiIn < 0.75) {
      st.reflection = ss(0.12, 0.48, s.epiIn)
      st.reflectionLight = ss(0.12, 0.28, s.epiIn) * (1 - ss(0.36, 0.75, s.epiIn))
    }
    st.house = lerp(HOUSE_UP, 0.45, up) // from where Five's close left them
    st.lamp = 1 + 17 * lampUp // bright enough that the title reads near white; the field below is darker to match
    st.exposure = THREE.MathUtils.lerp(3, 2.6, up)
    st.dust = lerp(0.05, 0.007, lampUp)
    st.density = 0.2 * (1 - lampUp) // a thinner beam than the prologue's, so the card reads through it
    st.bloom = 1 - 0.8 * lampUp
    st.card = CARDS.end
    // Arriving from Chapter Five's close: the final is still on the screen; it fades out as the
    // epilogue rises, and the end card comes up behind it.
    const fade = 1 - ss(0.08, 0.3, s.epiIn) // off the screen before the title is fully lit
    if (fade > 0) st.game = { level: five.LAST, p: 1, onScreen: true, show: fade, theater: fade, share: theaterSeat(aspect).share }
  }

  // A hand on the camera: gentle parallax from the pointer.
  out.pos.x += mouse.x * 0.18 * (st.hand ?? 1)
  out.pos.y += mouse.y * 0.1 * (st.hand ?? 1)
  return st
}

if (import.meta.env?.DEV) {
  // Five never leaves the seat: every stretch of it is a picture on the screen, sized for the frame.
  const at = (P, aspect, still = false) => stateAt({ five: P, four: 1, three: 1, work: 1, workIn: 1, epilogue: 0, epiIn: 0, still }, { x: 0, y: 0 }, aspect)
  for (const still of [false, true]) {
    console.assert(at(0.03 * five.UNIT, 1.6, still).curtain === 1, 'timeline: curtains meet at the Movies jump')
    console.assert(at(0.056 * five.UNIT, 1.6, still).curtain === 0, 'timeline: curtains clear the first scene')
  }
  console.assert(at(0.019 * five.UNIT, 1.6, true).lamp === 0, 'timeline: no projector flare under reduced motion')
  // The screen's top edge is under the header on every frame, and the 16:10 frame the seat was composed on is as it was.
  for (const [aspect, h] of [[0.46, 844], [1.6, 900], [16 / 9, 1080], [2.2, 625], [2.2, 577], [2.16, 390]]) {
    const seat = theaterSeat(aspect, h), top = ((1 - topTan(seat) / Math.tan(THREE.MathUtils.degToRad(seat.fov / 2))) / 2) * h
    console.assert(top > THEATER.head - 0.5, `timeline: the screen's top edge at ${aspect}, ${h} px: ${top.toFixed(1)}`)
  }
  console.assert(theaterSeat(1.6, 900).look.y === THEATER.wide.look.y, 'timeline: the 16:10 seat is as composed')
  for (const aspect of [0.46, 1.6, 2.4]) {
    const seat = theaterSeat(aspect, 900)
    console.assert(seat.share > 0.6 && seat.share <= 0.98 && seat.fov > 20 && seat.fov < 85, `timeline: Five's seat at ${aspect}`)
    for (const P of [0.0001, 0.01, 0.3, 0.6, 0.99, 0.9999]) {
      const st = at(P, aspect)
      console.assert(st.game.onScreen && st.pos.z < SCREEN.z - 15, `timeline: Five plays on the screen at ${P}`)
    }
  }
  console.assert(at(0.5, 1.6).game.theater === 1 && at(0.0001, 1.6).game.theater === undefined && Math.abs(at(0.5, 1.6).fov - theaterSeat(1.6).fov) < 1e-6, 'timeline: the picture path, the seat')
}

export { LENS }
