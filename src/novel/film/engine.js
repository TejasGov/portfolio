/*
 * A small film engine (raw WebGL2, no library), after the You Blinked deck in refs/taste/you-blinked/engineering.md.
 * One scene = one full-screen fragment shader writing HDR colour + ray distance. Then, in order:
 *   accumulate (mix with history: anti-aliasing and denoise) -> depth of field (32 golden-angle taps)
 *   -> bloom (5 levels, soft threshold) -> grade (chromatic aberration, ACES, contrast, saturation, tint, vignette,
 *   midtone grain, triangular dither).
 * Capture hooks: window.__film.seek(t, n) renders time t averaged over n jittered frames, then sets window.__ready.
 * reel(canvas, scenes) holds several scenes on one canvas: post passes and targets are shared, and each scene's shader
 * compiles in the background (KHR_parallel_shader_compile) until ready(i) says it can be drawn.
 */
const VERT = `#version 300 es
in vec2 p; out vec2 vUv; void main(){ vUv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`

const HEAD = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;`

const ACCUM = `${HEAD}
uniform sampler2D tCur, tHist; uniform float uBlend;
void main(){ o = mix(texture(tHist, vUv), texture(tCur, vUv), uBlend); }`

// Depth of field: circle of confusion from distance (alpha), 32 golden-angle taps, HDR clamped so highlights become clean
// discs, and background never bleeds over a sharper foreground.
const DOF = `${HEAD}
uniform sampler2D tSrc; uniform vec2 uRes; uniform float uFocus, uAperture;
float coc(float d){ return clamp(uAperture * abs(d - uFocus) / max(d, 1e-3) * 60., 0., 14.); }
void main(){
  vec4 c0 = texture(tSrc, vUv); float r0 = coc(c0.a);
  vec3 acc = min(c0.rgb, vec3(30.)); float w = 1.;
  for (int i = 1; i < 32; i++) {
    float fi = float(i), r = sqrt(fi / 32.) * 14., a = fi * 2.39996;
    vec2 off = vec2(cos(a), sin(a)) * r / uRes;
    vec4 s = texture(tSrc, vUv + off); float rs = coc(s.a);
    float use = step(r, max(min(rs, r0 + 2.), .5)) ; // a sample counts if its own blur reaches here, never more than ours + 2px
    if (s.a < c0.a) use *= step(r, rs);               // nearer samples spread over us only by their own blur
    acc += min(s.rgb, vec3(30.)) * use; w += use;
  }
  o = vec4(acc / w, c0.a);
}`

const DOWN = `${HEAD}
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThresh;
void main(){
  vec3 c = vec3(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(tSrc, vUv + vec2(x, y) * uTexel).rgb;
  c /= 9.;
  if (uThresh > 0.) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(uThresh * .6, uThresh * 1.4, l); c = min(c, vec3(40.)); }
  o = vec4(c, 1.);
}`
const UP = `${HEAD}
uniform sampler2D tSmall, tBig; uniform vec2 uTexel;
void main(){
  vec3 c = vec3(0.);
  c += texture(tSmall, vUv + vec2(-1, -1) * uTexel).rgb + texture(tSmall, vUv + vec2(1, -1) * uTexel).rgb;
  c += texture(tSmall, vUv + vec2(-1, 1) * uTexel).rgb + texture(tSmall, vUv + vec2(1, 1) * uTexel).rgb;
  o = vec4(c * .25 + texture(tBig, vUv).rgb, 1.);
}`

const GRADE = `${HEAD}
uniform sampler2D tSrc, tBloom; uniform vec2 uRes; uniform float uBloom, uVig, uGrain, uCA, uSeed, uExposure;
uniform vec3 uTint;
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
void main(){
  vec2 d = vUv - .5;
  vec3 c = vec3(texture(tSrc, vUv - d * uCA).r, texture(tSrc, vUv).g, texture(tSrc, vUv + d * uCA).b);
  c += texture(tBloom, vUv).rgb * uBloom;
  c *= uExposure * uTint;
  c = aces(c);
  c = (c - .5) * 1.06 + .5;
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = mix(vec3(l), c, 1.04);
  c *= 1. - uVig * smoothstep(.25, .95, length(d * vec2(uRes.x / uRes.y, 1.)));
  c = pow(max(c, 0.), vec3(1. / 2.2));
  float g = h(vUv * uRes) - .5;
  c += g * uGrain * 4. * l * (1. - l);                      // grain weighted to the midtones
  c += (h(vUv * uRes + 7.1) + h(vUv * uRes + 3.3) - 1.) / 255.; // triangular dither
  o = vec4(c, 1.);
}`

// start() queues compile + link without asking for the result, so a driver with parallel compile does it off the main
// thread; finish() is the first call that waits.
function start(gl, frag) {
  const p = gl.createProgram(), sh = [[VERT, gl.VERTEX_SHADER], [frag, gl.FRAGMENT_SHADER]].map(([src, type]) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return [s, src]
  })
  gl.bindAttribLocation(p, 0, 'p')
  gl.linkProgram(p)
  return { p, sh }
}
function finish(gl, { p, sh }) {
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    for (const [s, src] of sh) if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n'))
    throw new Error(gl.getProgramInfoLog(p))
  }
  const u = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i++) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name) }
  return { p, u }
}
const program = (gl, frag) => finish(gl, start(gl, frag))
function target(gl, w, h) {
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  const fb = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
  return { tex, fb, w, h }
}

// 8-point Halton (2, 3) sub-pixel jitter.
const HALTON = Array.from({ length: 8 }, (_, i) => {
  const hal = (n, b) => { let f = 1, r = 0; while (n > 0) { f /= b; r += f * (n % b); n = Math.floor(n / b) } return r }
  return [hal(i + 1, 2) - 0.5, hal(i + 1, 3) - 0.5]
})

/**
 * A scene = { frag (GLSL body defining `vec4 render(vec2 fragCoord)` with access to uniforms uRes, uTime, uClock,
 * uJitter, uEye, uTarget, uFov), camera(t) -> {eye, target, fov, focus, aperture}, grade: {...} }.
 * uTime is story time (it drives the camera and anything tied to it); uClock is wall time for ambient life (rain, water).
 */
export function reel(canvas, scenes) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true })
  if (!gl) throw new Error('film: WebGL2 is not available')
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('film: float render targets are not available')
  const quad = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, quad)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

  const P = { accum: program(gl, ACCUM), dof: program(gl, DOF), down: program(gl, DOWN), up: program(gl, UP), grade: program(gl, GRADE) }
  const par = gl.getExtension('KHR_parallel_shader_compile')
  const S = scenes.map(scene => ({ scene, job: null, prog: null, G: { bloom: 0.35, vignette: 0.3, grain: 0.035, ca: 0.0018, exposure: 1, tint: [1, 1, 1], ...scene.grade } }))
  const begin = i => {
    const s = S[i]
    if (!s.prog && !s.job) s.job = start(gl, `${HEAD}
uniform vec2 uRes, uJitter; uniform float uTime, uClock; uniform vec3 uEye, uTarget; uniform float uFov;
${s.scene.frag}
void main(){ o = render(gl_FragCoord.xy + uJitter); }`)
  }
  /** True once scene i can draw without blocking; wait = true blocks until it can (as does a driver without parallel compile). */
  const ready = (i, wait) => {
    begin(i)
    const s = S[i]
    if (s.prog) return true
    if (!wait && par && !gl.getProgramParameter(s.job.p, par.COMPLETION_STATUS_KHR)) return false
    s.prog = finish(gl, s.job)
    s.job = null
    return true
  }

  let T = null, scale = scenes[0].scale ?? 1
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2)
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr)
    if (T && T.w === w && T.h === h) return
    if (T) [T.cur, ...T.hist, T.dof, ...T.levels, ...T.ups].forEach(t => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb) })
    canvas.width = w
    canvas.height = h
    // Ray-marching runs at a capped size (about 1.7 megapixels); grade and present at full size.
    const k = Math.min(scale, Math.sqrt(1.7e6 / (w * h)))
    const sw = Math.round(w * k), sh = Math.round(h * k)
    const levels = []
    let lw = sw, lh = sh
    for (let i = 0; i < 5; i++) { lw = Math.max(1, lw >> 1); lh = Math.max(1, lh >> 1); levels.push(target(gl, lw, lh)) }
    T = { w, h, sw, sh, cur: target(gl, sw, sh), hist: [target(gl, sw, sh), target(gl, sw, sh)], dof: target(gl, sw, sh), levels, ups: levels.map(l => target(gl, l.w, l.h)) }
    frameN = 0
  }

  const use = (prog, tgt, w, h) => { gl.useProgram(prog.p); gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? tgt.fb : null); gl.viewport(0, 0, w, h) }
  const tex = (prog, name, t, unit) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(prog.u[name], unit) }
  const draw = () => gl.drawArrays(gl.TRIANGLES, 0, 3)

  let frameN = 0, flip = 0, last = -1
  /** Draw scene i at story time t. o.clock: ambient time (default t); o.exposure: extra exposure (fades and dips);
   *  o.cam: a camera adjustment (cam, aspect) -> cam, for reframing on narrow screens; o.wait: block on compile. */
  function frame(i, t, blend, o = {}) {
    resize()
    if (i !== last) { frameN = 0; last = i }   // never blend history across a cut
    const { scene, G } = S[i]
    if (!ready(i, o.wait)) return
    const cam = o.cam ? o.cam(scene.camera(t), T.w / T.h) : scene.camera(t)
    // 1. scene
    const s = S[i].prog
    use(s, T.cur, T.sw, T.sh)
    gl.uniform2f(s.u.uRes, T.sw, T.sh)
    const j = HALTON[frameN % 8]
    gl.uniform2f(s.u.uJitter, j[0], j[1])
    gl.uniform1f(s.u.uTime, t)
    gl.uniform1f(s.u.uClock, o.clock ?? t)
    gl.uniform3fv(s.u.uEye, cam.eye)
    gl.uniform3fv(s.u.uTarget, cam.target)
    gl.uniform1f(s.u.uFov, cam.fov)
    draw()
    // 2. accumulate
    const a = P.accum, hin = T.hist[flip], hout = T.hist[1 - flip]
    use(a, hout, T.sw, T.sh)
    tex(a, 'tCur', T.cur, 0)
    tex(a, 'tHist', hin, 1)
    gl.uniform1f(a.u.uBlend, frameN === 0 ? 1 : blend)
    draw()
    flip = 1 - flip
    frameN++
    // 3. depth of field
    const d = P.dof
    use(d, T.dof, T.sw, T.sh)
    tex(d, 'tSrc', hout, 0)
    gl.uniform2f(d.u.uRes, T.sw, T.sh)
    gl.uniform1f(d.u.uFocus, cam.focus ?? 50)
    gl.uniform1f(d.u.uAperture, cam.aperture ?? 0)
    draw()
    // 4. bloom
    let src = T.dof
    T.levels.forEach((l, i) => {
      use(P.down, l, l.w, l.h)
      tex(P.down, 'tSrc', src, 0)
      gl.uniform2f(P.down.u.uTexel, 1 / src.w, 1 / src.h)
      gl.uniform1f(P.down.u.uThresh, i === 0 ? 1 : 0)
      draw()
      src = l
    })
    let small = T.levels[4]
    for (let i = 3; i >= 0; i--) {
      use(P.up, T.ups[i], T.levels[i].w, T.levels[i].h)
      tex(P.up, 'tSmall', small, 0)
      tex(P.up, 'tBig', T.levels[i], 1)
      gl.uniform2f(P.up.u.uTexel, 0.5 / small.w, 0.5 / small.h)
      draw()
      small = T.ups[i]
    }
    // 5. grade, to the screen
    const g = P.grade
    use(g, null, T.w, T.h)
    tex(g, 'tSrc', T.dof, 0)
    tex(g, 'tBloom', small, 1)
    gl.uniform2f(g.u.uRes, T.w, T.h)
    gl.uniform1f(g.u.uBloom, G.bloom)
    gl.uniform1f(g.u.uVig, G.vignette)
    gl.uniform1f(g.u.uGrain, G.grain)
    gl.uniform1f(g.u.uCA, G.ca)
    gl.uniform1f(g.u.uExposure, G.exposure * (o.exposure ?? 1))
    gl.uniform3fv(g.u.uTint, G.tint)
    gl.uniform1f(g.u.uSeed, (frameN % 64) * 1.37)
    draw()
  }

  return {
    gl, frame, ready,
    /** Start every scene compiling now; cheap to call, nothing waits. */
    warm() { S.forEach((_, i) => begin(i)) },
    /** Ray-march at k of full size (the quality ladder). */
    setScale(k) { if (k !== scale) { scale = k; T = T && { ...T, w: -1 } } },
    get scale() { return scale },
  }
}

/** One scene on its own canvas (the lab): frame(t, blend), seek(t, n), play(clock). */
export function film(canvas, scene) {
  const r = reel(canvas, [scene])
  const frame = (t, blend) => r.frame(0, t, blend, { wait: true })
  const api = {
    gl: r.gl,
    frame,
    /** Render time t averaged over n jittered frames (a clean still), then mark ready. */
    seek(t, n = 24) {
      for (let i = 0; i < n; i++) frame(t, i === 0 ? 1 : 1 / (i + 1))
      r.gl.finish()
      window.__ready = true
    },
    /** Live: one frame per animation frame, accumulating 30% new (needs a slow camera). */
    play(clock) {
      const loop = () => { frame(clock(), 0.3); requestAnimationFrame(loop) }
      requestAnimationFrame(loop)
    },
  }
  window.__film = api
  return api
}
