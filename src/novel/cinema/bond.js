import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { loadTraveller, alohaLinear, wearSuit, loadSuit } from './films/kit'

/*
 * Chapter Five, world 7: the gun barrel (James Bond, a fan's homage to the famous opening, not a copy of it).
 * A black frame; a row of white dots slides across; the last one stops and opens into the view down a rifled
 * barrel, its helical lands catching the light of a bright white field beyond the muzzle. He walks across that
 * circle in profile in a dark suit (suits/stealth.glb, the black outfit, worn as a dark silhouette; his own
 * head), turns to the lens and fires once. A red wash runs down the frame in long drips; the barrel sways and
 * sinks, the circle drifts down and closes to a dot, and the dot rises and opens on a night terrace above the
 * sea: a stone balustrade, globe lamps, the lit arched windows of a casino behind him, the moon's path on the
 * water. He leans on the rail; then, his back to it, sets his cuff and looks up; far out, lightning, as the STORM comes in.
 * No logos, film text or any actor's likeness; the gun is generic.
 * Beats in p (all derived from p and t, so it scrubs both ways):
 *   0    .095  white: the LASER cover's flare burns out onto it
 *   .095 .135  the white closes to a dot at the left of a black frame
 *   .135 .235  a row of white dots slides across; the last stops where the muzzle is
 *   .235 .31   it opens to the muzzle's circle and the barrel's rifling comes up out of the black
 *   .29  .43   he walks in from the right in profile and stops in the middle; the barrel follows him
 *   .425 .478  he turns to the lens and raises the gun; .485 he fires (the flash; the barrel jolts)
 *   .50  .585  the red runs down the frame in drips until it covers it
 *   .58  .668  the barrel sways and sinks, the walls go dark, the circle drifts down and closes to a dot
 *   .668 .77   on the terrace at night: the dot rises to the middle and opens onto it
 *   .67  .79   from over the sea: the casino's lit windows, the lamps, him leaning on the rail
 *   .79  .908  on the terrace in front of him, his back to the rail, the moon and its path on the sea behind: he
 *              sets his left cuff (.80 .875) and looks up at the lens (.86 .90); lightning far out from .85
 *   .908 1     the STORM cover
 * Shots: the gun's view (the camera is the gunman's eye down the barrel, which sways on its own, so the circle
 * drifts in the frame); from over the sea onto the terrace; a three-quarter on the terrace, the sea behind him. Each has a
 * phone framing (the circle narrower in a tall frame, the gun further back so he still fits it).
 *
 * CONTRACT (as vault.js's; world.js, timeline.js and movies.js rely on it)
 *   export function createBond(renderer, { loader, normalize, mobile }) -> { scene, camera, update, built }
 *   update(state, t, aspect): state.p 0..1 (scrubs both ways; everything derives from p and t), state.still
 *   (reduced motion: no sway, wobble or camera breath; the beats still follow p), state.portrait, state.mobile,
 *   state.cover. Returns { here, dream, grade }. Units: metres, y up, the traveller 1.72 m tall. Camera: a
 *   PerspectiveCamera with a 40 degree vertical fov. The frame has no sRGB encode after (Neutral) tone mapping:
 *   the white field is drawn at 3 to read white. Built in ~4 ms steps (`built` false until whole).
 * The two sets share one scene: the white field round the origin (inside a white dome 60 m across, which hides
 * everything else) and the terrace 400 m away at TER; whichever is not in use is scaled to nothing (never
 * hidden, so world.prepare() compiles it at p = 0).
 */
const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b)
const lerp = THREE.MathUtils.lerp
const clamp = THREE.MathUtils.clamp

// ---- the beats (see the header)
const IRIS = [0.095, 0.135], DOTS = [0.135, 0.235], OPEN = [0.235, 0.285], REVEAL = [0.268, 0.33]
const WALK = [0.29, 0.43], TURN = [0.425, 0.468], AIM = [0.445, 0.478], FIRE = 0.485
const RED = [0.5, 0.585], SINK = [0.58, 0.668], DARK = [0.612, 0.652], CLOSE = [0.618, 0.666], CUT = 0.668, RISE = [0.672, 0.77]
const N_DOTS = 6
const SUNK = -Math.tan(0.13) / Math.tan(THREE.MathUtils.degToRad(20)) // where the sunk barrel leaves the circle (the frame's height spans -1..1)

// ---- the white field: he walks along z = 0 toward -x; the gunman's eye is at GUN (z further back on a phone)
const GUN_Y = 1.32, GUN_Z = 9, GUN_Z_TALL = 13
const X0 = 4.2 // where he starts, out of the circle to the right
const FIELD = 3 // the white field's value, before tone mapping (reads as white after it)
// ---- the barrel: bore radius, length, twist (rad per metre), groove depth; the circle's size on screen
const BR = 0.05, BL = 0.62, TWIST = 6.2, GD = 0.0019, LANDS = 6
const CIRCLE = 0.4, CIRCLE_TALL = 0.58 // the muzzle's diameter: of the frame's height (wide), of its width (tall)
// ---- the terrace, 400 m off; he stands at the rail, facing the sea (-z)
const TER = new THREE.Vector3(0, 0, -400)
const ME = new THREE.Vector3(0.4, 0, -2.6) // him, relative to TER
const RAIL_Z = -3, RAIL_Y = 1.04, SEA_Y = -16
const MOON = new THREE.Vector3(-0.3, 0.19, -1).normalize()

// Terrace shots: [p0, p1, from, to, look from, look to, fov], relative to TER. Hard cut between them.
const T_WIDE = [
  [CUT, 0.79, [-1.9, 2.15, -8.2], [-1.5, 2.05, -7.2], [0.5, 1.55, -1.2], [0.45, 1.5, -1.4], 40], // from over the sea: the lit casino, the lamps, him at the rail
  [0.79, 1.01, [1.6, 1.4, -0.25], [1.42, 1.4, -0.55], [0.4, 1.3, -2.6], [0.4, 1.32, -2.6], 40], // on the terrace, in front of him: the sea and the moon behind
]
const T_TALL = [
  [CUT, 0.79, [-0.9, 2.2, -9.2], [-0.75, 2.1, -8.1], [0.4, 1.6, -1.4], [0.4, 1.55, -1.5], 46],
  [0.79, 1.01, [1.2, 1.45, -0.4], [1.1, 1.45, -0.65], [0.4, 1.25, -2.6], [0.4, 1.27, -2.6], 46],
]

// his x on the walk: a steady pace that eases to a stop (the clip's phase follows the distance, so no sliding)
function walkX(p) {
  const u = clamp((p - WALK[0]) / (WALK[1] - WALK[0]), 0, 1)
  const d = u < 0.7 ? u : 0.7 + (u - 0.7) - ((u - 0.7) ** 2) / 0.6
  return X0 * (1 - d / 0.85)
}

export function createBond(renderer, { loader, mobile = false } = {}) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0, 0, 0)
  const camera = new THREE.PerspectiveCamera(40, 1, 0.005, 60)
  scene.add(camera)
  const here = new THREE.Vector3(X0, 1, 0)
  const grade = { bloom: 0.4, threshold: 0.9, vignette: 0.3, grain: 0.25, scan: 0 }
  const out = { here, dream: 0, grade }

  // The gun's eye: down the barrel at him (the aim follows him with a lag, so he walks into the circle).
  const _c = new THREE.Vector3(), _l = new THREE.Vector3()
  const gunEye = (p, portrait, t, still) => {
    const xm = walkX(p)
    const ax = 0.55 * xm
    _c.set(ax * 0.15, GUN_Y, portrait ? GUN_Z_TALL : GUN_Z)
    _l.set(ax, 0.98, 0)
    if (!still) {
      _l.x += Math.sin(t * 0.7) * 0.025 + Math.sin(t * 1.9 + 1) * 0.008
      _l.y += Math.sin(t * 0.9 + 2) * 0.02
    }
    camera.fov = 40
    camera.near = 0.005
    camera.far = 80
    camera.position.copy(_c)
    camera.lookAt(_l)
  }
  const terraceShot = (p, portrait, t, still) => {
    const list = portrait ? T_TALL : T_WIDE
    let s = list[0]
    for (let i = 1; i < list.length; i++) if (p >= list[i][0]) s = list[i]
    const e = clamp((p - s[0]) / (s[1] - s[0]), 0, 1)
    _c.set(lerp(s[2][0], s[3][0], e), lerp(s[2][1], s[3][1], e), lerp(s[2][2], s[3][2], e)).add(TER)
    _l.set(lerp(s[4][0], s[5][0], e), lerp(s[4][1], s[5][1], e), lerp(s[4][2], s[5][2], e)).add(TER)
    if (!still) {
      _c.x += Math.sin(t * 0.53) * 0.012
      _c.y += Math.sin(t * 0.71 + 1) * 0.008
    }
    camera.fov = s[6]
    camera.near = 0.1
    camera.far = 4000
    camera.position.copy(_c)
    camera.lookAt(_l)
  }
  const aim = (p, portrait, t, still) => {
    if (p < CUT) gunEye(p, portrait, t, still)
    else terraceShot(p, portrait, t, still)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
  const frame = (state, aspect) => {
    camera.aspect = aspect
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
    const loads = Promise.all([loadTraveller(loader), loadSuit(loader, 'stealth')])
    loads.catch(() => {})
    const S = mobile ? 512 : 1024
    const canvas = (w, h, draw, wrap = true) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      draw(c.getContext('2d'), w, h)
      const tx = new THREE.CanvasTexture(c)
      tx.colorSpace = THREE.NoColorSpace
      if (wrap) tx.wrapS = tx.wrapT = THREE.RepeatWrapping
      tx.anisotropy = 8
      return tx
    }

    // ------------------------------------------------------------ light (moved between the two sets in update)
    const hemi = new THREE.HemisphereLight('#ffffff', '#ffffff', 1.4)
    const key = new THREE.SpotLight('#ffffff', 2.4, 0, 0.42, 0.7, 0)
    key.castShadow = true
    key.shadow.mapSize.setScalar(mobile ? 1024 : 2048)
    key.shadow.bias = -0.0004
    key.shadow.normalBias = 0.02
    key.shadow.camera.near = 1
    key.shadow.camera.far = 30
    const lampL = new THREE.PointLight('#ffc480', 0, 9, 2), lampR = new THREE.PointLight('#ffc480', 0, 9, 2)
    lampL.position.set(TER.x - 3.2, 1.9, TER.z + RAIL_Z)
    lampR.position.set(TER.x + 3.2, 1.9, TER.z + RAIL_Z)
    const moon = new THREE.DirectionalLight('#8ea6e0', 0) // the moon, no shadow (the key casts the one shadow)
    moon.position.copy(MOON).multiplyScalar(50).add(TER)
    moon.target.position.copy(TER)
    scene.add(hemi, key, key.target, lampL, lampR, moon, moon.target)

    // ------------------------------------------------------------ the white field: a white dome, a floor that only takes his shadow
    const fieldSet = new THREE.Group()
    const dome = new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(FIELD, FIELD, FIELD), side: THREE.BackSide }))
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: '#2a2622', opacity: 0.55 }))
    floor.receiveShadow = true
    floor.position.y = 0.001
    floor.renderOrder = 1
    fieldSet.add(dome, floor)
    scene.add(fieldSet)
    await step()

    // ------------------------------------------------------------ the barrel: a rifled bore, lit by the bright field beyond its muzzle
    // In its own frame the bore runs from the breech (z 0) to the muzzle (z -BL); the camera sits inside it, L short of the muzzle.
    // The tube is smooth: the rifling (six grooves, bevelled flanks, a right-hand twist) is in its shading, worked out per pixel
    // from the bore's own angle and depth, so the flanks stay crisp and never step or shimmer.
    const bore = new THREE.CylinderGeometry(BR, BR, BL, mobile ? 72 : 128, 6, true).rotateX(Math.PI / 2).translate(0, 0, -BL / 2)
    const boreU = { uCam: { value: new THREE.Vector3() }, uFlash: { value: 0 }, uLit: { value: 1 } }
    const barrel = new THREE.Mesh(bore, new THREE.ShaderMaterial({
      uniforms: boreU,
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */ `
        uniform vec3 uCam; uniform float uFlash, uLit; varying vec3 vPos;
        const float ZM = ${(-BL).toFixed(4)}, R = ${BR.toFixed(4)}, TAU = 6.2831853;
        const float LANDS = ${LANDS}., TW = ${TWIST.toFixed(3)}, DEPTH = ${GD.toFixed(4)};
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        // a smoothstep and its slope
        vec2 sst(float a, float b, float x) { float u = clamp((x - a) / (b - a), 0., 1.); return vec2(u * u * (3. - 2. * u), 6. * u * (1. - u) / (b - a)); }
        void main() {
          vec3 p = vPos;
          float th = atan(p.y, p.x);
          // the groove's phase across the bore, and how fast it changes on screen (for the flanks' width)
          float fw = min(fwidth(th), fwidth(atan(-p.y, -p.x)));
          float fwf = LANDS / TAU * (fw + TW * fwidth(p.z));
          float f = fract(LANDS * (th + TW * p.z) / TAU);
          float bev = max(0.06, fwf * 1.2), W = 0.46;
          vec2 up = sst(0., bev, f), dn = sst(W - bev, W, f);
          float g = up.x * (1. - dn.x); // 1 on a groove's floor, 0 on a land
          float dg = up.y * (1. - dn.x) - up.x * dn.y; // its slope in f
          float drdf = DEPTH * dg * LANDS / TAU;
          vec3 rh = vec3(cos(th), sin(th), 0.), tt = vec3(-sin(th), cos(th), 0.);
          vec3 n = normalize(-rh + tt * drdf / R + vec3(0., 0., drdf * TW)); // toward the axis, tipped by the flanks
          float d = max(p.z - ZM, 0.); // how far from the muzzle
          vec3 V = normalize(uCam - p);
          // the light: the bright disc of the opening. Its direct light falls off fast down the bore.
          vec3 L = normalize(vec3(-p.xy, ZM - p.z));
          float reach = exp(-d / (R * 2.4));
          float diff = max(dot(n, L), 0.) * reach;
          // the opening seen in the polished steel: follow the mirrored ray on to the muzzle's plane
          vec3 Rf = reflect(-V, n);
          float mirror = 0.;
          if (Rf.z < -1e-4) {
            float t = (ZM - p.z) / Rf.z;
            mirror = smoothstep(R * 1.35, R * 0.75, length(p.xy + Rf.xy * t));
          }
          float F = 0.45 + 0.55 * pow(1. - max(dot(n, V), 0.), 4.);
          // the lands are worn bright, the grooves' floors duller and oily; fine broaching lines along the twist
          float grit = 0.9 + 0.2 * hash(floor(vec2(th * 160., p.z * 900.)));
          float polish = mix(1.15, 0.25, g) * grit;
          vec3 steel = vec3(0.55, 0.57, 0.6);
          vec3 c = steel * (diff * 0.4 + 0.004 + 0.02 * reach);
          c += steel * mirror * F * polish * (0.06 + 1.3 * reach);
          // the crown: the last millimetres of the bore take the field's full light
          c += vec3(0.9) * smoothstep(0.01, 0., d) * (0.3 + 0.7 * max(dot(n, L), 0.));
          // the shot's flash, a warm flicker in the steel
          c *= uLit * (1. + uFlash * vec3(0.9, 0.7, 0.45));
          gl_FragColor = vec4(c, 1.);
        }`,
    }))
    barrel.frustumCulled = false
    scene.add(barrel)
    await step()

    // ------------------------------------------------------------ the screen's veil (black and the red, multiplied) and marks (the white dots)
    const VERT = 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0., 1.); }'
    // The red, shared by both: a sheet that runs down from the top, led by long drips with rounded ends. Returns its
    // cover (x) and how far inside its running edge this is (y), at q (the frame's height spans -1..1).
    const REDS = /* glsl */ `
      float h1(float n) { return fract(sin(n * 91.345) * 47453.5453); }
      vec2 redAt(vec2 q, float k, float aspect, float px) {
        float front = 1.1 - k * 2.5; // the sheet's lower edge: past the frame's foot at k = 1
        front += 0.025 * sin(q.x * 9. + 1.3) + 0.015 * sin(q.x * 23. + 4.);
        float edge = front;
        for (int i = 0; i < 22; i++) {
          float fi = float(i);
          float x = (h1(fi + 1.) * 2. - 1.) * (aspect + 0.1);
          float w = 0.016 + 0.045 * h1(fi + 7.);
          float sp = 0.3 + 1.1 * h1(fi + 13.);
          float len = min(k * 3., 1.) * sp * 0.32 * (0.5 + 0.5 * h1(fi + 19.));
          // a drip: a tongue that narrows from where it leaves the sheet to a round head
          float dy = clamp((front - q.y) / max(len, 1e-3), 0., 1.);
          float u = (q.x - x) / (w * (1. + 0.8 * (1. - dy)));
          float head = len - w + w * sqrt(max(0., 1. - u * u));
          edge = min(edge, front - max(0., head) * step(abs(u), 1.));
        }
        float e = q.y - edge;
        return vec2(smoothstep(-px, px, e) * step(0.001, k), smoothstep(0., 0.04, e));
      }`
    const veilU = { uAspect: { value: 1 }, uPx: { value: 0.002 }, uBlack: { value: 1 }, uHole: { value: new THREE.Vector3(0, 0, 0) }, uRed: { value: 0 } }
    const veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: veilU,
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        uniform float uAspect, uPx, uBlack, uRed; uniform vec3 uHole; varying vec2 vP;
        ${REDS}
        void main() {
          vec2 q = vec2(vP.x * uAspect, vP.y);
          float hole = 1. - smoothstep(-uPx, uPx, length(q - uHole.xy) - uHole.z);
          float m = mix(1., hole, uBlack);
          vec2 r = redAt(q, uRed, uAspect, uPx);
          vec3 red = vec3(0.42, 0.006, 0.012) * mix(0.5, 1., r.y); // darker where it runs thick at the edge
          gl_FragColor = vec4(mix(vec3(m), vec3(m) * red, r.x), 1.);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    }))
    // over it: the white (the dots), and the red's own body where the frame behind is dark (the barrel's walls)
    const marksU = { uAspect: { value: 1 }, uPx: { value: 0.002 }, uX: { value: 0 }, uY: { value: 0 }, uGap: { value: 0.36 }, uR: { value: 0.07 }, uR0: { value: 3 }, uLast: { value: 1 }, uOn: { value: 1 }, uRed: { value: 0 }, uBlack: { value: 0 } }
    const marks = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: marksU,
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        uniform float uAspect, uPx, uX, uY, uGap, uR, uR0, uLast, uOn, uRed, uBlack; varying vec2 vP;
        ${REDS}
        void main() {
          vec2 q = vec2(vP.x * uAspect, vP.y);
          float a = 0.;
          for (int k = 0; k < ${N_DOTS}; k++) {
            float fk = float(k);
            float r = k == 0 ? uR0 : uR;
            float on = k == ${N_DOTS - 1} ? uLast : 1.;
            a = max(a, on * (1. - smoothstep(-uPx, uPx, length(q - vec2(uX - fk * uGap, uY)) - r)));
          }
          a *= uOn;
          vec2 rr = uRed > 0.001 ? redAt(q, uRed, uAspect, uPx) : vec2(0.);
          float body = rr.x * 0.2 * (1. - uBlack) * mix(0.6, 1., rr.y);
          gl_FragColor = a > 0.001 ? vec4(vec3(${FIELD.toFixed(1)}), a) : vec4(0.3, 0.008, 0.01, body);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }))
    for (const m of [veil, marks]) m.frustumCulled = false
    veil.renderOrder = 1000
    marks.renderOrder = 1001
    scene.add(veil, marks)
    await step()

    // ------------------------------------------------------------ the gun and its flash
    const gunGeo = mergeGeometries([
      new THREE.BoxGeometry(0.03, 0.034, 0.165).translate(0, 0.028, 0.045), // the slide
      new THREE.BoxGeometry(0.027, 0.095, 0.045).rotateX(0.28).translate(0, -0.022, -0.012), // the grip
      new THREE.BoxGeometry(0.008, 0.03, 0.04).translate(0, -0.006, 0.03), // the guard
    ])
    const gun = new THREE.Mesh(gunGeo, new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.35, metalness: 0.8 }))
    gun.castShadow = true
    const flashTex = canvas(128, 128, (g, w) => {
      const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2)
      gr.addColorStop(0, 'rgba(255,255,255,1)')
      gr.addColorStop(0.18, 'rgba(255,236,190,.9)')
      gr.addColorStop(0.45, 'rgba(255,170,70,.35)')
      gr.addColorStop(1, 'rgba(255,120,30,0)')
      g.fillStyle = gr
      g.fillRect(0, 0, w, w)
      // a four-point star
      g.globalCompositeOperation = 'lighter'
      g.fillStyle = 'rgba(255,230,180,.5)'
      g.fillRect(w / 2 - 2, 4, 4, w - 8)
      g.fillRect(4, w / 2 - 2, w - 8, 4)
    }, false)
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, color: new THREE.Color(3, 2.6, 2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
    flash.scale.setScalar(1e-4)
    scene.add(gun, flash)
    await step()

    // ------------------------------------------------------------ the terrace at night
    const terSet = new THREE.Group()
    terSet.position.copy(TER)
    scene.add(terSet)
    // the sky: pinned to the far plane; dusk-blue at the horizon to near black, the moon and its halo, stars, lightning far out
    const skyU = { uMoon: { value: MOON }, uFlash: { value: 0 }, uTime: { value: 0 } }
    const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), new THREE.ShaderMaterial({
      uniforms: skyU,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = (projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.)).xyww; }',
      fragmentShader: /* glsl */ `
        uniform vec3 uMoon; uniform float uFlash, uTime; varying vec3 vDir;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 c = mix(vec3(0.030, 0.042, 0.075), vec3(0.004, 0.006, 0.016), smoothstep(0., 0.45, h));
          float m = max(dot(d, uMoon), 0.);
          c += vec3(0.05, 0.06, 0.09) * pow(m, 6.) + vec3(0.18, 0.19, 0.22) * pow(m, 90.);
          c = mix(c, vec3(2.6, 2.5, 2.3), smoothstep(0.99993, 0.99996, m)); // the disc
          // stars, fewer toward the moon and the horizon
          vec3 s = d * 340.;
          vec3 cell = floor(s);
          float st = step(0.9965, hash(cell)) * smoothstep(0.42, 0.0, length(fract(s) - 0.5));
          c += vec3(0.5, 0.55, 0.65) * st * smoothstep(0.03, 0.2, h) * (1. - pow(m, 20.)) * (0.4 + 0.6 * hash(cell + 3.));
          // a far bank of cloud on the horizon, lit from inside by the storm's flashes
          float bank = smoothstep(0.075, 0.0, h) * smoothstep(-0.01, 0.01, h);
          c = mix(c, vec3(0.012, 0.014, 0.022), bank * 0.8);
          c += vec3(0.55, 0.6, 0.8) * uFlash * bank * (0.6 + 0.4 * sin(d.x * 9. + d.z * 5.));
          c += vec3(0.08, 0.09, 0.12) * uFlash * smoothstep(0.4, 0., h);
          gl_FragColor = vec4(c, 1.);
        }`,
    }))
    sky.frustumCulled = false
    sky.renderOrder = -1
    // the sea, far below: waves as summed slopes, the sky and the moon's path in them, fading to haze
    const seaU = { uCam: { value: new THREE.Vector3() }, uMoon: { value: MOON }, uTime: { value: 0 }, uFlash: { value: 0 } }
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: seaU,
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `
        uniform vec3 uCam, uMoon; uniform float uTime, uFlash; varying vec3 vW;
        vec2 slope(vec2 p, float t, float fade) {
          vec2 g = vec2(0.);
          // direction, wavelength (m), amplitude/length, speed
          vec4 W[6];
          W[0] = vec4(0.9, 0.42, 34., 0.05); W[1] = vec4(-0.4, 0.92, 21., 0.06); W[2] = vec4(0.7, -0.71, 13., 0.07);
          W[3] = vec4(0.2, 0.98, 7.3, 0.08); W[4] = vec4(-0.85, 0.53, 4.1, 0.09); W[5] = vec4(0.55, 0.83, 2.3, 0.1);
          for (int i = 0; i < 6; i++) {
            vec2 dir = normalize(W[i].xy);
            float k = 6.2831 / W[i].z;
            float f = float(i) < 3. ? 1. : fade;
            g += dir * W[i].w * f * cos(dot(dir, p) * k + t * sqrt(9.8 * k));
          }
          return g;
        }
        void main() {
          vec3 V = normalize(uCam - vW);
          float dist = length(vW.xz - uCam.xz);
          float fade = exp(-dist / 260.);
          vec2 g = slope(vW.xz, uTime, fade) * (0.35 + 0.65 * exp(-dist / 1400.));
          vec3 N = normalize(vec3(-g.x, 1., -g.y));
          vec3 R = reflect(-V, N);
          R.y = abs(R.y);
          float fres = 0.02 + 0.98 * pow(1. - max(dot(N, V), 0.), 5.);
          vec3 skyc = mix(vec3(0.030, 0.042, 0.075), vec3(0.006, 0.009, 0.02), smoothstep(0., 0.45, R.y));
          float m = max(dot(R, uMoon), 0.);
          vec3 c = vec3(0.002, 0.005, 0.01) + skyc * fres * 1.2;
          c += vec3(2.2, 2.1, 1.9) * (pow(m, 900.) * 6. + pow(m, 120.) * 0.25) * (0.5 + 0.5 * fade);
          c += vec3(0.1, 0.11, 0.16) * pow(m, 12.) * 0.25;
          c += vec3(0.06, 0.07, 0.1) * uFlash * fres;
          // the horizon's haze
          c = mix(c, vec3(0.026, 0.036, 0.064), smoothstep(800., 2300., dist));
          gl_FragColor = vec4(c, 1.);
        }`,
    }))
    sea.position.set(0, SEA_Y, -2400)
    // the far shore: a dark headland to the left with a town's lights along its foot
    const shore = (() => {
      const pts = [], cols = [], n = 120, ridge = []
      let s = 7
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
      for (let i = 0; i <= n; i++) {
        const u = i / n
        const x = lerp(-2600, -170, u), z = lerp(-2200, -520, u ** 0.8)
        const hgt = 18 + 70 * Math.sin(u * 2.6 + 0.4) ** 2 + 18 * Math.sin(u * 17) * Math.sin(u * 5) + 6 * Math.sin(u * 61)
        ridge.push(x, SEA_Y - 2, z, x, SEA_Y + Math.max(6, hgt * (1 - u * 0.75)), z)
        for (let k = 0; k < (mobile ? 2 : 4); k++) {
          const a = rnd()
          pts.push(x + (rnd() - 0.5) * 20, SEA_Y + 1 + a * a * 22 * (1 - u * 0.6), z + (rnd() - 0.5) * 30)
          const w = 0.5 + 0.5 * rnd()
          cols.push(1.6 * w, 1.05 * w, 0.55 * w)
        }
      }
      const idx = []
      for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3)
      const rg = new THREE.BufferGeometry()
      rg.setAttribute('position', new THREE.Float32BufferAttribute(ridge, 3))
      rg.setIndex(idx)
      const land = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.006, 0.008, 0.014), side: THREE.DoubleSide }))
      const lg = new THREE.BufferGeometry()
      lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
      lg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
      const lights = new THREE.Points(lg, new THREE.PointsMaterial({ size: mobile ? 2.5 : 2, sizeAttenuation: false, vertexColors: true, depthWrite: false }))
      return [land, lights]
    })()
    terSet.add(sky, sea, ...shore)
    await step()

    // the stone: travertine slabs for the floor, a plain warm stone for the balustrade
    const slabs = canvas(S, S, (g, w) => {
      let s = 3
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
      const q = w / 2
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        const v = 196 + rnd() * 18
        g.fillStyle = `rgb(${v},${v - 8},${v - 22})`
        g.fillRect(i * q, j * q, q, q)
        // the stone's own streaks and pits
        for (let k = 0; k < 40; k++) {
          g.fillStyle = `rgba(${rnd() < 0.5 ? '120,105,85' : '235,228,210'},${0.05 + rnd() * 0.08})`
          g.fillRect(i * q, j * q + rnd() * q, q, 1 + rnd() * 4)
        }
        for (let k = 0; k < 70; k++) {
          g.fillStyle = 'rgba(90,80,65,.35)'
          g.beginPath()
          g.arc(i * q + rnd() * q, j * q + rnd() * q, 0.6 + rnd() * 1.8, 0, 7)
          g.fill()
        }
      }
      g.fillStyle = '#5d554a'
      for (let i = 0; i <= 2; i++) {
        g.fillRect(i * q - 2, 0, 4, w)
        g.fillRect(0, i * q - 2, w, 4)
      }
    })
    slabs.repeat.set(16 / 1.8, 7.8 / 1.8)
    const stone = new THREE.MeshStandardMaterial({ color: '#cbbfa8', roughness: 0.82 })
    const floorT = new THREE.Mesh(new THREE.PlaneGeometry(16, 7.8).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: slabs, roughness: 0.6 }))
    floorT.position.set(0, 0, 0.9)
    floorT.receiveShadow = true
    // the balustrade: plinth, rail and coping in one; vase balusters (instanced); pillars with lamps
    const rail = new THREE.Mesh(mergeGeometries([
      new THREE.BoxGeometry(16, 0.16, 0.36).translate(0, 0.08, 0),
      new THREE.BoxGeometry(16, 0.1, 0.3).translate(0, 0.94, 0),
      new THREE.BoxGeometry(16, 0.05, 0.36).translate(0, 1.015, 0),
      new THREE.BoxGeometry(16, -SEA_Y + 1, 0.5).translate(0, SEA_Y / 2 - 0.5, -0.1), // the sea wall under the terrace's edge
    ]), stone)
    rail.position.z = RAIL_Z
    rail.castShadow = rail.receiveShadow = true
    const profile = [[0.07, 0], [0.07, 0.045], [0.05, 0.07], [0.045, 0.12], [0.075, 0.27], [0.085, 0.36], [0.07, 0.46], [0.045, 0.56], [0.036, 0.62], [0.05, 0.66], [0.066, 0.7], [0.066, 0.73]].map(([r, y]) => new THREE.Vector2(r, y))
    const pillarsX = [-7, -3.2, 3.2, 7]
    const bx = []
    for (let x = -7.8; x <= 7.8; x += 0.26) if (pillarsX.every(px => Math.abs(x - px) > 0.34)) bx.push(x)
    const balusters = new THREE.InstancedMesh(new THREE.LatheGeometry(profile, mobile ? 10 : 16), stone, bx.length)
    const m4 = new THREE.Matrix4()
    bx.forEach((x, i) => balusters.setMatrixAt(i, m4.makeTranslation(x, 0.16, RAIL_Z)))
    balusters.castShadow = balusters.receiveShadow = true
    const pillarGeo = mergeGeometries([
      new THREE.BoxGeometry(0.44, 1.12, 0.44).translate(0, 0.56, 0),
      new THREE.BoxGeometry(0.52, 0.07, 0.52).translate(0, 1.155, 0),
      new THREE.CylinderGeometry(0.025, 0.035, 0.52, 8).translate(0, 1.45, 0),
    ])
    const pillars = new THREE.InstancedMesh(pillarGeo, stone, pillarsX.length)
    pillarsX.forEach((x, i) => pillars.setMatrixAt(i, m4.makeTranslation(x, 0, RAIL_Z)))
    pillars.castShadow = pillars.receiveShadow = true
    const globes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.14, 20, 14), new THREE.MeshStandardMaterial({ color: '#fff3dc', emissive: new THREE.Color(1.0, 0.72, 0.42), emissiveIntensity: 2.6, roughness: 0.3 }), pillarsX.length)
    pillarsX.forEach((x, i) => globes.setMatrixAt(i, m4.makeTranslation(x, 1.86, RAIL_Z)))
    terSet.add(floorT, rail, balusters, pillars, globes)
    await step()
    // the casino behind him: a stone front with tall arched windows lit warm from inside, its night light painted in
    // (pools of lamplight on the stone under each window), as a colour map and a glow map
    const FW = 26, FH = 10
    const arches = (g, w, h, glow) => {
      const px = w / FW
      g.fillStyle = glow ? '#000' : '#5a5246'
      g.fillRect(0, 0, w, h)
      if (!glow) {
        // courses of stone, a cornice and a plinth
        g.fillStyle = 'rgba(20,16,12,.3)'
        for (let y = 0; y < h; y += px * 0.45) g.fillRect(0, y, w, 1)
        g.fillStyle = '#6e6556'
        g.fillRect(0, h - px * 7.7, w, px * 0.4)
        g.fillRect(0, h - px * 0.5, w, px * 0.5)
      }
      for (let i = 0; i < 7; i++) {
        const cx = (i - 3) * 3.4 * px + w / 2, ww = 1.7 * px, top = h - px * 6.6, bot = h - px * 0.6
        if (glow) {
          // the light the window throws on the stone round it
          const pool = g.createRadialGradient(cx, bot - px * 1.6, px * 0.4, cx, bot - px * 1.6, px * 3.4)
          pool.addColorStop(0, 'rgba(255,190,120,.22)')
          pool.addColorStop(1, 'rgba(255,190,120,0)')
          g.fillStyle = pool
          g.fillRect(cx - px * 3.4, top - px, px * 6.8, h - top + px)
        }
        g.beginPath()
        g.moveTo(cx - ww / 2, bot)
        g.lineTo(cx - ww / 2, top + ww / 2)
        g.arc(cx, top + ww / 2, ww / 2, Math.PI, 0)
        g.lineTo(cx + ww / 2, bot)
        g.closePath()
        if (glow) {
          const gr = g.createLinearGradient(0, top, 0, bot)
          gr.addColorStop(0, '#fff1c0')
          gr.addColorStop(0.45, '#ffdc8a')
          gr.addColorStop(1, '#d8963e')
          g.fillStyle = gr
          g.fill()
          // a chandelier's glow inside, the curtains drawn back at the sides, the mullions and transoms
          const ch = g.createRadialGradient(cx, top + ww * 0.9, 0, cx, top + ww * 0.9, ww * 0.55)
          ch.addColorStop(0, 'rgba(255,248,200,.8)')
          ch.addColorStop(1, 'rgba(255,255,240,0)')
          g.fillStyle = ch
          g.fillRect(cx - ww, top, ww * 2, ww * 2)
          g.fillStyle = 'rgba(80,36,10,.7)'
          g.fillRect(cx - ww / 2, top + ww * 0.4, ww * 0.17, bot - top)
          g.fillRect(cx + ww / 2 - ww * 0.17, top + ww * 0.4, ww * 0.17, bot - top)
          g.fillStyle = '#000'
          g.fillRect(cx - 1, top, 2, bot - top)
          for (let y = top + ww * 0.55; y < bot; y += px * 0.95) g.fillRect(cx - ww / 2, y, ww, 1.5)
        } else {
          g.fillStyle = '#2a1e14'
          g.fill()
          g.strokeStyle = '#7a7060'
          g.lineWidth = px * 0.14
          g.stroke()
        }
      }
    }
    const fCol = canvas(S, S * 0.4, (g, w, h) => arches(g, w, h, false), false)
    const fGlow = canvas(S, S * 0.4, (g, w, h) => arches(g, w, h, true), false)
    const facade = new THREE.Mesh(new THREE.PlaneGeometry(FW, FH), new THREE.MeshStandardMaterial({ map: fCol, emissiveMap: fGlow, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 1.15, roughness: 0.85 }))
    facade.position.set(0, FH / 2 - 0.02, 4.7)
    facade.rotation.y = Math.PI
    facade.receiveShadow = true
    // its relief: pilasters between the windows, a cornice and a step along its foot
    const pilasters = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 8.4, 0.32), stone, 8)
    for (let k = 0; k < 8; k++) pilasters.setMatrixAt(k, m4.makeTranslation((k - 3.5) * 3.4, 4.2, 4.54))
    const cornice = new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(FW, 0.55, 0.7).translate(0, 8.6, 4.4), new THREE.BoxGeometry(FW, 0.18, 0.5).translate(0, 0.09, 4.45)]), stone)
    pilasters.castShadow = pilasters.receiveShadow = cornice.receiveShadow = true
    terSet.add(facade, pilasters, cornice)
    await step()

    // ------------------------------------------------------------ him
    const rig = new THREE.Group()
    let you = null, walkSpeed = 1.3
    const B = {}
    try {
      const [t, suit] = await loads
      you = t.make({ look: 'pbr' })
      you.root.traverse(o => {
        if (!o.isSkinnedMesh) return
        o.material.map = alohaLinear()
        o.castShadow = false // the suit casts his shadow
        headOnly(o.material, o.skeleton.bones.map(b => (['Head', 'head_end', 'headfront'].includes(b.name) ? 1 : 0)))
      })
      if (mobile) {
        // a phone takes the suit's 2048 px maps at 1024
        const maps = new Set()
        suit.scene.traverse(o => { for (const v of Object.values(o.material ?? {})) if (v?.isTexture && v.image?.width > 1024) maps.add(v) })
        for (const tex of maps) {
          const c = document.createElement('canvas')
          c.width = c.height = 1024
          c.getContext('2d').drawImage(tex.image, 0, 0, 1024, 1024)
          tex.image = c
          tex.needsUpdate = true
        }
      }
      await new Promise(r => setTimeout(r))
      t0 = performance.now()
      wearSuit(you.root, suit.scene)
      for (const n of ['Hips', 'Spine01', 'Spine', 'neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot']) B[n] = you.bone(n)
      rig.add(you.root)
      for (const n of ['Walk', 'Idle']) {
        const a = you.actions[n]
        a.play()
        a.setEffectiveWeight(n === 'Walk' ? 1 : 0)
      }
      // the walk's own pace: how fast a planted foot slides back under him (so the clip's phase can follow the distance walked)
      {
        const a = you.actions.Walk, D = a.getClip().duration, ys = [], zs = []
        for (let i = 0; i <= 48; i++) {
          a.time = (D * i) / 48
          you.mixer.update(0)
          you.root.updateMatrixWorld(true)
          B.LeftFoot.getWorldPosition(_c)
          ys.push(_c.y)
          zs.push(_c.z)
        }
        const lo = Math.min(...ys)
        let sum = 0, n = 0
        for (let i = 0; i < 48; i++) if (ys[i] < lo + 0.015 && ys[i + 1] < lo + 0.015) { sum += (zs[i] - zs[i + 1]) / (D / 48); n++ }
        if (n && sum / n > 0.4 && sum / n < 3) walkSpeed = sum / n
      }
      scene.add(rig)
    } catch (e) {
      console.warn('bond: the traveller did not load', e)
      you = null
    }
    await step()

    // ------------------------------------------------------------ posing (two-bone reaches, as vault.js)
    const _pq = new THREE.Quaternion(), _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion()
    const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _A = new THREE.Vector3(), _B = new THREE.Vector3(), _C = new THREE.Vector3()
    const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _E = new THREE.Vector3(), _T = new THREE.Vector3()
    const turn = (bone, q) => {
      bone.parent.getWorldQuaternion(_pq)
      _qa.copy(_pq).invert().multiply(q).multiply(_pq)
      bone.quaternion.premultiply(_qa)
      bone.updateMatrixWorld(true)
    }
    const bend = (bone, axis, angle) => turn(bone, _q.setFromAxisAngle(axis, angle))
    const point = (bone, child, target) => {
      bone.getWorldPosition(_a)
      child.getWorldPosition(_b)
      _b.sub(_a).normalize()
      _T.copy(target).sub(_a).normalize()
      turn(bone, _q.setFromUnitVectors(_b, _T))
    }
    const ik = (up, mid, end, target, pole) => {
      up.getWorldPosition(_A)
      mid.getWorldPosition(_B)
      end.getWorldPosition(_C)
      const a = _A.distanceTo(_B), b = _B.distanceTo(_C)
      _d.subVectors(target, _A)
      const d = clamp(_d.length(), Math.abs(a - b) + 1e-3, (a + b) * 0.998)
      _d.normalize()
      const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x))
      _p.subVectors(pole, _A)
      _p.addScaledVector(_d, -_p.dot(_d)).normalize()
      _E.copy(_A).addScaledVector(_d, x).addScaledVector(_p, h)
      point(up, mid, _E)
      _E.copy(_A).addScaledVector(_d, d)
      point(mid, end, _E)
    }
    // a limb's reach, blended in by k from where the clip put it
    const reach = (up, mid, end, target, pole, k) => {
      if (k <= 0.001) return
      end.getWorldPosition(_w)
      _w.lerp(target, k)
      ik(up, mid, end, _w, pole)
    }
    const UPV = new THREE.Vector3(0, 1, 0)
    const _w = new THREE.Vector3(), side = new THREE.Vector3(), front = new THREE.Vector3(), toCam = new THREE.Vector3()
    const tgL = new THREE.Vector3(), tgR = new THREE.Vector3(), poL = new THREE.Vector3(), poR = new THREE.Vector3()
    const fL = new THREE.Vector3(), fR = new THREE.Vector3(), kL = new THREE.Vector3(), kR = new THREE.Vector3()
    const sh = new THREE.Vector3(), hand = new THREE.Vector3(), elbow = new THREE.Vector3(), gdir = new THREE.Vector3(), muzzle = new THREE.Vector3()
    const toWorld = (v, x, y, z) => v.set(x, y, z).applyMatrix4(rig.matrixWorld)
    // the head turned toward a point, by k
    const look = (target, k) => {
      if (k <= 0.001) return
      B.Head.getWorldPosition(_a)
      _b.copy(target).sub(_a).setY(0).normalize()
      _T.copy(front).setY(0).normalize()
      _q.setFromUnitVectors(_T, _b)
      _qb.identity().slerp(_q, k * 0.6)
      turn(B.neck, _qb)
      turn(B.Head, _qb)
    }

    // ------------------------------------------------------------ screen-space helpers: the muzzle's circle on screen
    const MZ = new THREE.Vector3(0, 0, -BL), _m = new THREE.Vector3(), _r = new THREE.Vector3(), hole = new THREE.Vector3()
    const drawSize = new THREE.Vector2()
    const qOff = new THREE.Quaternion(), _eu = new THREE.Euler()
    const placeBarrel = (L, pitch, yaw, roll) => {
      qOff.setFromEuler(_eu.set(pitch, yaw, roll))
      barrel.quaternion.copy(camera.quaternion).multiply(qOff)
      barrel.position.set(0, 0, BL - L).applyQuaternion(barrel.quaternion).add(camera.position)
      barrel.updateMatrixWorld(true)
      _m.copy(MZ).applyMatrix4(barrel.matrixWorld).project(camera)
      _r.set(0, BR, -BL).applyMatrix4(barrel.matrixWorld).project(camera)
      hole.set(_m.x * camera.aspect, _m.y, Math.hypot((_r.x - _m.x) * camera.aspect, _r.y - _m.y))
      barrel.worldToLocal(boreU.uCam.value.copy(camera.position))
    }

    run = (state, t, aspect) => {
      const p = state.p ?? 0, still = !!state.still, portrait = !!state.portrait
      camera.aspect = aspect
      aim(p, portrait, t, still)
      const white = p < CUT
      fieldSet.scale.setScalar(white ? 1 : 1e-4)
      terSet.scale.setScalar(white ? 1e-4 : 1)
      renderer.getDrawingBufferSize(drawSize)
      const px = 2.4 / Math.max(drawSize.y, 1)

      // ---- the barrel: its length to the eye sets the circle's size; it sways, jolts at the shot, then sinks
      const tanA = portrait ? CIRCLE_TALL * Math.tan(THREE.MathUtils.degToRad(20)) * aspect : CIRCLE * Math.tan(THREE.MathUtils.degToRad(20))
      const L = BR / tanA
      const sw = still ? 0 : 1
      const kick = p > FIRE ? Math.exp(-(p - FIRE) * 160) * Math.sin((p - FIRE) * 260) : 0
      const sink = ss(SINK[0], SINK[1], p)
      const wob = still ? 0 : Math.sin((p - SINK[0]) * 70) * Math.exp(-(p - SINK[0]) * 14) * ss(SINK[0], SINK[0] + 0.01, p)
      const pitch = -0.003 * Math.sin(t * 0.8) * sw + 0.03 * kick - 0.13 * sink * sink + 0.025 * wob
      const yaw = 0.004 * Math.sin(t * 0.6 + 1) * sw + 0.04 * wob - 0.02 * sink
      placeBarrel(L, pitch, yaw, 0.05 * wob)
      barrel.scale.setScalar(white ? 1 : 1e-4)
      boreU.uFlash.value = ss(FIRE - 0.001, FIRE + 0.001, p) * (1 - ss(FIRE + 0.002, FIRE + 0.012, p))

      // ---- the screen: the white, the dots, the hole, the red
      veilU.uAspect.value = marksU.uAspect.value = aspect
      veilU.uPx.value = marksU.uPx.value = px
      const a = aspect, cx = hole.x, cy = hole.y
      const dotR = portrait ? 0.05 : 0.07, gap = portrait ? 0.26 : 0.36
      const x0 = -0.8 * a, travel = cx - (x0 - (N_DOTS - 1) * gap) // the trailing dot ends on the muzzle
      const s = travel * clamp((p - DOTS[0]) / (DOTS[1] - DOTS[0]), 0, 1)
      marksU.uX.value = x0 + s
      marksU.uY.value = cy
      marksU.uGap.value = gap
      marksU.uR.value = dotR
      marksU.uR0.value = lerp(2.5 * Math.max(a, 1), dotR, ss(IRIS[0], IRIS[1], p) ** 0.6)
      marksU.uLast.value = p < DOTS[1] ? 1 : 0
      marksU.uOn.value = p < DOTS[1] ? 1 : 0
      // the hole: the trailing dot opening to the muzzle; then the muzzle; then closing to a dot and opening again on the terrace
      let hx = cx, hy = cy, hr = p < OPEN[0] ? 0 : lerp(dotR, hole.z, ss(OPEN[0], OPEN[1], p))
      hr = Math.min(hr, lerp(hole.z, 0.012, ss(CLOSE[0], CLOSE[1], p) ** 0.7))
      if (!white) {
        const k = ss(RISE[0], RISE[1], p)
        hx = 0
        hy = lerp(SUNK, 0, ss(RISE[0], RISE[0] + 0.05, p))
        hr = lerp(0.012, Math.hypot(a, 1) + 0.1, k * k)
      }
      veilU.uHole.value.set(hx, hy, hr)
      veilU.uBlack.value = p < REVEAL[0] ? 1 : white ? Math.max(1 - ss(REVEAL[0], REVEAL[1], p), ss(DARK[0], DARK[1], p)) : p < RISE[1] ? 1 : 0
      veilU.uRed.value = marksU.uRed.value = white ? ss(RED[0], RED[1], p) : 0
      marksU.uBlack.value = veilU.uBlack.value

      // ---- the lights for the set in use
      if (white) {
        hemi.color.setRGB(1, 1, 1)
        hemi.groundColor.setRGB(1, 1, 1)
        hemi.intensity = 0.45 // he reads as a dark figure against the white, his face just catching the light
        key.color.setRGB(1, 1, 1)
        key.intensity = 1.3 + 6 * boreU.uFlash.value
        key.decay = 0
        key.angle = 0.42
        key.position.set(-5, 8.5, 7)
        key.target.position.set(0, 0.9, 0)
        lampL.intensity = lampR.intensity = 0
        moon.intensity = 0
      } else {
        const storm = ss(0.85, 0.9, p) * (still ? 0.5 : 1)
        // lightning far out: short double flickers, a few seconds apart
        const ph = (t * 0.37) % 1, fl = storm * (Math.exp(-((ph - 0.1) ** 2) * 9000) + 0.7 * Math.exp(-((ph - 0.135) ** 2) * 12000))
        skyU.uFlash.value = fl
        seaU.uFlash.value = fl
        hemi.color.setRGB(0.22 + 1.2 * fl, 0.27 + 1.3 * fl, 0.4 + 1.6 * fl)
        hemi.groundColor.setRGB(0.09, 0.07, 0.06)
        hemi.intensity = 0.55
        key.color.setRGB(1, 0.78, 0.55)
        key.intensity = 90
        key.decay = 2
        key.angle = 0.26
        key.position.set(TER.x - 1.0, 3.6, TER.z + 4.0) // light from the casino's doors, behind and above him
        key.target.position.set(TER.x + ME.x, 1.1, TER.z + ME.z)
        lampL.intensity = lampR.intensity = 3.2
        moon.intensity = 1.6
      }
      key.target.updateMatrixWorld()
      skyU.uTime.value = seaU.uTime.value = t
      seaU.uCam.value.copy(camera.position)

      // ---- him
      if (you && (state.cover ?? 0) < 0.999) {
        const A = you.actions
        let wWalk = 0, yawR = Math.PI
        if (white) {
          const xm = walkX(p), dist = X0 - xm
          rig.position.set(xm, 0, 0)
          yawR = lerp(-Math.PI / 2, 0.75, ss(TURN[0], TURN[1], p)) // round to his right, his gun side to the lens
          wWalk = 1 - ss(0.405, 0.432, p)
          A.Walk.time = (dist / walkSpeed) % A.Walk.getClip().duration
        } else {
          rig.position.copy(TER).add(ME)
          yawR = p < 0.79 ? Math.PI : 0
        }
        rig.rotation.set(0, yawR, 0)
        A.Idle.time = still ? 0.25 : 0.25 + 0.2 * Math.sin(t * 0.6) // only its first half second: the rest of the clip turns him half round
        A.Walk.setEffectiveWeight(wWalk)
        A.Idle.setEffectiveWeight(1 - wWalk)
        you.mixer.update(0)
        rig.updateMatrixWorld(true)
        side.set(1, 0, 0).applyQuaternion(rig.quaternion)
        front.set(0, 0, 1).applyQuaternion(rig.quaternion)
        // the turn drops him into a crouch: the hips down, the feet kept where the clip put them, the knees forward
        const crouch = white ? 0.075 * ss(TURN[0] + 0.012, TURN[1] + 0.006, p) : 0
        if (crouch > 0.001) {
          B.LeftFoot.getWorldPosition(fL)
          B.RightFoot.getWorldPosition(fR)
          rig.position.y -= crouch
          rig.updateMatrixWorld(true)
          kL.copy(fL).addScaledVector(front, 0.8).addScaledVector(side, -0.25).y += 0.5
          kR.copy(fR).addScaledVector(front, 0.8).addScaledVector(side, 0.25).y += 0.5
          ik(B.LeftUpLeg, B.LeftLeg, B.LeftFoot, fL, kL)
          ik(B.RightUpLeg, B.RightLeg, B.RightFoot, fR, kR)
        }
        if (white) {
          // he turns to the lens; the gun comes up and fires (the kick throws the hand up)
          const ka = ss(AIM[0], AIM[1], p)
          toCam.copy(camera.position)
          look(toCam, ss(0.415, 0.455, p))
          B.RightArm.getWorldPosition(sh)
          const recoil = p > FIRE ? Math.exp(-(p - FIRE) * 220) : 0
          _w.copy(toCam).sub(sh).normalize()
          tgR.copy(sh).addScaledVector(_w, 0.6)
          tgR.y += 0.11 * recoil
          poR.copy(sh).addScaledVector(side, -0.35).y -= 0.4
          reach(B.RightArm, B.RightForeArm, B.RightHand, tgR, poR, ka)
          // the gun: held low and forward while he walks, then along the arm at the lens
          B.RightHand.getWorldPosition(hand)
          B.RightForeArm.getWorldPosition(elbow)
          _w.copy(hand).sub(elbow).normalize()
          gdir.copy(front).multiplyScalar(0.85).addScaledVector(UPV, -0.5).normalize()
          _a.copy(toCam).sub(hand).normalize()
          gdir.lerp(_a, ka).normalize()
          gun.position.copy(hand).addScaledVector(_w, 0.06)
          gun.up.set(0, 1, 0)
          gun.lookAt(_b.copy(gun.position).add(gdir))
          gun.scale.setScalar(1)
          muzzle.copy(gun.position).addScaledVector(gdir, 0.17).addScaledVector(UPV, 0.03)
          const f = boreU.uFlash.value
          flash.position.copy(muzzle)
          flash.scale.setScalar(1e-4 + 0.75 * f)
          flash.material.rotation = 0.6
        } else {
          gun.scale.setScalar(1e-4)
          flash.scale.setScalar(1e-4)
          // first at the rail, leaning on it, looking out to sea; then (after the cut) turned, his back to it: he sets
          // his left cuff and looks up at the lens
          const lean = p < 0.79 ? 1 : 0, cuff = p < 0.79 ? 0 : ss(0.8, 0.83, p) * (1 - ss(0.875, 0.905, p))
          bend(B.Spine01, side, 0.2 * lean)
          bend(B.Spine, side, 0.08 * lean)
          rig.updateMatrixWorld(true)
          const f = still ? 0 : Math.sin(t * 2.3) * 0.012
          toWorld(tgL, 0.22, RAIL_Y + 0.02, RAIL_Z - ME.z)
          toWorld(tgR, -0.24, RAIL_Y + 0.02, RAIL_Z - ME.z - 0.02)
          toWorld(poL, 0.7, 0.9, -0.4)
          toWorld(poR, -0.7, 0.9, -0.4)
          if (cuff > 0) {
            toWorld(tgL, 0.03, 1.04, 0.22)
            toWorld(tgR, 0.1 + f, 1.08, 0.2)
            toWorld(poL, 0.55, 0.6, 0)
            toWorld(poR, -0.55, 0.6, 0)
          }
          reach(B.LeftArm, B.LeftForeArm, B.LeftHand, tgL, poL, Math.max(lean, cuff))
          reach(B.RightArm, B.RightForeArm, B.RightHand, tgR, poR, Math.max(lean, cuff))
          look(camera.position, p < 0.79 ? 0.4 : ss(0.86, 0.9, p))
        }
        rig.getWorldPosition(here)
        here.y += 1
      }

      // ---- the grade: hard white and black in the barrel; the terrace's lamps and windows bloom
      if (white) {
        grade.bloom = 0.35
        grade.threshold = 0.92
        grade.vignette = 0.2
        grade.grain = 0.12
      } else {
        grade.bloom = 0.75
        grade.threshold = 0.72
        grade.vignette = 0.45
        grade.grain = 0.3
      }
      out.dream = 0
      return out
    }
  })()

  return { scene, camera, update: (state, t, aspect) => (run ? run(state, t, aspect) : frame(state, aspect)), get built() { return !!run } }
}

/* His own body under the suit: only his head is drawn, the suit's collar covering the neck (as vault.js). */
function headOnly(m, keep) {
  m.onBeforeCompile = sh => {
    sh.uniforms.uKeep = { value: keep }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying float vGone; uniform float uKeep[${keep.length}];`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        float bi = skinIndex.x, bw = skinWeight.x;
        if (skinWeight.y > bw) { bw = skinWeight.y; bi = skinIndex.y; }
        if (skinWeight.z > bw) { bw = skinWeight.z; bi = skinIndex.z; }
        if (skinWeight.w > bw) bi = skinIndex.w;
        vGone = 1. - uKeep[int(bi + .5)];`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGone;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vGone > .5) discard;')
  }
  m.customProgramCacheKey = () => 'vault-head' // the same program as the vault's (the same shader)
}
