import React, { memo, useEffect, useRef } from "react"
import fragment from "./terracotta-cinnabar-horizon.frag?raw"

const vertex = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`

// Only the values that vary between the four Terracotta Cinnabar presets.
const palette = [0x1a0a0c, 0x761c18, 0xc6402a, 0xf68a44, 0xffe2b8]
function colors(...indices: number[]) {
  return indices.flatMap(i => [16, 8, 0].map(shift => ((palette[i] >> shift) & 255) / 255))
}
const base = {
  waveFreq: 1.53, pleatHarmonics: 1, ridgeSharpness: 1, turbAmp: 0.67,
  warp: 0.5, silkSheen: 0.84, dispersion: 0, edges: 0, contrast: 1.15,
}
const presets = [
  { colors: colors(0, 1, 2, 3, 4), values: base },
  { colors: colors(0, 1, 2, 3, 4), values: { ...base, waveFreq: 2.0655, pleatHarmonics: 2.45, ridgeSharpness: 2.35, contrast: 1.38 } },
  { colors: colors(1, 2, 3, 4, 0), values: { ...base, pleatHarmonics: 0.72, ridgeSharpness: 0.85, turbAmp: 1.15, warp: 1.75 } },
  { colors: colors(0, 3, 4, 1, 2), values: { ...base, silkSheen: 1.45, dispersion: 0.95, edges: 1 } },
]

type Props = {
  from: number
  to: number
  progress: number
  paused: boolean
  reduced: boolean
  visible: boolean
}

function createProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()
  if (!program) return null
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)
    if (!shader) {
      gl.deleteProgram(program)
      return null
    }
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("Terracotta shader", gl.getProgramInfoLog(program),
      gl.getAttachedShaders(program)?.map(shader => gl.getShaderInfoLog(shader)))
    gl.deleteProgram(program)
    return null
  }
  gl.useProgram(program)
  return program
}

function mountHorizon(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, program: WebGLProgram) {
  const stage = canvas.parentElement!
  const uniform = (name: string) => gl.getUniformLocation(program, "u_" + name)
  const time = uniform("time")
  const resolution = uniform("resolution")
  const mouse = uniform("mousePosition")
  const hover = uniform("mouseHover")
  const stops = uniform("colors[0]")
  const rgb = new Float32Array(15)
  const keys = Object.keys(base) as (keyof typeof base)[]
  const controls = keys.map(key => ({ key, location: uniform(key) }))

  let frame = 0, last = 0, elapsed = 1.6
  let paused = true, reduced = false, visible = false
  let x = 0.5, y = 0.5, strength = 0
  let targetX = x, targetY = y, active = false

  function wake() {
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(draw)
  }

  function draw(now: number) {
    frame = 0
    if (!visible || document.hidden) return
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 1 / 60
    last = now
    if (!paused && !reduced) elapsed += dt
    const follow = 1 - Math.exp(-dt / 0.095)
    x += (targetX - x) * follow
    y += (targetY - y) * follow
    const target = active && !reduced ? 1 : 0
    strength += (target - strength) * (1 - Math.exp(-dt / (target ? 0.16 : 0.25)))
    if (reduced || strength < 0.001) strength = 0
    gl.uniform1f(time, elapsed)
    gl.uniform2f(mouse, x, y)
    gl.uniform1f(hover, strength)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    canvas.style.visibility = "visible"
    const settling = Math.abs(target - strength) > 0.001 ||
      (active && Math.hypot(targetX - x, targetY - y) > 0.001)
    if (!reduced && (!paused || settling)) wake()
    else last = 0
  }

  function move(e: PointerEvent) {
    if (reduced || e.pointerType === "touch") return
    const bounds = stage.getBoundingClientRect()
    targetX = (e.clientX - bounds.left) / bounds.width
    targetY = 1 - (e.clientY - bounds.top) / bounds.height
    if (!strength) { x = targetX; y = targetY }
    active = true
    wake()
  }
  function leave() {
    active = false
    wake()
  }
  function resize() {
    const { width, height } = canvas.getBoundingClientRect()
    if (!width || !height) return
    const scale = Math.min(devicePixelRatio, 1.5, Math.sqrt(320_000 / (width * height)))
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(resolution, canvas.width, canvas.height)
    wake()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  stage.addEventListener("pointermove", move)
  stage.addEventListener("pointerleave", leave)
  stage.addEventListener("pointercancel", leave)
  document.addEventListener("visibilitychange", wake)

  return {
    update(props: Props) {
      paused = props.paused
      reduced = props.reduced
      visible = props.visible
      const a = presets[props.from % presets.length]
      const b = presets[props.to % presets.length]
      const mix = (v: number, w: number) => v + (w - v) * props.progress
      for (let i = 0; i < rgb.length; i++) rgb[i] = mix(a.colors[i], b.colors[i])
      gl.uniform3fv(stops, rgb)
      for (const { key, location } of controls) gl.uniform1f(location, mix(a.values[key], b.values[key]))
      wake()
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      stage.removeEventListener("pointermove", move)
      stage.removeEventListener("pointerleave", leave)
      stage.removeEventListener("pointercancel", leave)
      document.removeEventListener("visibilitychange", wake)
      gl.deleteProgram(program)
    },
  }
}

// Keep one context and a continuous wave phase across slide changes.
export const TerracottaHorizon = memo(function TerracottaHorizon(props: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<ReturnType<typeof mountHorizon> | null>(null)
  const current = useRef(props)
  useEffect(() => {
    const canvas = ref.current!
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false })
    if (!gl) return
    function start() {
      const program = createProgram(gl!)
      if (!program) return
      renderer.current = mountHorizon(canvas, gl!, program)
      renderer.current.update(current.current)
    }
    function stop(event?: Event) {
      event?.preventDefault()
      canvas.style.visibility = "hidden"
      renderer.current?.dispose()
      renderer.current = null
    }
    start()
    canvas.addEventListener("webglcontextlost", stop)
    canvas.addEventListener("webglcontextrestored", start)
    return () => {
      canvas.removeEventListener("webglcontextlost", stop)
      canvas.removeEventListener("webglcontextrestored", start)
      stop()
    }
  }, [])
  useEffect(() => {
    current.current = props
    renderer.current?.update(props)
  }, [props])
  return <canvas className="sm-horizon" ref={ref} aria-hidden="true" />
})
