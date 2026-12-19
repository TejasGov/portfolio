// Adapted from the supplied Temporal Loom component for the Work sandbox.
// The intake, GPU simulation, lattice, lights and cinematic grade are retained.
// The branch study routes to four links. The chronology follows the loose
// threads out of the machine until they bind into one continuous path.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { makeStorm } from './storm';
import { compilePrograms, compilePasses } from '../src/novel/lib/webgl';

// ----------------------------------------------------------------------------
// config
// ----------------------------------------------------------------------------

/**
 * World layout of the loom. Everything runs along the +X axis:
 *
 *   X_START ── chaotic intake plume ── X_MOUTH ═ cone ═ X_NECK ═ barrels ═ X_B2 ── rods ── X_FLANGE ── braided cable ── X_END
 *
 * The same numbers are injected into every shader through GLSL_DEFINES so the
 * CPU-built lattice and the GPU-evaluated threads always agree.
 */

const X_START = -15.5;
const X_MOUTH = -2.6;
const X_NECK = -0.55;
const X_B1 = 0.75;
const X_B2 = 2.05;
const X_FLANGE = 3.15;
const X_END = 19.0;
// The last camera sees these 15 world units exactly, regardless of aspect.
const TRACK_LEFT = 6.5;
const TRACK_WIDTH = 15;
const BRAID_THREADS = 128;

/** Breakpoints of the thread parameter s∈[0,1]: more samples where threads curl. */
const S_MOUTH = 0.56;
const S_FLANGE = 0.78;

/** Lattice radii. */
const R_MOUTH = 1.62;
const R_NECK = 0.66;
const BARREL_PINCH = 0.1;

/** Thread envelope radii. */
const T_R_MOUTH = 1.16;
const T_R_CORE = 0.29;
const T_R_SPREAD = 7.6;

/** The white-hot point where every timeline is pulled together. */
const CORE_X = X_NECK - 0.3;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Radius of the lattice skin at x (matches latticeR() in GLSL). */
function latticeRadius(x: number): number {
  if (x <= X_NECK) {
    const t = clamp01((x - X_MOUTH) / (X_NECK - X_MOUTH));
    return R_NECK + (R_MOUTH - R_NECK) * Math.pow(1 - t, 1.7);
  }
  if (x <= X_B2) {
    const [a, b] = x <= X_B1 ? [X_NECK, X_B1] : [X_B1, X_B2];
    const t = (x - a) / (b - a);
    return R_NECK - BARREL_PINCH * Math.sin(Math.PI * t);
  }
  return R_NECK;
}

type QualityName = 'low' | 'medium' | 'high';

interface QualityProfile {
  threads: number;
  heroes: number;
  samples: number;
  sparks: number;
  dust: number;
  embers: number;
  stars: number;
  maxDpr: number;
  msaa: number;
}

const QUALITY: Record<QualityName, QualityProfile> = {
  low: { threads: 1050, heroes: 188, samples: 142, sparks: 900, dust: 1800, embers: 380, stars: 1200, maxDpr: 1.25, msaa: 2 },
  medium: { threads: 2600, heroes: 330, samples: 192, sparks: 1600, dust: 3200, embers: 650, stars: 1800, maxDpr: 1.6, msaa: 4 },
  high: { threads: 3800, heroes: 440, samples: 256, sparks: 2400, dust: 4800, embers: 900, stars: 2400, maxDpr: 2, msaa: 4 },
};

const g = (n: number) => `(${Number.isInteger(n) ? n.toFixed(1) : String(n)})`;

const GLSL_DEFINES = /* glsl */ `
#define X_START ${g(X_START)}
#define X_MOUTH ${g(X_MOUTH)}
#define X_NECK ${g(X_NECK)}
#define X_B1 ${g(X_B1)}
#define X_B2 ${g(X_B2)}
#define X_FLANGE ${g(X_FLANGE)}
#define X_END ${g(X_END)}
#define S_MOUTH ${g(S_MOUTH)}
#define S_FLANGE ${g(S_FLANGE)}
#define R_MOUTH ${g(R_MOUTH)}
#define R_NECK ${g(R_NECK)}
#define T_R_MOUTH ${g(T_R_MOUTH)}
#define T_R_CORE ${g(T_R_CORE)}
#define T_R_SPREAD ${g(T_R_SPREAD)}
#define CORE_X ${g(CORE_X)}
#ifndef PI
#define PI 3.141592653589793
#endif
#ifndef TAU
#define TAU 6.283185307179586
#endif
#ifndef sq
#define sq(x) ((x) * (x))
#endif
`;

// ----------------------------------------------------------------------------
// util
// ----------------------------------------------------------------------------

const TAU = Math.PI * 2;

/** Small, fast, seedable PRNG so the loom looks identical on every load. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal sample (Box–Muller). */
function gaussian(rand: () => number): number {
  let u = 0;
  while (u === 0) u = rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

const easeInOutCubic = (t: number) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const easeInOutSine = (t: number) => -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2;

/** Frame-rate independent exponential smoothing factor. */
const damp = (lambda: number, dt: number) => 1 - Math.exp(-lambda * dt);

// ----------------------------------------------------------------------------
// shared
// ----------------------------------------------------------------------------

/**
 * Uniform objects shared by reference between every material, so one write per
 * frame updates the whole scene.
 */
interface SharedUniforms {
  uTime: THREE.IUniform<number>;
  uFlow: THREE.IUniform<number>;
  uPixelRatio: THREE.IUniform<number>;
  uResolution: THREE.IUniform<THREE.Vector2>;
  uFocus: THREE.IUniform<number>;
  uAperture: THREE.IUniform<number>;
  /** X position of the intro "fuse" — threads are visible left of it. */
  uReveal: THREE.IUniform<number>;
  /** Seconds since the last surge (large when idle). */
  uSurge: THREE.IUniform<number>;
  /** 0 → dark loom, 1 → fully lit (can overshoot during flares). */
  uIgnite: THREE.IUniform<number>;
  uHueShift: THREE.IUniform<number>;
}

function createShared(): SharedUniforms {
  return {
    uTime: { value: 0 },
    uFlow: { value: 1 },
    uPixelRatio: { value: 1 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uFocus: { value: 16 },
    uAperture: { value: 0.0035 },
    uReveal: { value: 100 },
    uSurge: { value: 100 },
    uIgnite: { value: 1 },
    uHueShift: { value: 0 },
  };
}

// ----------------------------------------------------------------------------
// palette
// ----------------------------------------------------------------------------

/**
 * Iridescent thread spectrum. Hue values in the thread params index into this
 * strip (it wraps), so neighbouring hues blend like oil on water.
 */
const STOPS: Array<[number, string]> = [
  [0.0, '#4b2bff'],
  [0.08, '#6f35ff'],
  [0.16, '#a43dff'],
  [0.24, '#e03cff'],
  [0.31, '#ff3fae'],
  [0.38, '#ff3f62'],
  [0.45, '#ff5a2a'],
  [0.52, '#ff8a2c'],
  [0.59, '#ffbe45'],
  [0.65, '#ffe27a'],
  [0.69, '#c9ff6e'],
  [0.75, '#3dffc0'],
  [0.82, '#2fe0ff'],
  [0.89, '#3aa2ff'],
  [0.95, '#4363ff'],
  [1.0, '#4b2bff'],
];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function createPaletteTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * 4);
  const stops = STOPS.map(([t, hex]) => [t, ...hexToRgb(hex)] as const);
  for (let i = 0; i < size; i++) {
    const t = (i + 0.5) / size;
    let k = 0;
    while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
    const a = stops[k];
    const b = stops[k + 1];
    const f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
    const s = f * f * (3 - 2 * f);
    data[i * 4 + 0] = Math.round(a[1] + (b[1] - a[1]) * s);
    data[i * 4 + 1] = Math.round(a[2] + (b[2] - a[2]) * s);
    data[i * 4 + 2] = Math.round(a[3] + (b[3] - a[3]) * s);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

// ----------------------------------------------------------------------------
// glsl/noise
// ----------------------------------------------------------------------------

/**
 * 3D simplex noise (Ian McEwan / Stefan Gustavson, MIT) plus small hash helpers.
 */
const NOISE_GLSL = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
            i.z + vec4(0.0, i1.z, i2.z, 1.0))
          + i.y + vec4(0.0, i1.y, i2.y, 1.0))
          + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

vec3 snoise3(vec3 p) {
  return vec3(
    snoise(p),
    snoise(p + vec3(31.416, -47.853, 12.793)),
    snoise(p + vec3(-23.721, 19.137, 61.423))
  );
}

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
`;

// ----------------------------------------------------------------------------
// glsl/path
// ----------------------------------------------------------------------------

/**
 * Shared description of the thread "envelope" — the shape every timeline is
 * pulled into. Requires GLSL_DEFINES.
 */
const PATH_GLSL = /* glsl */ `
uniform bool uUnbound;
uniform float uWeave;
uniform vec3 uStops[11];
uniform vec2 uViewport;

// The pressure front travels along each thread, starting at the spindle.
float woven(float v) {
  return smoothstep(.045 + .38*v, .54 + .45*v, uWeave);
}
float screenX(float v) {
  return (X_FLANGE + 20.5*v - ${g(TRACK_LEFT)}) / ${g(TRACK_WIDTH)};
}
float stopIndex(float nx) {
  return clamp((nx - uStops[0].x) / max(.001, uStops[1].x-uStops[0].x), 0., 10.);
}
vec3 cityLight(float place) {
  if (place < .5) return vec3(1.,.43,.12);
  if (place < 1.5) return vec3(.38,.8,1.);
  if (place < 2.5) return vec3(.96,.3,.88);
  return vec3(.78,1.,.33);
}
vec3 tintAt(float nx) {
  float n = stopIndex(nx);
  int i = min(9, int(n));
  return mix(cityLight(uStops[i].z),cityLight(uStops[i+1].z),smoothstep(.06,.94,n-float(i)));
}
// A cubic through the DOM stop centres. The moving fibres orbit this spine.
float spine(float nx) {
  float n = stopIndex(nx);
  int i = min(9,int(n));
  float f = n - float(i);
  float a = uStops[max(0,i-1)].y, b = uStops[i].y;
  float c = uStops[i+1].y, d = uStops[min(i+2,10)].y;
  return b+.5*f*(c-a + f*(2.*a-5.*b+4.*c-d + f*(3.*(b-c)+d-a)));
}
float sToX(float s) {
  // The free strands travel much further than the four short pin paths.
  // Spend more samples on their bends, keeping the quiet barrel sparse.
  if (uUnbound) {
    if (s < .39) return mix(X_START, X_MOUTH, s/.39);
    if (s < .5) return mix(X_MOUTH, X_FLANGE, (s-.39)/.11);
    return mix(X_FLANGE, X_END, (s-.5)*2.);
  }
  if (s < S_MOUTH) return mix(X_START, X_MOUTH, s / S_MOUTH);
  if (s < S_FLANGE) return mix(X_MOUTH, X_FLANGE, (s - S_MOUTH) / (S_FLANGE - S_MOUTH));
  return mix(X_FLANGE, X_END, (s - S_FLANGE) / (1.0 - S_FLANGE));
}

// 0 at the mouth, 1 at the far-left origin of the plume
float intakeU(float x) {
  return clamp((X_MOUTH - x) / (X_MOUTH - X_START), 0.0, 1.0);
}

// radius of the bundle of timelines at x (a trumpet bell, then a tight cable)
float envelope(float x) {
  if (x < X_MOUTH) return mix(T_R_MOUTH, T_R_SPREAD, pow(intakeU(x), 1.35));
  float r = mix(T_R_MOUTH, T_R_CORE, smoothstep(X_MOUTH, X_NECK, x));
  float o = max(x - X_FLANGE, 0.0);
  return r + o * 0.010 + o * o * 0.0009;
}

// how "white-hot" a timeline is at x (peaks inside the loom)
float heatAt(float x) {
  return smoothstep(X_MOUTH - 3.2, X_MOUTH + 0.4, x) * (1.0 - smoothstep(X_FLANGE - 0.4, X_FLANGE + 3.5, x));
}

float latticeR(float x) {
  if (x <= X_NECK) {
    float t = clamp((x - X_MOUTH) / (X_NECK - X_MOUTH), 0.0, 1.0);
    return R_NECK + (R_MOUTH - R_NECK) * pow(1.0 - t, 1.7);
  }
  return R_NECK;
}
`;

// ----------------------------------------------------------------------------
// atmosphere/Nebula
// ----------------------------------------------------------------------------

const NEBULA_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const NEBULA_FRAG = /* glsl */ `
varying vec3 vDir;
uniform bool uChronology;
${NOISE_GLSL}

float fbm(vec3 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 6; i++) {
    s += a * snoise(p);
    p = p * 2.03 + vec3(1.7, -2.3, 0.9);
    a *= 0.5;
  }
  return s;
}

vec3 starField(vec3 d) {
  vec3 col = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 170.0 : 380.0;
    vec3 p = d * scale;
    vec3 cell = floor(p);
    vec3 f = fract(p) - 0.5;
    float h = hash13(cell + float(layer) * 17.0);
    if (h > 0.984) {
      vec3 jitter = vec3(hash13(cell + 1.3), hash13(cell + 2.7), hash13(cell + 5.1)) - 0.5;
      float dist = length(f - jitter * 0.6);
      float b = pow(hash13(cell + 9.1), 5.0) * 1.6 + 0.06;
      vec3 tint = mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.84, 0.66), hash13(cell + 3.3));
      col += exp(-dist * dist * 70.0) * b * tint;
    }
  }
  return col;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 q = d * 1.9;
  vec3 w = vec3(fbm(q + vec3(1.7, 9.2, 3.1)), fbm(q + vec3(8.3, 2.8, 5.5)), fbm(q + vec3(4.1, 6.3, 1.2)));
  float n = fbm(q + w * 1.5);
  float n2 = fbm(q * 2.1 + w * 2.2 + vec3(7.0));
  float clouds = smoothstep(-0.1, 0.85, n);
  float wisps = smoothstep(0.1, 0.85, n2);

  // regions are defined relative to the default view (camera looks down -Z at the loom)
  float c = max(dot(d, normalize(vec3(-0.06, -0.04, -1.0))), 0.0);
  float warm = pow(c, 70.0);
  float warmWide = pow(c, 14.0);
  float side = d.x / max(-d.z, 0.25);
  float left = smoothstep(0.05, -0.75, side);
  float right = smoothstep(-0.05, 0.75, side);

  vec3 col = vec3(0.0018, 0.0024, 0.0065);
  col += vec3(0.010, 0.010, 0.030) * clouds;
  col += vec3(0.055, 0.016, 0.08) * wisps * clouds * (0.25 + left);
  col += vec3(0.06, 0.008, 0.02) * wisps * left * smoothstep(0.25, -0.35, d.y);
  col += vec3(0.006, 0.022, 0.055) * clouds * (0.2 + right);
  col += vec3(0.30, 0.12, 0.035) * clouds * warmWide * 0.55;
  col += vec3(0.55, 0.26, 0.09) * warm * (0.35 + clouds);

  float lanes = smoothstep(0.2, 0.7, fbm(q * 3.1 + w * 2.6 + vec3(3.3)));
  col *= 1.0 - lanes * 0.6;
  if (uChronology) {
    // A low bank of dust at the level of the cable. Bake its many octaves
    // into the sky and the metal reflections once, rather than per frame.
    float horizon = exp(-pow(abs((d.y+.035)*8.),1.6));
    float mist = fbm(q*4. + w*2.2);
    float veil = smoothstep(-.35,.72,mist*.72+n2*.48);
    float cloud = (.08 + veil*.92)*(.54+.46*clouds)*(1.-.6*lanes);
    vec3 bronze = vec3(.42,.22,.072);
    vec3 petrol = vec3(.042,.122,.117);
    vec3 scatter = mix(petrol,bronze,smoothstep(-.26,.28,n+sin(d.x*16.)*.25));
    col *= .43;
    col += vec3(.006,.011,.010) + petrol*cloud*.27;
    col += scatter * cloud * (.12+1.25*horizon);
  }
  col += starField(d) * (1.0 - clouds * 0.5) * 0.7;
  gl_FragColor = vec4(col, 1.0);
}
`;

/**
 * Renders the deep-space backdrop once into a cubemap. It becomes both the
 * scene background and (prefiltered) the reflection environment of the metal.
 */
async function bakeNebula(renderer: THREE.WebGLRenderer, size = 1024, chronology = false): Promise<{
  background: THREE.CubeTexture;
  environment: THREE.Texture;
  dispose: () => void;
}> {
  const scene = new THREE.Scene();
  const material = new THREE.ShaderMaterial({
    vertexShader: NEBULA_VERT,
    fragmentShader: NEBULA_FRAG,
    uniforms: { uChronology: {value:chronology} },
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(10, 96, 48), material);
  scene.add(sphere);

  const cubeTarget = new THREE.WebGLCubeRenderTarget(size, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const cubeCamera = new THREE.CubeCamera(0.1, 100, cubeTarget);
  const pmrem = new THREE.PMREMGenerator(renderer);
  renderer.setRenderTarget(cubeTarget);
  const sky = compilePrograms(renderer, scene, cubeCamera.children[0]);
  renderer.setRenderTarget(null);
  pmrem.compileCubemapShader();
  await sky;
  cubeCamera.update(renderer, scene);
  const envTarget = pmrem.fromCubemap(cubeTarget.texture);
  pmrem.dispose();

  sphere.geometry.dispose();
  material.dispose();

  return {
    background: cubeTarget.texture,
    environment: envTarget.texture,
    dispose: () => {
      cubeTarget.dispose();
      envTarget.dispose();
    },
  };
}

// ----------------------------------------------------------------------------
// atmosphere/Particles
// ----------------------------------------------------------------------------

const DOF_GLSL = /* glsl */ `
float cocPx(float viewZ) {
  return min(uAperture * abs(viewZ - uFocus) / viewZ * uResolution.y, 28.0 * uPixelRatio);
}
`;

const BOKEH_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vBokeh;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = length(c);
  if (r > 1.0) discard;
  float soft = exp(-r * r * 4.0);
  float disc = smoothstep(1.0, 0.8, r) * (0.7 + 0.3 * smoothstep(0.45, 0.95, r));
  float a = mix(soft, disc * 0.55, vBokeh);
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

function makePoints(
  count: number,
  attrs: Record<string, { array: Float32Array; size: number }>,
  material: THREE.ShaderMaterial,
): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  for (const [name, { array, size }] of Object.entries(attrs)) {
    geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

// ----------------------------------------------------------------- stars

const STAR_VERT = /* glsl */ `
attribute vec4 aStar; // dir.xyz (unnormalised), seed
uniform float uTime;
uniform float uPixelRatio;
uniform float uIntensity;
varying vec3 vColor;
varying float vBokeh;
void main() {
  vec3 p = normalize(aStar.xyz) * 150.0;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float s = aStar.w;
  float size = mix(1.0, 2.6, pow(fract(s * 13.7), 6.0));
  float tw = 0.6 + 0.4 * sin(uTime * (0.6 + fract(s * 7.1) * 2.4) + s * 40.0);
  gl_PointSize = size * uPixelRatio * 2.2;
  vec3 tint = mix(vec3(0.72, 0.8, 1.0), vec3(1.0, 0.82, 0.64), fract(s * 3.3));
  vColor = tint * tw * uIntensity * (0.25 + pow(fract(s * 29.1), 3.0) * 1.6);
  vBokeh = 0.0;
}
`;

class Stars {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly uniforms = { uIntensity: { value: 1 } };

  constructor(count: number, shared: SharedUniforms) {
    const rand = mulberry32(3);
    const star = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const phi = rand() * TAU;
      const s = Math.sqrt(1 - u * u);
      star.set([Math.cos(phi) * s, u, Math.sin(phi) * s, rand()], i * 4);
    }
    const material = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uTime: shared.uTime, uPixelRatio: shared.uPixelRatio },
      vertexShader: STAR_VERT,
      fragmentShader: BOKEH_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = makePoints(count, { aStar: { array: star, size: 4 } }, material);
    this.points.renderOrder = 0;
  }
}

// ----------------------------------------------------------------- dust

const DUST_VERT = /* glsl */ `
${GLSL_DEFINES}
attribute vec4 aSeed;
uniform float uTime;
uniform float uFlow;
uniform float uPixelRatio;
uniform vec2 uResolution;
uniform float uFocus;
uniform float uAperture;
uniform float uIgnite;
uniform float uIntensity;
uniform vec3 uBoxMin;
uniform vec3 uBoxSize;
varying vec3 vColor;
varying float vBokeh;
${NOISE_GLSL}
${DOF_GLSL}
void main() {
  vec3 p = uBoxMin + aSeed.xyz * uBoxSize;
  float drift = uTime * uFlow * (0.08 + aSeed.w * 0.12);
  p.x = uBoxMin.x + mod(p.x - uBoxMin.x + drift, uBoxSize.x);
  p += snoise3(p * 0.13 + vec3(0.0, uTime * 0.02, uTime * 0.015)) * 0.7;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float viewZ = max(-mv.z, 0.1);
  float coc = cocPx(viewZ);
  float size = mix(0.8, 2.0, aSeed.w) * uPixelRatio * clamp(uFocus / viewZ, 0.6, 2.5);
  float total = size + coc;
  gl_PointSize = max(total, 1.0) * 2.0;

  float dCore = length(p - vec3(CORE_X, 0.0, 0.0));
  float lit = 0.035 + 3.2 * uIgnite / (1.0 + dCore * dCore * 0.32);
  float edge = smoothstep(0.0, 1.5, p.x - uBoxMin.x) * smoothstep(0.0, 1.5, uBoxMin.x + uBoxSize.x - p.x);
  vec3 warm = vec3(1.0, 0.66, 0.38);
  vec3 cool = vec3(0.55, 0.6, 1.0);
  vec3 col = mix(cool, warm, clamp(2.2 / (1.0 + dCore * 0.35), 0.0, 1.0));
  float energy = (size * size) / max(total * total, 1e-3);
  vColor = col * lit * uIntensity * edge * max(energy, 0.03) * (0.5 + 0.5 * sin(uTime * (0.5 + aSeed.w) + aSeed.x * 50.0) * 0.6 + 0.3);
  vBokeh = smoothstep(4.0, 16.0, coc);
}
`;

class Dust {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly uniforms = { uIntensity: { value: 1 } };

  constructor(count: number, shared: SharedUniforms) {
    const rand = mulberry32(11);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) seed.set([rand(), rand(), rand(), rand()], i * 4);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        uTime: shared.uTime,
        uFlow: shared.uFlow,
        uPixelRatio: shared.uPixelRatio,
        uResolution: shared.uResolution,
        uFocus: shared.uFocus,
        uAperture: shared.uAperture,
        uIgnite: shared.uIgnite,
        uBoxMin: { value: new THREE.Vector3(-15, -7.5, -11) },
        uBoxSize: { value: new THREE.Vector3(32, 15, 20.5) },
      },
      vertexShader: DUST_VERT,
      fragmentShader: BOKEH_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = makePoints(count, { aSeed: { array: seed, size: 4 } }, material);
    this.points.renderOrder = 4;
  }
}

// ----------------------------------------------------------------- embers

const EMBER_VERT = /* glsl */ `
${GLSL_DEFINES}
attribute vec4 aSeed;
uniform float uTime;
uniform float uPixelRatio;
uniform vec2 uResolution;
uniform float uFocus;
uniform float uAperture;
uniform float uIgnite;
uniform float uIntensity;
uniform float uBurst;
varying vec3 vColor;
varying float vBokeh;
${NOISE_GLSL}
${PATH_GLSL}
${DOF_GLSL}
void main() {
  float life = mix(2.6, 6.5, aSeed.x);
  float t = uTime / life + aSeed.y;
  float age = fract(t);
  float cycle = floor(t);
  float h1 = hash11(aSeed.z * 91.7 + cycle * 1.37);
  float h2 = hash11(aSeed.w * 53.1 + cycle * 2.11);
  float h3 = hash11(aSeed.x * 17.9 + cycle * 0.73);

  float sx = mix(X_MOUTH - 0.9, X_NECK + 1.4, h1 * h1);
  float ang = h2 * TAU;
  float rad = latticeR(sx) * mix(0.55, 1.05, h3);
  vec3 p0 = vec3(sx, sin(ang) * rad, cos(ang) * rad);
  vec3 radialDir = normalize(vec3(0.0, p0.y, p0.z) + 1e-4);
  vec3 vel = radialDir * mix(0.2, 1.05, h3) * (1.0 + uBurst * 2.0) + vec3(mix(-0.45, 0.15, h1), 0.3, 0.0);
  vec3 p = p0 + vel * age * life * 0.5;
  p += snoise3(p * 0.6 + vec3(0.0, uTime * 0.25, 0.0)) * 0.45 * age;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float viewZ = max(-mv.z, 0.1);
  float coc = cocPx(viewZ);
  float size = mix(0.9, 2.6, h3) * (1.0 - age * 0.6) * uPixelRatio * clamp(uFocus / viewZ, 0.6, 2.0);
  float total = size + coc;
  gl_PointSize = max(total, 1.0) * 2.0;

  float flicker = 0.65 + 0.35 * sin(uTime * (8.0 + h1 * 18.0) + h2 * 50.0);
  vec3 col = mix(vec3(1.0, 0.88, 0.6), vec3(1.0, 0.32, 0.06), smoothstep(0.0, 0.7, age));
  float fade = smoothstep(0.0, 0.06, age) * pow(1.0 - age, 1.6);
  float energy = (size * size) / max(total * total, 1e-3);
  vColor = col * fade * flicker * uIntensity * uIgnite * energy * 2.4;
  vBokeh = smoothstep(4.0, 16.0, coc);
}
`;

class Embers {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly uniforms = { uIntensity: { value: 1 }, uBurst: { value: 0 } };

  constructor(count: number, shared: SharedUniforms) {
    const rand = mulberry32(17);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) seed.set([rand(), rand(), rand(), rand()], i * 4);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        uTime: shared.uTime,
        uPixelRatio: shared.uPixelRatio,
        uResolution: shared.uResolution,
        uFocus: shared.uFocus,
        uAperture: shared.uAperture,
        uIgnite: shared.uIgnite,
      },
      vertexShader: EMBER_VERT,
      fragmentShader: BOKEH_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = makePoints(count, { aSeed: { array: seed, size: 4 } }, material);
    this.points.renderOrder = 4;
  }
}

// ----------------------------------------------------------------------------
// threads/ThreadField
// ----------------------------------------------------------------------------

interface ThreadFieldOptions {
  count: number;
  heroes: number;
  samples: number;
  seed?: number;
}

/** [weight, hueMin, hueMax] — biased toward violets, embers and teals. */
const HUE_BANDS: Array<[number, number, number]> = [
  [0.23, 0.0, 0.15], // violet / purple
  [0.11, 0.18, 0.34], // magenta / pink
  [0.23, 0.39, 0.56], // ember red → orange
  [0.12, 0.57, 0.64], // gold
  [0.04, 0.67, 0.71], // lime
  [0.2, 0.74, 0.86], // teal / cyan
  [0.08, 0.87, 0.97], // blue
];
const HUE_TOTAL = HUE_BANDS.reduce((s, b) => s + b[0], 0);

function pickHue(rand: () => number): number {
  let r = rand() * HUE_TOTAL;
  for (const [w, a, b] of HUE_BANDS) {
    if (r < w) return a + rand() * (b - a);
    r -= w;
  }
  return rand();
}

/**
 * Per-thread parameters, 4 RGBA texels per thread:
 *  0: theta, rho, seedA, seedB          — lane on the loom axis + noise seeds
 *  1: hue, intensity, widthPx, sStart   — look
 *  2: loopX, loopHalfW, loopR, loopPlane — optional curl
 *  3: fray, pulseSpeed, pulsePhase, cableVis
 */
function buildParams(count: number, heroes: number, seed: number): Float32Array {
  const rand = mulberry32(seed);
  const data = new Float32Array(count * 16);

  const clusterCount = Math.max(24, Math.round(count / 15));
  const clusters = Array.from({ length: clusterCount }, () => ({
    theta: rand() * TAU,
    rho: Math.sqrt(rand()) * 0.97,
    hue: pickHue(rand),
    spread: 0.025 + rand() * 0.075,
  }));

  for (let i = 0; i < count; i++) {
    const hero = i < heroes;
    const c = clusters[Math.floor(rand() * clusterCount)];
    let lx = Math.cos(c.theta) * c.rho + gaussian(rand) * c.spread;
    let ly = Math.sin(c.theta) * c.rho + gaussian(rand) * c.spread;
    const lr = Math.hypot(lx, ly);
    if (lr > 1) {
      lx /= lr;
      ly /= lr;
    }
    const theta = Math.atan2(ly, lx);
    const rho = Math.min(1, Math.hypot(lx, ly));

    const hue = (c.hue + gaussian(rand) * 0.022 + 1) % 1;
    const intensity = hero ? 0.1 + Math.pow(rand(), 2) * 0.32 : 0.016 + Math.pow(rand(), 3) * 0.09;
    const width = hero ? 1.4 + rand() * 2.0 : 0.6 + rand() * 0.5;
    const sStart = hero ? (rand() < 0.86 ? 0 : rand() * 0.28) : rand() < 0.6 ? 0 : rand() * 0.42;

    const isLoop = sStart < 0.12 && rand() < (hero ? 0.07 : 0.025);
    const loopX = -10.5 + rand() * 6.0;
    const loopHW = 0.85 + rand() * 0.7;
    const loopR = isLoop ? 0.22 + rand() * 0.36 : 0;
    const loopPlane = (rand() < 0.5 ? 0 : Math.PI) + gaussian(rand) * 0.45;

    const fray = rand() < 0.14 ? 0.45 + rand() * 0.85 : 0.03 + rand() * 0.1;
    const pulseSpeed = 1.5 + rand() * 2.4;
    const pulsePhase = rand();
    const cableVis = (hero && rand() < 0.55) || rand() < 0.04 ? 1 : 0;

    data.set(
      [
        theta, rho, rand(), rand(),
        hue, intensity, width, sStart,
        loopX, loopHW, loopR, loopPlane,
        fray, pulseSpeed, pulsePhase, cableVis,
      ],
      i * 16,
    );
  }
  return data;
}

const COMPUTE_VERT = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const COMPUTE_FRAG = /* glsl */ `
${GLSL_DEFINES}
uniform sampler2D uParams;
uniform float uTime;
uniform float uFlow;
uniform float uChaos;
uniform float uSpin;
uniform float uSamples;
uniform float uSurge;
uniform vec3 uPins[4];
uniform vec3 uBends[4];
uniform vec4 uBranch;
uniform vec3 uRayOrigin;
uniform vec3 uRayDir;
uniform float uPointer;

${NOISE_GLSL}
${PATH_GLSL}

void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  int ti = id.y;
  float s = float(id.x) / (uSamples - 1.0);

  vec4 pa = texelFetch(uParams, ivec2(0, ti), 0); // theta, rho, seedA, seedB
  vec4 pl = texelFetch(uParams, ivec2(2, ti), 0); // loop
  vec4 pf = texelFetch(uParams, ivec2(3, ti), 0); // fray, pulse..., cableVis

  float x = sToX(s);
  float u = intakeU(x);
  float tf = uTime * uFlow;

  // ---- lane on the loom axis, wound into a helix as it passes the loom
  float wind = smoothstep(X_MOUTH - 1.6, X_NECK + 0.8, x);
  float outX = max(x - X_FLANGE, 0.0);
  float ang = pa.x + wind * (2.6 + uSpin) + outX * 0.32;
  float r = envelope(x) * pa.y;

  // a surge pushes a pressure wave through the plume
  float front = X_START + uSurge * 9.5;
  float shock = exp(-sq((x - front) / 1.3)) * (1.0 - smoothstep(2.0, 3.2, uSurge)) * u;
  r *= 1.0 + shock * 0.24;

  vec3 pos = vec3(x, sin(ang) * r, cos(ang) * r);

  // ---- coherent turbulence in the intake: bundles drift together, then fray
  if (u > 0.0 && !uUnbound) {
    vec2 lane = vec2(cos(pa.x), sin(pa.x)) * pa.y;
    float A = uChaos * 2.45 * pow(u, 1.05);
    vec3 q = vec3(x * 0.21 - tf * 0.055, lane * 1.3);
    vec3 w = snoise3(q * 0.55 + vec3(3.1, 7.7, 1.9 + tf * 0.015));
    vec3 n = snoise3(q + w * 0.65);
    pos += vec3(n.x * 0.32, n.y + 0.22 * sin(x * 0.27 + 1.3), n.z) * A;

    float fa = uChaos * 0.7 * pow(u, 1.55);
    vec3 n2 = snoise3(vec3(x * 0.6 - tf * 0.16, pa.z * 17.0, pa.w * 11.0));
    pos += vec3(n2.x * 0.25, n2.y, n2.z) * fa;

    // a few timelines curl back on themselves before being drawn in
    if (pl.z > 0.0) {
      float lt = clamp((x - (pl.x - pl.y)) / (2.0 * pl.y), 0.0, 1.0);
      float e = lt * lt * (3.0 - 2.0 * lt);
      float la = e * TAU;
      float R = pl.z * (0.82 + 0.18 * sin(tf * 0.45 + pa.z * TAU));
      vec2 lo = vec2(-sin(la) * R, (1.0 - cos(la)) * R);
      pos.x += lo.x;
      pos.y += lo.y * cos(pl.w);
      pos.z += lo.y * sin(pl.w);
    }
  }

  // Wind the big branches first. Each has smaller plaits and a few
  // frayed ends, but all of them are caught by the same rotating throat.
  if (uUnbound && x < X_MOUTH) {
    float k = float(ti%17);
    float phase = k*2.4;
    float split = float((ti/17)%6) * 1.32;
    float run = (X_MOUTH-x)*1.77;
    float wave = run + tf*.32;
    float a = run*.68 + phase + .46*sin(wave*.78+phase) + .24*sin(tf*.29+phase);
    float turn = a*1.23+.78*sin(phase+wave*.49);
    vec3 noise = snoise3(vec3(wave*.37,phase,split));
    vec2 locus = vec2(sin(a),cos(a*.86))*(1.35+.092*run);
    locus += vec2(sin(phase),cos(phase))*run*.278;
    locus.y += 1.14*sin(turn);
    locus.x += .73*sin(run*.45+.28*sin(tf*.23));
    // Outliers leave the inner knot in high arches. A different
    // wavelength keeps their silhouettes apart, even in profile.
    if (k > 11.5) {
      locus.x = .56*locus.x + (k > 14.5 ? -1. : 1.) * (1.8 + .15*run + 1.52*sin(phase+wave*.57));
      locus.y *= 1.25;
    }
    vec2 plait = vec2(sin(a+split+run*.37),cos(a+split)) + noise.yz*uChaos;
    float spread = .14+.48*pf.x + .19*pow(pa.z,4.);
    // Fill the entire intake. Each plait winds up at its own depth,
    // so no single cross-section pinches all the strands together.
    float depth = fract(k*.618 + split*.37);
    float knot = smoothstep(.06,1.65+depth*4.25,run);
    vec2 outer = locus + plait*(.23+.048*run) + pos.yz*spread*.36;
    float twist = phase + split*.71 + run*1.28 + .27*sin(wave*.83+split);
    vec2 coil = vec2(sin(twist),cos(twist)) * (.56 + 1.52*depth + run*.13);
    coil += plait*.24 + pos.yz*.15;
    float feed = smoothstep(0.,.82+depth*.68,run);
    vec2 throat = pos.yz * (1.+.19*smoothstep(0.,.38,run));
    pos.yz = mix(throat,mix(coil,outer,knot),feed);
    // Let some bundles curl under the upper current and fold back up
    // just inside the ring. Their ends stay on the same rotating lanes.
    float under = smoothstep(.1,2.7,run)*(1.-smoothstep(4.,8.3,run));
    if (split > 4.) {
      pos.y = mix(pos.y, -1.55 + .81*sin(twist) + .42*plait.x, under*.88);
      pos.z += under*cos(twist);
    }
    pos.x = X_MOUTH-run + smoothstep(.3,4.,run)*(1.24*sin(turn) + .31*noise.x);
  }

  if (uUnbound && x > X_FLANGE) {
    // Each family splits into independently moving skeins. Only the first
    // few centimetres of the outgoing cable follow the spindle precisely.
    float v = outX / (X_END-X_FLANGE);
    float family = float(ti % 4);
    float id = float((ti / 4) % 11);
    float seed = family*7.234 + id*3.87;
    float tfold = tf*.4 + seed;
    float bend = smoothstep(.015,.42,v);
    float fork = smoothstep(.06+.13*fract(seed),.55,v);
    float turn = v*8.1 + tfold + .42*sin(v*11.+seed+tf*.32);
    float axis = (1.5-family)*1.75 + sin(family*5. + tf*.39);
    float radius = (.4+1.5*fract(seed*2.8)) * bend;
    vec3 center = vec3(X_FLANGE + v*11., axis*(v*2.4+.34*bend), 0.);
    center.y += sin(v*8. + family*3.6 + tf*.39) * bend * 1.12;
    center.yz += vec2(sin(turn),cos(turn)) * radius;
    center.x += fork*(1.18*sin(turn*1.13)+.85*cos(seed+tf*.2));
    center.yz += fork*vec2(sin(seed+tf*.3)*3.6,cos(seed*3.)*2.5);
    // A few loose loops escape behind the machine, across the main flow.
    if (id > 8.5) {
      float loop = v*5.8 + .3*sin(tfold);
      center.x -= bend*(6.5-4.3*cos(loop));
      center.y += (family < 2. ? 1. : -1.) * bend*(1.4+1.2*sin(loop));
      center.z -= bend*3.5;
    }
    vec3 loose = snoise3(vec3(v*4.5-tf*.19,seed,pa.z*2.));
    pos = center + vec3(0., pos.yz)*(.73+.3*sin(turn)) + loose*(.24+pf.x*1.55)*bend;
    // The wide view sees a tight jet. Reveal the unruly ends as the
    // camera crosses the flange, before winding them onto the timeline.
    vec3 jet = vec3(X_FLANGE+v*14.,.23*sin(8.*v),0.);
    pos = mix(jet, pos, mix(.17,1.,smoothstep(.04,.44,uWeave)));
    float bind = woven(v);
    if (bind > 0.) {
      float nx = screenX(v);
      float px = ${g(TRACK_WIDTH)}/uViewport.x;
      float scale = smoothstep(0.,.15,v);
      float wide = smoothstep(360.,1300.,uViewport.x);
      float a = mix(12.,43.,wide)*v - tf*(.47+pa.z*.95) + pa.x;
      float distance = (ti < 75 ? 2.+pa.y*6. : 7.+pa.y*22.)*(.7+.3*wide);
      float sway = .55*sin(mix(18.,63.,wide)*v + pa.z*TAU - tf*.66) + .3*cos(22.*v + pa.w*TAU + tf*.4);
      float y = (sin(a+.48*sin(a*.6)) + sway)*distance;
      vec3 cable = vec3(X_FLANGE+v*20.5, px*(spine(nx)*uViewport.y + y), px*distance*1.6*cos(a));
      cable.yz = mix(vec2(sin(ang),cos(ang))*.29*pa.y, cable.yz, scale);
      // Draw the loose ends together in four turning bundles. Each makes
      // a final pass over and under the others before the braid tightens.
      float twist = family * PI*.5 + v*19. - uWeave*7. + .21*sin(seed);
      float orbit = sin(PI*bind)*scale*(.98+.24*sin(seed*3.));
      pos = mix(pos, cable, bind);
      pos.yz += orbit * vec2(sin(twist), cos(twist));
    }
  } else if (x > X_FLANGE) {
    float v = clamp((x - X_FLANGE) / (X_END - X_FLANGE), 0., 1.);
    vec3 end = uPins[ti % 4];
    float w = v*v*(3.-2.*v);
    vec3 curve = vec3(mix(X_FLANGE, end.x, v), end.y*w, 0.);
    // On a phone the paths sweep down the left margin before arriving
    // horizontally at each city. Keep the long paths outside the short ones.
    vec3 bend = uBends[ti % 4];
    if (bend.z > 0.) {
      vec3 a = vec3(X_FLANGE, 0., 0.);
      vec3 b = a + vec3(1.2 + float(ti%4)*.78, 0., 0.);
      float u = 1. - v;
      curve = u*u*u*a + 3.*u*u*v*b + 3.*u*v*v*vec3(bend.xy, 0.) + v*v*v*end;
    }
    float wave = sin(PI*v);
    float radius = mix(.86, .08, w) + wave * pf.x*.72;
    curve.y += .12*wave*sin(tf*.31 + 6.*v + float(ti%4));
    pos = curve + vec3(0.,pos.yz) * radius * (1.-smoothstep(.78,1.,v));
  }
  pos.y += sin(x * 0.9 + tf * 0.8 + pa.z * TAU) * 0.01 * (1.-uWeave);

  // ---- the pointer combs through the plume
  float infl = 0.0;
  if (uPointer > 0.001) {
    vec3 rel = pos - uRayOrigin;
    vec3 perp = rel - uRayDir * dot(rel, uRayDir);
    float d = length(perp);
    // per-thread reach + a little turbulence so the parting looks combed, not cut
    float R = 1.35 * (0.7 + 0.6 * pa.w) * (0.85 + 0.15 * sin(x * 3.1 + pa.z * TAU + uTime * 1.3));
    float k = uPointer * (1.0 - smoothstep(X_MOUTH - 2.2, X_MOUTH + 0.2, x));
    float f = k * sq(max(1.0 - d / R, 0.0));
    vec3 dir = d > 1e-4 ? perp / d : vec3(0.0, 1.0, 0.0);
    pos += dir * f * R * 0.75;
    infl = f;
  }

  gl_FragColor = vec4(pos, infl);
}
`;

/**
 * GPGPU pass: evaluates every sample of every timeline once per frame into a
 * float texture (x = sample, y = thread). Ribbons and sparks just read it.
 */
class ThreadField {
  readonly count: number;
  readonly heroes: number;
  readonly samples: number;
  readonly paramsTexture: THREE.DataTexture;
  readonly target: THREE.WebGLRenderTarget;
  readonly uniforms: {
    uParams: THREE.IUniform<THREE.Texture>;
    uSamples: THREE.IUniform<number>;
    uChaos: THREE.IUniform<number>;
    uUnbound: THREE.IUniform<boolean>;
    uWeave: THREE.IUniform<number>;
    uStops: THREE.IUniform<THREE.Vector3[]>;
    uViewport: THREE.IUniform<THREE.Vector2>;
    uHighlight: THREE.IUniform<THREE.Vector2>;
    uSpin: THREE.IUniform<number>;
    uPins: THREE.IUniform<THREE.Vector3[]>;
    uBends: THREE.IUniform<THREE.Vector3[]>;
    uBranch: THREE.IUniform<THREE.Vector4>;
    uRayOrigin: THREE.IUniform<THREE.Vector3>;
    uRayDir: THREE.IUniform<THREE.Vector3>;
    uPointer: THREE.IUniform<number>;
  };

  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;

  constructor(renderer: THREE.WebGLRenderer, opts: ThreadFieldOptions, shared: SharedUniforms) {
    this.count = opts.count;
    this.heroes = Math.min(opts.heroes, opts.count);
    this.samples = opts.samples;

    const params = buildParams(this.count, this.heroes, opts.seed ?? 20261126);
    this.paramsTexture = new THREE.DataTexture(params, 4, this.count, THREE.RGBAFormat, THREE.FloatType);
    this.paramsTexture.minFilter = THREE.NearestFilter;
    this.paramsTexture.magFilter = THREE.NearestFilter;
    this.paramsTexture.generateMipmaps = false;
    this.paramsTexture.needsUpdate = true;

    const floatRenderable = renderer.extensions.has('EXT_color_buffer_float');
    this.target = new THREE.WebGLRenderTarget(this.samples, this.count, {
      type: floatRenderable ? THREE.FloatType : THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });

    this.uniforms = {
      uParams: { value: this.paramsTexture },
      uSamples: { value: this.samples },
      uChaos: { value: 1 },
      uUnbound: { value: false },
      uWeave: { value: 0 },
      uStops: { value: Array.from({length:11}, () => new THREE.Vector3()) },
      uViewport: { value: new THREE.Vector2(1,1) },
      uHighlight: { value: new THREE.Vector2(-1,0) },
      uSpin: { value: 0 },
      uPins: { value: Array.from({length: 4}, () => new THREE.Vector3()) },
      uBends: { value: Array.from({length: 4}, () => new THREE.Vector3()) },
      uBranch: { value: new THREE.Vector4(1, 1, 1, 1) },
      uRayOrigin: { value: new THREE.Vector3() },
      uRayDir: { value: new THREE.Vector3(0, 0, -1) },
      uPointer: { value: 0 },
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        uTime: shared.uTime,
        uFlow: shared.uFlow,
        uSurge: shared.uSurge,
      },
      vertexShader: COMPUTE_VERT,
      fragmentShader: COMPUTE_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  get texture(): THREE.Texture {
    return this.target.texture;
  }

  prepare(renderer: THREE.WebGLRenderer) {
    return compilePrograms(renderer, this.scene, this.camera);
  }

  compute(renderer: THREE.WebGLRenderer): void {
    const prev = renderer.getRenderTarget();
    // Once the camera has left the spindle behind, only the cable is visible.
    this.target.scissorTest = this.uniforms.uWeave.value === 1;
    this.target.scissor.set(0,0,this.samples,BRAID_THREADS);
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(prev);
  }

  dispose(): void {
    this.target.dispose();
    this.paramsTexture.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}

// ----------------------------------------------------------------------------
// threads/ThreadRibbons
// ----------------------------------------------------------------------------

const THREADRIBBONS_VERT = /* glsl */ `
${GLSL_DEFINES}
uniform sampler2D uPath;
uniform sampler2D uParams;
uniform sampler2D uPalette;
uniform float uSamples;
uniform vec2 uResolution;
uniform float uPixelRatio;
uniform float uTime;
uniform float uFlow;
uniform float uFocus;
uniform float uAperture;
uniform float uReveal;
uniform float uSurge;
uniform float uIgnite;
uniform float uHueShift;
uniform float uIntensity;
uniform float uWidth;
uniform vec4 uBranch;
uniform vec2 uHighlight;

varying vec3 vColor;
varying float vOffset;
varying float vSigma;
varying float vShadow;

${PATH_GLSL}

void main() {
  int ti = gl_InstanceID;
  int last = int(uSamples) - 1;
  int si = int(position.x + 0.5);
  float side = position.y;

  vec4 P = texelFetch(uPath, ivec2(si, ti), 0);
  vec3 pA = texelFetch(uPath, ivec2(max(si - 1, 0), ti), 0).xyz;
  vec3 pB = texelFetch(uPath, ivec2(min(si + 1, last), ti), 0).xyz;

  vec4 mv = modelViewMatrix * vec4(P.xyz, 1.0);
  vec4 clip = projectionMatrix * mv;
  vec4 cA = projectionMatrix * (modelViewMatrix * vec4(pA, 1.0));
  vec4 cB = projectionMatrix * (modelViewMatrix * vec4(pB, 1.0));
  vec2 hres = uResolution * 0.5;
  vec2 dir = (cB.xy / cB.w - cA.xy / cA.w) * hres;
  float dl = length(dir);
  dir = dl > 1e-4 ? dir / dl : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);

  vec4 p0 = texelFetch(uParams, ivec2(0, ti), 0);
  vec4 p1 = texelFetch(uParams, ivec2(1, ti), 0); // hue, intensity, width, sStart
  vec4 p3 = texelFetch(uParams, ivec2(3, ti), 0); // fray, pulseSpeed, pulsePhase, cableVis

  float s = float(si) / float(last);
  float xs = sToX(s);
  float v = max(0.,s*2.-1.);
  float merge = woven(v)*smoothstep(.5,.54,s);

  // ---- width: perspective + a cheap depth-of-field (circle of confusion)
  float viewZ = max(-mv.z, 0.1);
  float persp = clamp(uFocus / viewZ, 0.55, 1.8);
  float w = p1.z * uWidth * uPixelRatio * persp;
  w = mix(w, (.35+.64*p0.z)*uPixelRatio, merge);
  float lane = float(ti%17);
  float dense = lane < 4. || lane == 11. ? 1. : .016;
  // Keep individual dark fibres silhouetted right up to the rim. Fade
  // their absorption inside the lattice, where the plasma takes over.
  float shadow = uUnbound ? dense*(1.-smoothstep(X_MOUTH-.45,X_MOUTH+.24,P.x)) : 0.;
  w *= 1.+shadow*1.8;
  float coc = min(uAperture * abs(viewZ - uFocus) / viewZ * uResolution.y, 16.0 * uPixelRatio);
  float wDraw = max(w + coc, 1.5);
  float sigma = wDraw * 0.5;
  float halfW = sigma * 1.9 + 0.75;
  clip.xy += nrm * side * halfW / hres * clip.w;
  gl_Position = clip;
  vOffset = side * halfW;
  vSigma = sigma;

  // ---- colour: iridescent strand that turns white-hot inside the loom
  float hue = p1.x + uHueShift + 0.06 * sin(xs * 0.42 + p0.z * TAU + uTime * 0.2);
  vec3 base = textureLod(uPalette, vec2(hue, 0.5), 0.0).rgb;
  float heat = heatAt(xs) * clamp(uIgnite, 0.0, 1.0);
  vec3 col = mix(base, vec3(1.0, 0.78, 0.55), heat * 0.62);

  float env = envelope(xs);
  float density = clamp(env / T_R_MOUTH, 0.12, 1.0);
  float I = p1.y * uIntensity * density * (1.0 + heat * 1.8 * uIgnite);

  // only marked strands stay vivid in the braided cable, the rest become its glow
  float cable = smoothstep(X_FLANGE - 0.2, X_FLANGE + 2.2, xs);
  I *= mix(1.0, mix(0.07, 1.25, p3.w), cable);
  int branch = ti % 4;
  float band = (branch == 0 ? .538 : branch == 1 ? .846 : branch == 2 ? .19 : .682) + (p0.w-.5)*.085;
  vec3 route = textureLod(uPalette, vec2(band,.5), 0.).rgb;
  col = mix(col, route, cable*(uUnbound ? .76 : .94));
  if (uUnbound) {
    // Related fibres share a spectral signature even as they split apart.
    float cold = smoothstep(.11,.4,intakeU(xs));
    vec3 ice = lane < 8. ? vec3(.16,.54,1.) : lane < 14. ? vec3(.47,.23,1.) : vec3(.76,.56,1.);
    vec3 ember = lane < 9. ? vec3(.055,.32,.47) : lane < 14. ? vec3(1.,.14,.028) : vec3(1.,.58,.17);
    float rim = 1.-smoothstep(X_MOUTH-2.5,X_MOUTH+.1,P.x);
    col = mix(mix(ember,ice,cold),vec3(1.,.57,.27),heat*(.95-.52*rim));
    float open = smoothstep(.04,.44,uWeave);
    col = mix(col, mix(cityLight(float(branch)),vec3(.94,.62,.28),.77-.45*open),cable*.93);
    float incoming = .32 + 1.2*cold + .46*smoothstep(.0,.18,intakeU(xs)) + .32*rim*(1.-cold);
    I *= mix(incoming, mix(.85,3.8,open), cable) * (1.-smoothstep(.84,1.,s));
    I *= 1. + .42 * sin(xs*1.13 - uTime*.8 + float(ti%4));
    I *= 1.-(.93+.048*rim)*shadow;
  }
  float emphasis = branch == 0 ? uBranch.x : branch == 1 ? uBranch.y : branch == 2 ? uBranch.z : uBranch.w;
  I *= mix(1., emphasis, cable);
  I *= 1. - .68*smoothstep(.89,1.,s);

  // data pulses flowing into and out of the loom
  float ph = xs * 0.85 - uTime * uFlow * p3.y + p3.z * TAU;
  float pulse = pow(max(0.5 + 0.5 * sin(ph), 0.0), 28.0);
  I *= 1.0 + pulse * 3.2;

  // pointer glow
  I *= 1.0 + P.w * 2.2;

  // fade the ends + distance haze far upstream
  I *= smoothstep(p1.w, p1.w + 0.05, s);
  I *= mix(0.45, 1.0, smoothstep(X_START, X_START + 6.5, xs));

  // intro: a burning fuse travels from the far past into the loom and out
  float vis = 1.0 - smoothstep(uReveal - 1.4, uReveal, xs);
  float fuse = exp(-sq((xs - uReveal) / 0.55));
  I = I * vis + fuse * p1.y * 2.2 * smoothstep(p1.w, p1.w + 0.05, s);

  // surge
  float front = X_START + uSurge * 9.5;
  float sg = exp(-sq((xs - front) / 0.9)) * (1.0 - smoothstep(3.0, 4.2, uSurge));
  I *= 1.0 + sg * (uUnbound ? 2.3 : 6.0);
  col = mix(col, vec3(1.0, 0.9, 0.75), sg * 0.5);

  if (merge > 0.) {
    float nx = screenX(v);
    float glow = exp(-sq((nx-uHighlight.x)*uViewport.x/85.))*uHighlight.y;
    float wave = exp(-sq((v - (uWeave-.46)*2.18)/.095));
    float power = (.068+pow(p0.z,3.)*.96) * (1.+pulse*4.);
    if (ti >= 75) power *= .135;
    if (ti >= ${BRAID_THREADS}) power = 0.;
    // Reduce energy as the loose strands collapse, then pick out the braid.
    I = mix(I*(1.-smoothstep(.22,.93,merge)),power*(1.+1.6*glow+wave*2.1),merge*merge);
    col = mix(col,mix(tintAt(nx),vec3(1.,.72,.32),.08+.48*p0.w),merge*merge);
  }
  I *= 1.-smoothstep(.36,.68,uWeave)*(1.-smoothstep(.49,.56,s));
  float absorption = mix(.43,.254,smoothstep(X_MOUTH-4.,X_MOUTH,P.x));
  vShadow = absorption*shadow*smoothstep(p1.w,p1.w+.05,s)*(1.-smoothstep(.36,.68,uWeave));
  vColor = col * I * (w / wDraw);
}
`;

const THREADRIBBONS_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vOffset;
varying float vSigma;
varying float vShadow;

void main() {
  float d = vOffset / vSigma;
  float a = exp(-d * d * 1.1);
  gl_FragColor = vec4(vColor * a, vShadow * a);
}
`;

/**
 * Every timeline as a screen-space ribbon (instanced: one instance per thread).
 * Width is in device pixels with analytic AA and defocus widening.
 */
class ThreadRibbons {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly uniforms: {
    uIntensity: THREE.IUniform<number>;
    uWidth: THREE.IUniform<number>;
    uBranch: THREE.IUniform<THREE.Vector4>;
  };

  constructor(field: ThreadField, shared: SharedUniforms, palette: THREE.Texture) {
    const S = field.samples;
    const positions = new Float32Array(S * 2 * 3);
    for (let i = 0; i < S; i++) {
      positions.set([i, -1, 0, i, 1, 0], i * 6);
    }
    // counter-clockwise relative to the path direction (side -1 is the right edge);
    // the material is double-sided anyway because loops can flip the strip on screen
    const index: number[] = [];
    for (let i = 0; i < S - 1; i++) {
      const a = i * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(index);
    geometry.instanceCount = field.count;

    this.uniforms = {
      uIntensity: { value: 1 },
      uWidth: { value: 1 },
      uBranch: field.uniforms.uBranch,
    };

    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        uPath: { value: field.texture },
        uUnbound: field.uniforms.uUnbound,
        uWeave: field.uniforms.uWeave,
        uViewport: field.uniforms.uViewport,
        uStops: field.uniforms.uStops,
        uHighlight: field.uniforms.uHighlight,
        uParams: { value: field.paramsTexture },
        uPalette: { value: palette },
        uSamples: { value: S },
        uResolution: shared.uResolution,
        uPixelRatio: shared.uPixelRatio,
        uTime: shared.uTime,
        uFlow: shared.uFlow,
        uFocus: shared.uFocus,
        uAperture: shared.uAperture,
        uReveal: shared.uReveal,
        uSurge: shared.uSurge,
        uIgnite: shared.uIgnite,
        uHueShift: shared.uHueShift,
      },
      vertexShader: THREADRIBBONS_VERT,
      fragmentShader: THREADRIBBONS_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      // An emissive strand is purely additive. Dense bundles also
      // absorb the nebula behind them, in the same instanced draw.
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });

    material.forceSinglePass = true;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

// ----------------------------------------------------------------------------
// threads/ThreadSparks
// ----------------------------------------------------------------------------

const THREADSPARKS_VERT = /* glsl */ `
${GLSL_DEFINES}
attribute vec4 aSpark; // thread, speed, offset, size
uniform sampler2D uPath;
uniform sampler2D uParams;
uniform sampler2D uPalette;
uniform float uSamples;
uniform vec2 uResolution;
uniform float uPixelRatio;
uniform float uTime;
uniform float uFlow;
uniform float uFocus;
uniform float uAperture;
uniform float uReveal;
uniform float uIgnite;
uniform float uHueShift;
uniform float uIntensity;

varying vec3 vColor;

${PATH_GLSL}

void main() {
  int ti = int(aSpark.x + 0.5);
  int cableThread = ti % ${BRAID_THREADS};
  if (uWeave >= .87) ti = cableThread;
  float s = fract(aSpark.z + uTime * uFlow * aSpark.y);
  float fs = s * (uSamples - 1.0);
  int i0 = int(floor(fs));
  int i1 = min(i0 + 1, int(uSamples) - 1);
  vec3 p = mix(texelFetch(uPath, ivec2(i0, ti), 0).xyz, texelFetch(uPath, ivec2(i1, ti), 0).xyz, fract(fs));
  // Ease each ember onto a surviving fibre instead of changing its
  // position in a single frame when the outer strands disappear.
  if (ti != cableThread && uWeave > .62) {
    vec3 next = mix(texelFetch(uPath, ivec2(i0, cableThread), 0).xyz,
      texelFetch(uPath, ivec2(i1, cableThread), 0).xyz, fract(fs));
    p = mix(p, next, smoothstep(.62,.87,uWeave));
  }

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  float viewZ = max(-mv.z, 0.1);
  float coc = min(uAperture * abs(viewZ - uFocus) / viewZ * uResolution.y, 20.0 * uPixelRatio);
  float size = aSpark.w * uPixelRatio * clamp(uFocus / viewZ, 0.5, 2.0);
  float total = max(size + coc, 1.5);
  gl_PointSize = total * 2.5;

  vec4 p1 = texelFetch(uParams, ivec2(1, ti), 0);
  float xs = sToX(s);
  float heat = heatAt(xs) * clamp(uIgnite, 0.0, 1.0);
  vec3 base = textureLod(uPalette, vec2(p1.x + uHueShift, 0.5), 0.0).rgb;
  vec3 col = mix(base, vec3(1.0, 0.86, 0.7), 0.3 + heat * 0.55);

  float fade = smoothstep(p1.w, p1.w + 0.05, s) * (1.0 - smoothstep(0.9, 1.0, s));
  float vis = 1.0 - smoothstep(uReveal - 1.4, uReveal, xs);
  float density = clamp(envelope(xs) / T_R_MOUTH, 0.25, 1.0);
  float energy = (size * size) / (total * total);
  vColor = col * uIntensity * fade * vis * density * energy * (1.0 + heat * 1.5);
  if (uWeave > 0.) {
    float v = max(0.,s*2.-1.);
    vColor = mix(vColor,tintAt(screenX(v))*energy*uIntensity*1.26,woven(v));
    vColor *= 1.-smoothstep(.36,.68,uWeave)*(1.-smoothstep(.49,.56,s));
  }
}
`;

const THREADSPARKS_FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 5.0;
  float a = exp(-d * d * 2.0) + exp(-d * 1.7) * 0.12;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

/** Bright packets riding the timelines into the loom. */
class ThreadSparks {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly uniforms: { uIntensity: THREE.IUniform<number> };

  constructor(field: ThreadField, count: number, shared: SharedUniforms, palette: THREE.Texture) {
    const rand = mulberry32(7);
    const spark = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const onHero = rand() < 0.6;
      const thread = onHero
        ? Math.floor(rand() * field.heroes)
        : field.heroes + Math.floor(rand() * Math.max(1, field.count - field.heroes));
      spark[i * 4 + 0] = Math.min(field.count - 1, thread);
      spark[i * 4 + 1] = 0.035 + rand() * 0.055; // s per second
      spark[i * 4 + 2] = rand();
      spark[i * 4 + 3] = onHero ? 1.4 + rand() * 1.8 : 0.9 + rand() * 1.0;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('aSpark', new THREE.BufferAttribute(spark, 4));

    this.uniforms = { uIntensity: { value: 1.6 } };

    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        uPath: { value: field.texture },
        uUnbound: field.uniforms.uUnbound,
        uParams: { value: field.paramsTexture },
        uPalette: { value: palette },
        uSamples: { value: field.samples },
        uWeave: field.uniforms.uWeave,
        uStops: field.uniforms.uStops,
        uViewport: field.uniforms.uViewport,
        uResolution: shared.uResolution,
        uPixelRatio: shared.uPixelRatio,
        uTime: shared.uTime,
        uFlow: shared.uFlow,
        uFocus: shared.uFocus,
        uAperture: shared.uAperture,
        uReveal: shared.uReveal,
        uIgnite: shared.uIgnite,
        uHueShift: shared.uHueShift,
      },
      vertexShader: THREADSPARKS_VERT,
      fragmentShader: THREADSPARKS_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

// ----------------------------------------------------------------------------
// structure/geometry
// ----------------------------------------------------------------------------

type V3 = THREE.Vector3;

const AX = new THREE.Vector3(1, 0, 0);
const radial = (phi: number) => new THREE.Vector3(0, Math.sin(phi), Math.cos(phi));
const tangent = (phi: number) => new THREE.Vector3(0, Math.cos(phi), -Math.sin(phi));
const onAxis = (x: number, r: number, phi: number) =>
  new THREE.Vector3(x, Math.sin(phi) * r, Math.cos(phi) * r);

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _cr = new THREE.Vector3();

/** Flip a triangle list if it winds against the vertex normals. */
function orient(idx: number[], pos: number[], nor: number[]): void {
  for (let t = 0; t < idx.length; t += 3) {
    _a.fromArray(pos, idx[t] * 3);
    _b.fromArray(pos, idx[t + 1] * 3);
    _c.fromArray(pos, idx[t + 2] * 3);
    _cr.subVectors(_b, _a).cross(_c.sub(_a));
    if (_cr.lengthSq() < 1e-16) continue;
    _n.fromArray(nor, idx[t] * 3);
    if (_cr.dot(_n) < 0) {
      for (let k = 0; k < idx.length; k += 3) {
        const tmp = idx[k + 1];
        idx[k + 1] = idx[k + 2];
        idx[k + 2] = tmp;
      }
    }
    return;
  }
}

/**
 * Sweeps a rectangular cross-section along a polyline. Faces keep hard edges
 * (machined look); `ups` orients the profile (its height axis).
 */
function sweep(points: V3[], ups: V3[], width: number, height: number, closed = false): THREE.BufferGeometry {
  const n = points.length;
  const T = new THREE.Vector3();
  const frames: Array<{ p: V3; N: V3; B: V3; T: V3 }> = [];
  for (let i = 0; i < n; i++) {
    const a = closed ? points[(i - 1 + n) % n] : points[Math.max(0, i - 1)];
    const b = closed ? points[(i + 1) % n] : points[Math.min(n - 1, i + 1)];
    T.subVectors(b, a).normalize();
    const up = ups[Math.min(i, ups.length - 1)];
    const N = up.clone().addScaledVector(T, -up.dot(T)).normalize();
    const B = new THREE.Vector3().crossVectors(T, N).normalize();
    frames.push({ p: points[i], N, B, T: T.clone() });
  }
  if (closed) frames.push(frames[0]);

  const hw = width / 2;
  const hh = height / 2;
  const corners: Array<[number, number]> = [
    [hh, hw],
    [hh, -hw],
    [-hh, -hw],
    [-hh, hw],
  ];
  const faceNormal: Array<[number, number]> = [
    [1, 0],
    [0, -1],
    [-1, 0],
    [0, 1],
  ];

  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const tmp = new THREE.Vector3();
  const nn = new THREE.Vector3();
  const push = (p: V3, nrm: V3) => {
    pos.push(p.x, p.y, p.z);
    nor.push(nrm.x, nrm.y, nrm.z);
    return pos.length / 3 - 1;
  };

  for (let f = 0; f < 4; f++) {
    const c0 = corners[f];
    const c1 = corners[(f + 1) % 4];
    const fn = faceNormal[f];
    const base = pos.length / 3;
    for (const fr of frames) {
      nn.copy(fr.N).multiplyScalar(fn[0]).addScaledVector(fr.B, fn[1]);
      for (const c of [c0, c1]) {
        tmp.copy(fr.p).addScaledVector(fr.N, c[0]).addScaledVector(fr.B, c[1]);
        push(tmp, nn);
      }
    }
    const face: number[] = [];
    for (let j = 0; j < frames.length - 1; j++) {
      const a = base + j * 2;
      face.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    orient(face, pos, nor);
    for (const v of face) idx.push(v);
  }

  if (!closed) {
    for (const end of [0, frames.length - 1]) {
      const fr = frames[end];
      const capN = fr.T.clone().multiplyScalar(end === 0 ? -1 : 1);
      const ids = corners.map((c) => {
        tmp.copy(fr.p).addScaledVector(fr.N, c[0]).addScaledVector(fr.B, c[1]);
        return push(tmp, capN);
      });
      const cap = [ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]];
      orient(cap, pos, nor);
      for (const v of cap) idx.push(v);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** A ring around the X axis with a rectangular (axial × radial) section. */
function ring(x: number, r: number, axial: number, thickness: number, segments = 128): THREE.BufferGeometry {
  const pts: V3[] = [];
  const ups: V3[] = [];
  for (let i = 0; i < segments; i++) {
    const phi = (i / segments) * Math.PI * 2;
    pts.push(onAxis(x, r, phi));
    ups.push(radial(phi));
  }
  return sweep(pts, ups, axial, thickness, true);
}

/** Straight beam between two points. */
function beam(a: V3, b: V3, up: V3, width: number, height: number): THREE.BufferGeometry {
  return sweep([a, b], [up, up], width, height, false);
}

/** A rib that follows the radius profile `radiusAt` at angle phi. */
function rib(
  x0: number,
  x1: number,
  phi: number,
  radiusAt: (x: number) => number,
  steps: number,
  width: number,
  height: number,
): THREE.BufferGeometry {
  const pts: V3[] = [];
  const ups: V3[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = x0 + ((x1 - x0) * i) / steps;
    pts.push(onAxis(x, radiusAt(x), phi));
    ups.push(radial(phi));
  }
  return sweep(pts, ups, width, height, false);
}

/** Places a unit-height Y-aligned geometry (cone, cylinder) between a and b. */
function between(geo: THREE.BufferGeometry, a: V3, b: V3): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, len, 1));
  return geo.applyMatrix4(m);
}

/** Built-in geometries carry uvs; strip them so everything merges cleanly. */
function plain(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.deleteAttribute('uv');
  return geo;
}

/** Matrix for a box sitting on the loom: local X = axial, Y = tangential, Z = radial. */
function loomBasis(x: number, r: number, phi: number, size: V3): THREE.Matrix4 {
  const m = new THREE.Matrix4().makeBasis(AX, tangent(phi), radial(phi));
  m.setPosition(onAxis(x, r, phi));
  return m.scale(size);
}

// ----------------------------------------------------------------------------
// structure/LoomStructure
// ----------------------------------------------------------------------------

type MatKey = 'dark' | 'mid' | 'bright' | 'glow' | 'glowCool';
type Parts = Record<MatKey, THREE.BufferGeometry[]>;
const newParts = (): Parts => ({ dark: [], mid: [], bright: [], glow: [], glowCool: [] });

interface ChaseSet {
  mesh: THREE.InstancedMesh;
  count: number;
  color: THREE.Color;
  speed: number;
  waves: number;
  offset: number;
}

const WARM_GLOW = new THREE.Color(4.2, 1.9, 0.62);
const COOL_GLOW = new THREE.Color(0.55, 1.7, 2.6);

/**
 * The loom itself: a horn-shaped intake cone, two pinched barrels and a heavy
 * flange, all built from hard-edged swept beams. Three sections counter-rotate.
 */
class LoomStructure {
  readonly group = new THREE.Group();
  private readonly mouthGroup = new THREE.Group();
  private readonly barrelGroup = new THREE.Group();
  private readonly flangeGroup = new THREE.Group();
  private readonly materials: Record<MatKey, THREE.Material> & { light: THREE.MeshBasicMaterial };
  private readonly glowMats: THREE.MeshBasicMaterial[];
  private readonly chase: ChaseSet[] = [];
  private windows!: { mesh: THREE.InstancedMesh; base: Float32Array; rate: Float32Array; colors: THREE.Color[] };
  private readonly lights: Array<{ light: THREE.PointLight; base: number }> = [];
  private readonly tmpColor = new THREE.Color();

  constructor(private readonly showExit: boolean) {
    const glow = new THREE.MeshBasicMaterial({ color: WARM_GLOW.clone() });
    const glowCool = new THREE.MeshBasicMaterial({ color: COOL_GLOW.clone() });
    this.glowMats = [glow, glowCool];
    this.materials = {
      dark: new THREE.MeshStandardMaterial({ color: 0x3a3e48, metalness: 0.86, roughness: 0.38 }),
      mid: new THREE.MeshStandardMaterial({ color: 0x6b717e, metalness: 0.9, roughness: 0.32 }),
      bright: new THREE.MeshStandardMaterial({ color: 0xd2d5dc, metalness: 1, roughness: 0.17 }),
      glow,
      glowCool,
      light: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    };

    const mouth = newParts();
    const barrel = newParts();
    const flange = newParts();
    this.buildMouth(mouth);
    this.buildBarrels(barrel);
    this.buildFlange(flange);
    if (this.showExit) {
      this.addCollar(mouth, X_MOUTH, R_MOUTH+.155, .19, 56);
      for (const x of [X_NECK, X_B1, X_B2]) this.addCollar(barrel, x, R_NECK+.155, .17, 32);
      this.addCollar(flange, X_FLANGE, 1.93, .26, 80);
      this.addCollar(flange, X_FLANGE+.46, .56, .19, 28);
    }

    this.addParts(this.mouthGroup, mouth);
    this.addParts(this.barrelGroup, barrel);
    this.addParts(this.flangeGroup, flange);

    this.addChase(this.mouthGroup, X_MOUTH, R_MOUTH + 0.092, 56, new THREE.Color(3.2, 1.5, 0.5), 0.55, 4, 0);
    for (const [i, x] of [X_NECK, X_B1, X_B2].entries()) {
      this.addChase(this.barrelGroup, x - 0.075, R_NECK + 0.122, 28, new THREE.Color(3.4, 1.7, 0.6), -0.8, 2, i * 0.33);
      this.addChase(this.barrelGroup, x + 0.075, R_NECK + 0.122, 28, new THREE.Color(0.5, 1.6, 2.6), 0.6, 3, i * 0.21);
    }
    this.addFlangeDetail();

    this.group.add(this.mouthGroup, this.barrelGroup, this.flangeGroup);
    this.addLights();
  }

  // Radial seams break up the broad bands of metal as they rotate in the
  // light. Merge the panels, edge trim and fasteners with the existing meshes.
  private addCollar(parts: Parts, x: number, radius: number, width: number, count: number): void {
    for (const sign of [-1,1]) {
      const rim = x + sign*width*.47;
      parts.bright.push(ring(rim, radius-.012, .012, .012, 192));
      parts.mid.push(ring(rim, radius-.04, .035, .035, 192));
    }
    const slice = TAU/count;
    for (let i=0; i<count; i++) {
      const phi = i*slice;
      const plate = i%4 === 0 ? parts.dark : parts.mid;
      plate.push(beam(onAxis(x,radius,phi),onAxis(x,radius,phi+slice*.93),AX,.028,width*.79));
      if (i%4 === 0) {
        parts.glow.push(beam(onAxis(x,radius+.016,phi),onAxis(x,radius+.016,phi+slice*.74),AX,.009,.009));
      } else {
        const center = onAxis(x-width*.25,radius+.016,phi+slice*.46);
        parts.bright.push(plain(new THREE.CylinderGeometry(.014,.018,.015,6))
          .rotateX(Math.PI/2-phi-slice*.46).translate(center.x,center.y,center.z));
      }
    }
  }

  // ---------------------------------------------------------------- mouth + cone
  private buildMouth(P: Parts): void {
    P.dark.push(ring(X_MOUTH, R_MOUTH, 0.16, 0.17, 192));
    P.mid.push(ring(X_MOUTH - 0.13, R_MOUTH + 0.07, 0.06, 0.09, 192));
    P.mid.push(ring(X_MOUTH + 0.15, R_MOUTH - 0.06, 0.06, 0.07, 192));
    P.bright.push(ring(X_MOUTH - 0.05, R_MOUTH + 0.095, 0.022, 0.02, 192));
    P.bright.push(ring(X_MOUTH + 0.05, R_MOUTH + 0.095, 0.022, 0.02, 192));
    P.glow.push(ring(X_MOUTH + 0.09, R_MOUTH - 0.1, 0.014, 0.012, 192));

    // reed: fine comb teeth the timelines are drawn through
    for (let i = 0; i < 84; i++) {
      const phi = (i / 84) * TAU;
      P.mid.push(beam(onAxis(X_MOUTH + 0.02, R_MOUTH - 0.08, phi), onAxis(X_MOUTH + 0.08, R_MOUTH - 0.28, phi), AX, 0.011, 0.03));
    }

    // prongs reaching back into the plume
    for (let i = 0; i < 20; i++) {
      const phi = ((i + 0.5) / 20) * TAU;
      const len = i % 2 === 0 ? 0.85 : 0.6;
      const a = onAxis(X_MOUTH - 0.06, R_MOUTH + 0.05, phi);
      const b = onAxis(X_MOUTH - len, R_MOUTH + len * 0.55, phi);
      P.mid.push(between(plain(new THREE.ConeGeometry(0.034, 1, 6)), a, b));
      P.glow.push(plain(new THREE.SphereGeometry(0.024, 10, 8)).translate(b.x, b.y, b.z));
      P.dark.push(beam(onAxis(X_MOUTH - 0.12, R_MOUTH + 0.03, phi), onAxis(X_MOUTH + 0.1, R_MOUTH + 0.03, phi), radial(phi), 0.07, 0.05));
    }

    // horn-shaped cone lattice
    const x0 = X_MOUTH + 0.08;
    const x1 = X_NECK - 0.05;
    const hoops = [0, 0.3, 0.58, 0.82, 1].map((t) => x0 + (x1 - x0) * t);
    const RIBS = 18;
    for (let k = 0; k < RIBS; k++) {
      const phi = (k / RIBS) * TAU;
      P.dark.push(rib(x0, x1, phi, latticeRadius, 30, 0.05, 0.066));
      P.bright.push(rib(x0, x1, phi, (x) => latticeRadius(x) + 0.037, 30, 0.012, 0.008));
    }
    for (const x of hoops.slice(1, -1)) P.mid.push(ring(x, latticeRadius(x), 0.04, 0.05, 144));
    for (let h = 0; h < hoops.length - 1; h++) {
      const xa = hoops[h];
      const xb = hoops[h + 1];
      for (let k = 0; k < RIBS; k++) {
        const p0 = (k / RIBS) * TAU;
        const p1 = ((k + 1) / RIBS) * TAU;
        const up = radial((p0 + p1) / 2);
        const ra = latticeRadius(xa) - 0.006;
        const rb = latticeRadius(xb) - 0.006;
        P.mid.push(beam(onAxis(xa, ra, p0), onAxis(xb, rb, p1), up, 0.017, 0.02));
        P.mid.push(beam(onAxis(xa, ra, p1), onAxis(xb, rb, p0), up, 0.017, 0.02));
      }
    }
  }

  // ---------------------------------------------------------------- barrels
  private buildBarrels(P: Parts): void {
    for (const x of [X_NECK, X_B1, X_B2]) {
      P.dark.push(ring(x, R_NECK + 0.05, 0.2, 0.13, 144));
      P.mid.push(ring(x - 0.13, R_NECK + 0.08, 0.04, 0.07, 144));
      P.mid.push(ring(x + 0.13, R_NECK + 0.08, 0.04, 0.07, 144));
      P.bright.push(ring(x, R_NECK + 0.118, 0.05, 0.012, 144));
      P.glow.push(ring(x, R_NECK - 0.03, 0.03, 0.01, 144));
    }
    const RIBS = 12;
    for (const [a, b] of [
      [X_NECK, X_B1],
      [X_B1, X_B2],
    ]) {
      const x0 = a + 0.1;
      const x1 = b - 0.1;
      const xm = (a + b) / 2;
      for (let k = 0; k < RIBS; k++) {
        const phi = ((k + 0.5) / RIBS) * TAU;
        const heavy = k % 3 === 0;
        P.dark.push(rib(x0, x1, phi, latticeRadius, 18, heavy ? 0.075 : 0.045, heavy ? 0.085 : 0.055));
        if (heavy) P.bright.push(rib(x0, x1, phi, (x) => latticeRadius(x) + 0.045, 18, 0.014, 0.008));
      }
      P.mid.push(ring(xm, latticeRadius(xm), 0.035, 0.045, 128));
      for (const [xa, xb] of [
        [x0, xm],
        [xm, x1],
      ]) {
        for (let k = 0; k < RIBS; k++) {
          const p0 = ((k + 0.5) / RIBS) * TAU;
          const p1 = ((k + 1.5) / RIBS) * TAU;
          const up = radial((p0 + p1) / 2);
          const ra = latticeRadius(xa) - 0.006;
          const rb = latticeRadius(xb) - 0.006;
          P.mid.push(beam(onAxis(xa, ra, p0), onAxis(xb, rb, p1), up, 0.016, 0.02));
          P.mid.push(beam(onAxis(xa, ra, p1), onAxis(xb, rb, p0), up, 0.016, 0.02));
        }
      }
    }
  }

  // ---------------------------------------------------------------- flange
  private buildFlange(P: Parts): void {
    const xf = X_FLANGE;
    P.dark.push(ring(xf, 0.56, 0.34, 0.24, 144)); // hub
    P.dark.push(ring(xf, 1.12, 0.075, 1.0, 224)); // web
    P.dark.push(ring(xf, 1.73, 0.26, 0.24, 224)); // rim
    P.mid.push(ring(xf - 0.15, 1.87, 0.035, 0.05, 224));
    P.mid.push(ring(xf + 0.15, 1.87, 0.035, 0.05, 224));
    P.bright.push(ring(xf - 0.135, 1.6, 0.012, 0.018, 224));
    P.bright.push(ring(xf - 0.175, 0.62, 0.012, 0.03, 144));
    P.glow.push(ring(xf - 0.05, 0.45, 0.02, 0.012, 128));
    P.glowCool.push(ring(xf - 0.135, 1.68, 0.006, 0.006, 224));

    for (let i = 0; i < 28; i++) {
      const phi = (i / 28) * TAU;
      P.mid.push(beam(onAxis(xf - 0.072, 0.66, phi), onAxis(xf - 0.072, 1.6, phi), AX, 0.03, 0.07));
      P.mid.push(beam(onAxis(xf + 0.072, 0.66, phi), onAxis(xf + 0.072, 1.6, phi), AX, 0.03, 0.07));
    }

    // tie rods from the last collar out to the flange
    for (let i = 0; i < 8; i++) {
      const phi = (i / 8) * TAU;
      for (const sgn of [-1, 1]) {
        P.mid.push(beam(onAxis(X_B2 + 0.12, R_NECK + 0.07, phi), onAxis(xf - 0.2, 1.3, phi + sgn * 0.28), radial(phi), 0.03, 0.03));
      }
    }
    P.mid.push(ring(xf - 0.2, 1.3, 0.05, 0.06, 192));

    // rear sleeve where the braided cable leaves
    P.dark.push(ring(xf + 0.42, 0.47, 0.5, 0.07, 128));
    P.mid.push(ring(xf + 0.3, 0.53, 0.05, 0.06, 128));
    P.bright.push(ring(xf + 0.62, 0.52, 0.04, 0.04, 128));
    if (this.showExit) {
      // Machined channels and inset lights on the side seen by the tracking shot.
      for (const r of [.67, .86, 1.07, 1.28, 1.55, 1.78]) {
        P.mid.push(ring(xf+.094,r,.035,.024,192));
        P.bright.push(ring(xf+.117,r,.011,.009,192));
      }
      for (let j=0; j<112; j++) {
        const a = TAU*j/112;
        P.mid.push(beam(onAxis(xf+.14,1.62,a),onAxis(xf+.14,1.83,a),AX,.033,.033));
        if (j%4 !== 0) P.glow.push(beam(onAxis(xf+.14,1.56,a),onAxis(xf+.14,1.56,a+.032),AX,.018,.009));
      }
      P.glow.push(ring(xf+.65,.47,.012,.014,144));
      P.glowCool.push(ring(xf+.17,1.8,.008,.006,192));
    }

    // antennas
    for (let i = 0; i < 6; i++) {
      const phi = (i / 6) * TAU + 0.3;
      const len = 0.7 + (i % 3) * 0.38;
      const tip = onAxis(xf, 1.84 + len, phi);
      P.mid.push(beam(onAxis(xf, 1.84, phi), tip, AX, 0.022, 0.022));
      P.mid.push(beam(onAxis(xf - 0.12, 1.84 + len * 0.6, phi), onAxis(xf + 0.12, 1.84 + len * 0.6, phi), radial(phi), 0.015, 0.015));
      (i % 2 === 0 ? P.glow : P.glowCool).push(plain(new THREE.SphereGeometry(0.028, 10, 8)).translate(tip.x, tip.y, tip.z));
    }
  }

  private addFlangeDetail(): void {
    const rand = mulberry32(99);
    const xf = X_FLANGE;
    const faceX = xf + (this.showExit ? .051 : -.0375);
    const box = new THREE.BoxGeometry(1, 1, 1);

    // greebles between the radial ribs
    const greebleCount = 190;
    const greebles = new THREE.InstancedMesh(box, this.materials.mid, greebleCount);
    const size = new THREE.Vector3();
    for (let i = 0; i < greebleCount; i++) {
      const slot = Math.floor(rand() * 28);
      const phi = ((slot + 0.5) / 28) * TAU + (rand() - 0.5) * (TAU / 28) * 0.45;
      const r = 0.72 + rand() * 0.84;
      const depth = 0.012 + rand() * 0.035;
      size.set(depth, 0.03 + rand() * 0.07, 0.03 + rand() * 0.12);
      greebles.setMatrixAt(i, loomBasis(faceX + (this.showExit ? 1 : -1)*depth/2, r, phi, size));
    }
    greebles.instanceMatrix.needsUpdate = true;
    this.flangeGroup.add(greebles);

    // bolts around the rim
    const boltGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 8).rotateZ(Math.PI / 2);
    const bolts = new THREE.InstancedMesh(boltGeo, this.materials.bright, 64);
    for (let i = 0; i < 64; i++) {
      const phi = (i / 64) * TAU;
      bolts.setMatrixAt(i, loomBasis(xf + (this.showExit ? .145 : -.14), 1.73, phi, size.set(0.03, 0.03, 0.03)));
    }
    bolts.instanceMatrix.needsUpdate = true;
    this.flangeGroup.add(bolts);

    // lit windows
    const winCount = 132;
    const windows = new THREE.InstancedMesh(box, this.materials.light, winCount);
    const base = new Float32Array(winCount);
    const rate = new Float32Array(winCount);
    const colors: THREE.Color[] = [];
    const bands = [0.8, 0.98, 1.2, 1.44];
    for (let i = 0; i < winCount; i++) {
      const slot = Math.floor(rand() * 28);
      const phi = ((slot + 0.5) / 28) * TAU + (rand() - 0.5) * 0.06;
      const r = bands[i % bands.length] + (rand() - 0.5) * 0.04;
      windows.setMatrixAt(i, loomBasis(faceX + (this.showExit ? .053 : -.004), r, phi, size.set(0.01, 0.035 + rand() * 0.05, 0.016)));
      base[i] = rand() < 0.18 ? 0 : 0.5 + rand() * 1.5;
      rate[i] = 0.3 + rand() * 2.5;
      colors.push(rand() < 0.22 ? new THREE.Color(0.5, 1.5, 2.4) : new THREE.Color(3.0, 1.55, 0.55));
      windows.setColorAt(i, colors[i]);
    }
    windows.instanceMatrix.needsUpdate = true;
    this.flangeGroup.add(windows);
    this.windows = { mesh: windows, base, rate, colors };
  }

  private addChase(
    group: THREE.Group,
    x: number,
    r: number,
    count: number,
    color: THREE.Color,
    speed: number,
    waves: number,
    offset: number,
  ): void {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.materials.light, count);
    const size = new THREE.Vector3(0.03, 0.045, 0.012);
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, loomBasis(x, r, (i / count) * TAU, size));
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    this.chase.push({ mesh, count, color, speed, waves, offset });
  }

  private addParts(group: THREE.Group, parts: Parts): void {
    (Object.keys(parts) as MatKey[]).forEach((key) => {
      const list = parts[key];
      if (!list.length) return;
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, this.materials[key]);
      group.add(mesh);
    });
  }

  private addLights(): void {
    const specs: Array<[number, number, number]> = [
      [X_MOUTH + 0.35, 0xffa860, 30],
      [CORE_X, 0xffd2a8, 36],
      [(X_NECK + X_B2) / 2, 0xffc898, 20],
      [X_FLANGE - 0.35, 0xffe2c4, 16],
    ];
    if (this.showExit) specs.push([X_FLANGE+.89, 0xffc176, 14]);
    for (const [x, color, base] of specs) {
      const light = new THREE.PointLight(color, base, 0, 2);
      light.position.set(x, 0, 0);
      this.group.add(light);
      this.lights.push({ light, base });
    }
  }

  update(time: number, ignite: number, spinSpeed: number): void {
    this.mouthGroup.rotation.x = time * 0.07 * spinSpeed;
    this.barrelGroup.rotation.x = -time * 0.11 * spinSpeed;
    this.flangeGroup.rotation.x = time * 0.04 * spinSpeed;

    const flicker = 1 + Math.sin(time * 9.1) * 0.025 + Math.sin(time * 23.7) * 0.015;
    for (const { light, base } of this.lights) light.intensity = base * ignite * flicker;

    this.glowMats[0].color.copy(WARM_GLOW).multiplyScalar(Math.max(0.04, ignite));
    this.glowMats[1].color.copy(COOL_GLOW).multiplyScalar(Math.max(0.04, ignite));

    for (const c of this.chase) {
      for (let i = 0; i < c.count; i++) {
        const ph = (i / c.count) * c.waves - time * c.speed + c.offset;
        const wave = Math.pow(0.5 + 0.5 * Math.cos(ph * TAU), 14);
        this.tmpColor.copy(c.color).multiplyScalar((0.1 + wave * 1.6) * ignite);
        c.mesh.setColorAt(i, this.tmpColor);
      }
      if (c.mesh.instanceColor) c.mesh.instanceColor.needsUpdate = true;
    }

    const w = this.windows;
    for (let i = 0; i < w.base.length; i++) {
      const f = 0.72 + 0.28 * Math.sin(time * w.rate[i] + i * 1.7);
      this.tmpColor.copy(w.colors[i]).multiplyScalar(w.base[i] * f * ignite);
      w.mesh.setColorAt(i, this.tmpColor);
    }
    if (w.mesh.instanceColor) w.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    Object.values(this.materials).forEach((m) => m.dispose());
  }
}

// ----------------------------------------------------------------------------
// structure/LoomCore
// ----------------------------------------------------------------------------

const PLASMA_VERT = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalW;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const PLASMA_FRAG = /* glsl */ `
${GLSL_DEFINES}
uniform float uTime;
uniform float uFlow;
uniform float uIntensity;
varying vec3 vWorld;
varying vec3 vNormalW;
${NOISE_GLSL}
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = abs(dot(normalize(vNormalW), V));
  float fres = pow(1.0 - ndv, 2.5);
  float x = vWorld.x;
  vec2 around = normalize(vWorld.yz + 1e-5);
  float t = uTime * uFlow;
  float n = snoise(vec3(x * 2.2 - t * 2.8, around * 1.4 + vec2(0.0, t * 0.15)));
  float n2 = snoise(vec3(x * 5.5 - t * 5.2, around * 3.1 - vec2(t * 0.2, 0.0)));
  float streak = smoothstep(0.1, 0.95, n * 0.65 + n2 * 0.35);
  float axial = smoothstep(X_MOUTH - 0.3, X_MOUTH + 0.9, x) * (1.0 - smoothstep(X_FLANGE + 0.1, X_FLANGE + 1.3, x));
  float throat = exp(-sq((x - CORE_X) / 1.3));
  vec3 col = mix(vec3(1.0, 0.42, 0.11), vec3(1.0, 0.86, 0.66), clamp(streak * 0.6 + throat * 0.45, 0.0, 1.0));
  float I = (0.09 + fres * 0.38 + streak * 0.32) * axial * (0.55 + throat * 1.4) * uIntensity;
  gl_FragColor = vec4(col * I, 1.0);
}
`;

const SPRITE_VERT = /* glsl */ `
uniform float uSize;
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
}
`;

const GLOW_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uFalloff;
uniform float uStretch;
varying vec2 vUv;
void main() {
  vec2 p = vUv * vec2(1.0, uStretch);
  float r2 = dot(p, p);
  float g = max(exp(-r2 * uFalloff) - exp(-uFalloff), 0.0);
  gl_FragColor = vec4(uColor * g * uIntensity, 1.0);
}
`;

const CORONA_FRAG = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  vec2 d = vUv / max(r, 1e-4);
  float n = snoise(vec3(d * 2.3, r * 3.2 + uTime * 0.85));
  float n2 = snoise(vec3(d * 5.2 + 3.7, r * 6.5 + uTime * 1.55));
  float flame = smoothstep(-0.05, 0.95, n * 0.68 + n2 * 0.32);
  float fall = exp(-r * 3.4) * smoothstep(1.0, 0.5, r);
  vec3 col = mix(vec3(1.0, 0.3, 0.06), vec3(1.0, 0.74, 0.38), flame);
  gl_FragColor = vec4(col * flame * fall * uIntensity, 1.0);
}
`;

interface SpriteUniforms {
  [k: string]: THREE.IUniform;
  uSize: THREE.IUniform<number>;
  uIntensity: THREE.IUniform<number>;
}

/**
 * The energy inside the loom: a streaming plasma sheath around the braided
 * timelines, a white-hot core, a soft veiling halo and a fiery corona that is
 * sucked inward at the mouth.
 */
class LoomCore {
  readonly group = new THREE.Group();
  /** World position used for god rays / lens flares. */
  readonly corePosition = new THREE.Vector3(CORE_X, 0, 0);
  private readonly plasma: THREE.ShaderMaterial;
  private readonly sprites: Array<{ uniforms: SpriteUniforms; base: number }> = [];

  constructor(shared: SharedUniforms, showExit: boolean) {
    // plasma sheath follows the thread envelope through the loom
    const pts: THREE.Vector2[] = [];
    const x0 = X_MOUTH - 0.2;
    const x1 = X_FLANGE + 1.4;
    for (let i = 0; i <= 140; i++) {
      const x = x0 + ((x1 - x0) * i) / 140;
      const k = smoothstep(X_MOUTH, X_NECK, x);
      const r = (T_R_MOUTH + (T_R_CORE - T_R_MOUTH) * k) * 1.22 + 0.02;
      pts.push(new THREE.Vector2(r, x));
    }
    const lathe = new THREE.LatheGeometry(pts, 96).rotateZ(-Math.PI / 2);
    this.plasma = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime, uFlow: shared.uFlow, uIntensity: { value: 1 } },
      vertexShader: PLASMA_VERT,
      fragmentShader: PLASMA_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const sheath = new THREE.Mesh(lathe, this.plasma);
    sheath.renderOrder = 1;
    this.group.add(sheath);

    const quad = new THREE.PlaneGeometry(1, 1);
    const addSprite = (
      frag: string,
      pos: THREE.Vector3,
      size: number,
      base: number,
      extra: Record<string, THREE.IUniform>,
      depthTest = true,
    ) => {
      const uniforms: SpriteUniforms = { uSize: { value: size }, uIntensity: { value: base }, ...extra };
      const mat = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: SPRITE_VERT,
        fragmentShader: frag,
        transparent: true,
        depthWrite: false,
        depthTest,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(quad, mat);
      mesh.position.copy(pos);
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      this.group.add(mesh);
      this.sprites.push({ uniforms, base });
    };

    // the white-hot core
    addSprite(GLOW_FRAG, this.corePosition, 2.4, 4.5, {
      uColor: { value: new THREE.Color(1.0, 0.8, 0.6) },
      uFalloff: { value: 9.0 },
      uStretch: { value: 1.0 },
    });
    // a wide veiling halo (a lens effect, so nothing occludes it)
    addSprite(
      GLOW_FRAG,
      this.corePosition,
      11.0,
      showExit ? .135 : .35,
      {
        uColor: { value: new THREE.Color(1.0, 0.55, 0.25) },
        uFalloff: { value: 4.0 },
        uStretch: { value: 1.25 },
      },
      false,
    );
    // anamorphic sliver
    addSprite(
      GLOW_FRAG,
      this.corePosition,
      9.0,
      showExit ? .95 : 1.4,
      {
        uColor: { value: new THREE.Color(1.0, 0.82, 0.68) },
        uFalloff: { value: 6.0 },
        uStretch: { value: 26.0 },
      },
      false,
    );
    // fiery corona at the mouth
    addSprite(CORONA_FRAG, new THREE.Vector3(X_MOUTH + 0.55, 0, 0), 5.2, 1.6, { uTime: shared.uTime });
    if (showExit) {
      addSprite(GLOW_FRAG, new THREE.Vector3(X_FLANGE+.84,0,0), 5.6, .72, {
        uColor: { value: new THREE.Color(1,.53,.22) },
        uFalloff: { value: 7.8 }, uStretch: { value: 1 },
      },false);
    }
  }

  update(ignite: number, coreIntensity: number, flare: number, time: number, sliver = 1): void {
    const breathe = 1 + Math.sin(time * 1.3) * 0.05 + Math.sin(time * 3.7) * 0.025;
    const k = ignite * coreIntensity * breathe;
    this.plasma.uniforms.uIntensity.value = k * (1 + flare * 1.5);
    this.sprites.forEach((s, i) => {
      const boost = i === 0 ? 1 + flare * 2.5 : 1 + flare;
      s.uniforms.uIntensity.value = s.base * k * boost * (i === 2 ? sliver : 1);
    });
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
  }
}

// ----------------------------------------------------------------------------
// post/CinematicPass
// ----------------------------------------------------------------------------

const CINEMATICPASS_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** Soft-knee threshold + Karis average (kills fireflies from tiny specular hits). */
const PREFILTER_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;
vec3 tap(vec2 o, inout float wsum) {
  vec3 c = clamp(texture2D(tInput, vUv + o * uTexel).rgb, 0., 24.);
  float w = 1.0 / (1.0 + max(max(c.r, c.g), c.b));
  wsum += w;
  return c * w;
}
void main() {
  float wsum = 0.0;
  vec3 c = tap(vec2(-1.0, -1.0), wsum) + tap(vec2(1.0, -1.0), wsum) + tap(vec2(-1.0, 1.0), wsum) + tap(vec2(1.0, 1.0), wsum);
  c /= wsum;
  float l = max(max(c.r, c.g), c.b);
  float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float w = max(soft, l - uThreshold) / max(l, 1e-4);
  gl_FragColor = vec4(c * w, 1.0);
}
`;

/** 13-tap downsample (Jimenez, "Next Generation Post Processing in Call of Duty"). */
const DOWN_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
varying vec2 vUv;
vec3 s(float x, float y) { return texture2D(tInput, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 a = s(-2.0, 2.0), b = s(0.0, 2.0), c = s(2.0, 2.0);
  vec3 d = s(-2.0, 0.0), e = s(0.0, 0.0), f = s(2.0, 0.0);
  vec3 g = s(-2.0, -2.0), h = s(0.0, -2.0), i = s(2.0, -2.0);
  vec3 j = s(-1.0, 1.0), k = s(1.0, 1.0), l = s(-1.0, -1.0), m = s(1.0, -1.0);
  vec3 col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  gl_FragColor = vec4(col, 1.0);
}
`;

/** 9-tap tent upsample, added onto the next larger mip. */
const UP_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
uniform float uWeight;
varying vec2 vUv;
vec3 s(float x, float y) { return texture2D(tInput, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 col = s(-1.0, 1.0) + s(0.0, 1.0) * 2.0 + s(1.0, 1.0)
           + s(-1.0, 0.0) * 2.0 + s(0.0, 0.0) * 4.0 + s(1.0, 0.0) * 2.0
           + s(-1.0, -1.0) + s(0.0, -1.0) * 2.0 + s(1.0, -1.0);
  gl_FragColor = vec4(col / 16.0 * uWeight, 1.0);
}
`;

const RAYS_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uLight;
uniform float uAspect;
uniform float uDensity;
uniform float uDecay;
uniform float uWeight;
uniform float uMaskRadius;
varying vec2 vUv;
#define SAMPLES 48
void main() {
  vec2 uv = vUv;
  vec2 delta = (uv - uLight) * uDensity / float(SAMPLES);
  float illum = 1.0;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < SAMPLES; i++) {
    uv -= delta;
    vec2 d = (uv - uLight) * vec2(uAspect, 1.0);
    float mask = exp(-dot(d, d) / (uMaskRadius * uMaskRadius));
    acc += texture2D(tInput, uv).rgb * mask * illum;
    illum *= uDecay;
  }
  gl_FragColor = vec4(acc * uWeight, 1.0);
}
`;

const STREAK_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = -7; i <= 7; i++) {
    float w = exp(-float(i * i) / 20.0);
    acc += texture2D(tInput, vUv + uStep * float(i)).rgb * w;
    wsum += w;
  }
  gl_FragColor = vec4(acc / wsum, 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tRays;
uniform sampler2D tStreak;
uniform vec2 uLight;
uniform float uLightVis;
uniform float uAspect;
uniform float uTime;
uniform float uExposure;
uniform float uBloom;
uniform float uRays;
uniform float uStreak;
uniform float uGhosts;
uniform float uGrain;
uniform float uAberration;
uniform float uVignette;
uniform float uFade;
uniform float uLens;
varying vec2 vUv;
#define sq(x) ((x) * (x))

const mat3 ACESInputMat = mat3(
  vec3(0.59719, 0.07600, 0.02840),
  vec3(0.35458, 0.90834, 0.13383),
  vec3(0.04823, 0.01566, 0.83777)
);
const mat3 ACESOutputMat = mat3(
  vec3(1.60475, -0.10208, -0.00327),
  vec3(-0.53108, 1.10813, -0.07276),
  vec3(-0.07367, -0.00605, 1.07602)
);
vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 acesFitted(vec3 c) {
  c = ACESInputMat * c;
  c = RRTAndODTFit(c);
  c = ACESOutputMat * c;
  return clamp(c, 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 ghost(vec2 uv, vec2 center, float radius, vec3 tint) {
  vec2 d = (uv - center) * vec2(uAspect, 1.0);
  float r = length(d) / radius;
  float disc = smoothstep(1.0, 0.7, r);
  float rim = smoothstep(1.0, 0.9, r) - smoothstep(0.9, 0.75, r);
  return tint * (disc * 0.3 + rim * 0.7);
}

void main() {
  vec2 uv = vUv;
  vec2 dc = uv - 0.5;
  float r2 = dot(dc, dc);
  vec2 off = dc * r2 * uAberration;
  vec3 col = vec3(
    texture2D(tScene, uv - off).r,
    texture2D(tScene, uv).g,
    texture2D(tScene, uv + off).b
  );
  // Resolve small glints before tone mapping. Without this filter the
  // rotating trim can sparkle a pixel at a time on standard-DPI screens.
  if (uLens > 0.) {
    vec2 delta = vec2(.43,.31) / vec2(textureSize(tScene,0));
    vec2 perp = vec2(-delta.x,delta.y);
    vec3 glints = texture2D(tScene,uv+delta).rgb + texture2D(tScene,uv-delta).rgb
      + texture2D(tScene,uv+perp).rgb + texture2D(tScene,uv-perp).rgb;
    col = mix(col,.25*glints,uLens);
  }

  vec3 bloom = vec3(
    texture2D(tBloom, uv - off * 2.0).r,
    texture2D(tBloom, uv).g,
    texture2D(tBloom, uv + off * 2.0).b
  );
  col += bloom * uBloom;
  col += texture2D(tRays, uv).rgb * uRays * vec3(1.0, 0.76, 0.52);
  col += texture2D(tStreak, uv).rgb * uStreak * vec3(0.92, 0.94, 1.1);

  // lens ghosts mirrored through the frame centre + a chromatic halo
  vec2 axis = vec2(0.5) - uLight;
  vec3 g = vec3(0.0);
  g += ghost(uv, uLight + axis * 0.42, 0.022, vec3(0.3, 0.55, 1.0));
  g += ghost(uv, uLight + axis * 0.86, 0.05, vec3(1.0, 0.58, 0.28)) * 0.6;
  g += ghost(uv, uLight + axis * 1.34, 0.016, vec3(0.55, 1.0, 0.6));
  g += ghost(uv, uLight + axis * 1.72, 0.095, vec3(0.6, 0.35, 1.0)) * 0.45;
  vec2 hd = (uv - uLight) * vec2(uAspect, 1.0);
  float hr = length(hd);
  vec3 halo = vec3(
    exp(-sq((hr - 0.220) / 0.014)),
    exp(-sq((hr - 0.229) / 0.014)),
    exp(-sq((hr - 0.238) / 0.014))
  );
  g += halo * 0.12 * smoothstep(-0.05, 0.25, hd.x);
  col += g * 0.3 * uGhosts * uLightVis;

  col *= uExposure * uFade;
  col = acesFitted(col);
  col = toSRGB(col);

  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col * vec3(0.93, 0.98, 1.07), col * vec3(1.04, 1.0, 0.95), smoothstep(0.12, 0.7, l));

  float vig = smoothstep(1.25, 0.3, length(dc * vec2(1.0, 0.85)) * 1.55);
  col *= mix(1.0 - uVignette, 1.0, vig);

  float n = hash12(gl_FragCoord.xy + fract(uTime * 13.7) * 431.0) + hash12(gl_FragCoord.xy * 1.31 + fract(uTime * 7.3) * 197.0) - 1.0;
  col += n * uGrain * (1.0 - l * 0.6);

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

interface CinematicSettings {
  exposure: number;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  rays: number;
  streak: number;
  ghosts: number;
  grain: number;
  aberration: number;
  vignette: number;
}

const MIPS = 6;

const rt = () =>
  new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    stencilBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });

const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, blending: THREE.Blending = THREE.NoBlending) =>
  new THREE.ShaderMaterial({ uniforms, vertexShader: CINEMATICPASS_VERT, fragmentShader, depthTest: false, depthWrite: false, blending });

/**
 * The camera, in HDR: soft-knee mip-chain bloom, light shafts from the loom
 * core, an anamorphic streak, lens ghosts, chromatic aberration, ACES, a
 * split-tone grade, vignette and film grain. Outputs display-ready sRGB.
 */
class CinematicPass extends Pass {
  readonly lightUv = new THREE.Vector2(0.5, 0.5);
  lightVisibility = 1;
  fade = 1;
  time = 0;
  /** Multiplier for the anamorphic streak (it smears badly when the camera is rolled). */
  streakScale = 1;
  shafts = 1;
  lens = 0;
  weave = 0;
  settings: CinematicSettings;

  private readonly mips: THREE.WebGLRenderTarget[] = Array.from({ length: MIPS }, rt);
  private readonly rtRaysA = rt();
  private readonly rtRaysB = rt();
  private readonly rtStreakA = rt();
  private readonly rtStreakB = rt();
  private readonly prefilterMat: THREE.ShaderMaterial;
  private readonly downMat: THREE.ShaderMaterial;
  private readonly upMat: THREE.ShaderMaterial;
  private readonly raysMat: THREE.ShaderMaterial;
  private readonly streakMat: THREE.ShaderMaterial;
  private readonly compositeMat: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private aspect = 1;
  private size = new THREE.Vector2(1, 1);

  constructor(settings: CinematicSettings) {
    super();
    this.settings = settings;
    this.prefilterMat = mat(PREFILTER_FRAG, {
      tInput: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uThreshold: { value: 1 },
      uKnee: { value: 0.5 },
    });
    this.downMat = mat(DOWN_FRAG, { tInput: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.upMat = mat(
      UP_FRAG,
      { tInput: { value: null }, uTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 } },
      THREE.AdditiveBlending,
    );
    this.raysMat = mat(RAYS_FRAG, {
      tInput: { value: null },
      uLight: { value: this.lightUv },
      uAspect: { value: 1 },
      uDensity: { value: 0.95 },
      uDecay: { value: 0.958 },
      uWeight: { value: 0.05 },
      uMaskRadius: { value: 0.32 },
    });
    this.streakMat = mat(STREAK_FRAG, { tInput: { value: null }, uStep: { value: new THREE.Vector2() } });
    this.compositeMat = mat(COMPOSITE_FRAG, {
      tScene: { value: null },
      tBloom: { value: this.mips[0].texture },
      tRays: { value: this.rtRaysB.texture },
      tStreak: { value: this.rtStreakA.texture },
      uLight: { value: this.lightUv },
      uLightVis: { value: 1 },
      uAspect: { value: 1 },
      uTime: { value: 0 },
      uExposure: { value: 1 },
      uBloom: { value: 0.2 },
      uRays: { value: 1 },
      uStreak: { value: 1 },
      uGhosts: { value: 1 },
      uGrain: { value: 0.04 },
      uAberration: { value: 0.02 },
      uVignette: { value: 0.4 },
      uFade: { value: 1 },
      uLens: { value: 0 },
    });
  }

  prepare(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    const filters = [this.prefilterMat, this.downMat, this.upMat, this.raysMat, this.streakMat];
    const passes = compilePasses(renderer, camera, filters);
    renderer.setRenderTarget(null);
    return Promise.all([passes, compilePasses(renderer, camera, [this.compositeMat])]);
  }

  setSize(width: number, height: number): void {
    this.size.set(width, height);
    let w = width;
    let h = height;
    for (const m of this.mips) {
      w = Math.max(1, Math.round(w / 2));
      h = Math.max(1, Math.round(h / 2));
      m.setSize(w, h);
    }
    const qw = Math.max(1, Math.round(width / 4));
    const qh = Math.max(1, Math.round(height / 4));
    this.rtRaysA.setSize(qw, qh);
    this.rtRaysB.setSize(qw, qh);
    this.rtStreakA.setSize(qw, Math.max(1, Math.round(height / 6)));
    this.rtStreakB.setSize(qw, Math.max(1, Math.round(height / 6)));
    this.aspect = width / Math.max(1, height);
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const s = this.settings;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;

    // 1. bloom: prefilter → 13-tap downsample chain → tent upsample (additive)
    const pf = this.prefilterMat.uniforms;
    pf.tInput.value = readBuffer.texture;
    pf.uTexel.value.set(1 / this.size.x, 1 / this.size.y);
    // Once the machine leaves frame, let the fainter fibres carry the
    // bloom. Keep the higher threshold around the metal and the hot core.
    pf.uThreshold.value = s.bloomThreshold * lerp(1,.43,this.weave);
    pf.uKnee.value = Math.max(0.05, pf.uThreshold.value * 0.5);
    this.draw(renderer, this.prefilterMat, this.mips[0]);

    const dn = this.downMat.uniforms;
    for (let i = 1; i < MIPS; i++) {
      const src = this.mips[i - 1];
      dn.tInput.value = src.texture;
      dn.uTexel.value.set(1 / src.width, 1 / src.height);
      this.draw(renderer, this.downMat, this.mips[i]);
    }

    // 2. light shafts + anamorphic streak from the quarter-res prefiltered mip
    const ru = this.raysMat.uniforms;
    ru.uAspect.value = this.aspect;
    ru.tInput.value = this.mips[1].texture;
    ru.uDensity.value = 0.95;
    ru.uDecay.value = 0.958;
    ru.uWeight.value = 0.055;
    ru.uMaskRadius.value = 0.26;
    if (this.shafts) this.draw(renderer, this.raysMat, this.rtRaysA);
    ru.tInput.value = this.rtRaysA.texture;
    ru.uDensity.value = 0.22;
    ru.uDecay.value = 0.99;
    ru.uWeight.value = 1 / 36;
    ru.uMaskRadius.value = 10.0;
    if (this.shafts) this.draw(renderer, this.raysMat, this.rtRaysB);

    const su = this.streakMat.uniforms;
    const texel = 1 / this.rtStreakA.width;
    su.tInput.value = this.mips[1].texture;
    su.uStep.value.set(texel * 1.5, 0);
    if (this.streakScale) this.draw(renderer, this.streakMat, this.rtStreakA);
    su.tInput.value = this.rtStreakA.texture;
    su.uStep.value.set(texel * 6, 0);
    if (this.streakScale) this.draw(renderer, this.streakMat, this.rtStreakB);
    su.tInput.value = this.rtStreakB.texture;
    su.uStep.value.set(texel * 20, 0);
    if (this.streakScale) this.draw(renderer, this.streakMat, this.rtStreakA);

    // upsample after the rays/streak have read the clean mip 1
    const up = this.upMat.uniforms;
    up.uWeight.value = s.bloomRadius;
    for (let i = MIPS - 1; i > 0; i--) {
      const src = this.mips[i];
      up.tInput.value = src.texture;
      up.uTexel.value.set(1 / src.width, 1 / src.height);
      this.draw(renderer, this.upMat, this.mips[i - 1]);
    }

    // 3. composite + grade
    const cu = this.compositeMat.uniforms;
    cu.tScene.value = readBuffer.texture;
    cu.uLightVis.value = this.lightVisibility;
    cu.uAspect.value = this.aspect;
    cu.uTime.value = this.time;
    cu.uExposure.value = s.exposure;
    cu.uBloom.value = s.bloomStrength * (1 + .51*this.weave);
    cu.uRays.value = s.rays * this.shafts;
    cu.uStreak.value = s.streak * this.streakScale;
    cu.uGhosts.value = s.ghosts;
    cu.uGrain.value = s.grain;
    cu.uAberration.value = s.aberration;
    cu.uVignette.value = s.vignette;
    cu.uFade.value = this.fade;
    cu.uLens.value = this.lens;
    this.draw(renderer, this.compositeMat, this.renderToScreen ? null : writeBuffer);

    renderer.autoClear = autoClear;
  }

  dispose(): void {
    [...this.mips, this.rtRaysA, this.rtRaysB, this.rtStreakA, this.rtStreakB].forEach((t) => t.dispose());
    [this.prefilterMat, this.downMat, this.upMat, this.raysMat, this.streakMat, this.compositeMat].forEach((m) => m.dispose());
    this.quad.dispose();
  }
}

// ----------------------------------------------------------------------------
// TemporalLoom
// ----------------------------------------------------------------------------

interface LoomSettings {
  exposure: number;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  rays: number;
  streak: number;
  ghosts: number;
  grain: number;
  aberration: number;
  vignette: number;
  aperture: number;
  threadIntensity: number;
  threadWidth: number;
  sparkIntensity: number;
  chaos: number;
  flow: number;
  spin: number;
  coreIntensity: number;
  hueShift: number;
  dust: number;
  embers: number;
  autoCamera: boolean;
}

const DEFAULT_SETTINGS: LoomSettings = {
  exposure: 1.0,
  bloomStrength: 0.2,
  bloomRadius: 0.85,
  bloomThreshold: 1.5,
  rays: 0.42,
  streak: 0.4,
  ghosts: 0.6,
  grain: 0.04,
  aberration: 0.012,
  vignette: 0.42,
  aperture: 0.0032,
  threadIntensity: 1.0,
  threadWidth: 1.0,
  sparkIntensity: 1.6,
  chaos: 1.0,
  flow: 1.0,
  spin: 1.0,
  coreIntensity: 1.0,
  hueShift: 0,
  dust: 1.0,
  embers: 1.0,
  autoCamera: true,
};

interface LoomStats {
  fps: number;
  dpr: number;
  quality: QualityName;
  threads: number;
}

const INTRO = { fadeIn: 1.4, revealStart: 0.25, mouthAt: 2.9, flangeAt: 3.45, endAt: 4.6, settle: 6.0 };
const ZERO2 = new THREE.Vector2();

/** Where the fuse front is at intro time t. */
function revealFront(t: number): number {
  if (t < INTRO.revealStart) return X_START - 2;
  if (t < INTRO.mouthAt) return lerp(X_START - 2, X_MOUTH, easeInOutSine((t - INTRO.revealStart) / (INTRO.mouthAt - INTRO.revealStart)));
  if (t < INTRO.flangeAt) return lerp(X_MOUTH, X_FLANGE, (t - INTRO.mouthAt) / (INTRO.flangeAt - INTRO.mouthAt));
  if (t < INTRO.endAt) return lerp(X_FLANGE, X_END + 2, easeInOutSine((t - INTRO.flangeAt) / (INTRO.endAt - INTRO.flangeAt)));
  return 1000;
}

function igniteAt(t: number): number {
  const on = smoothstep(INTRO.mouthAt - 0.2, INTRO.flangeAt, t);
  const flash = Math.exp(-Math.pow((t - INTRO.flangeAt - 0.15) / 0.35, 2)) * 0.9;
  return on + flash;
}

export class LoomEngine {
  readonly settings: LoomSettings;
  readonly stats: LoomStats;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  private readonly container: HTMLElement;
  private readonly profile: QualityProfile;
  private readonly shared: SharedUniforms = createShared();
  private readonly composer: EffectComposer;
  private readonly cinematic: CinematicPass;
  private readonly field: ThreadField;
  private readonly ribbons: ThreadRibbons;
  private readonly sparks: ThreadSparks;
  private readonly structure: LoomStructure;
  private readonly core: LoomCore;
  private readonly stars: Stars;
  private readonly dust: Dust;
  private readonly embers: Embers;
  private nebula?: Awaited<ReturnType<typeof bakeNebula>>;
  private readonly storm?: ReturnType<typeof makeStorm>;
  private readonly palette: THREE.DataTexture;
  private readonly raycaster = new THREE.Raycaster();
  private readonly resizeObserver: ResizeObserver;

  private raf = 0;
  private running = false;
  private time = 0;
  private introTime = 5.8;
  private last = 0;
  private dpr = 1;
  private width = 1;
  private height = 1;
  private surgeAt = -100;
  private readonly endpoints: HTMLElement[];
  private readonly portNdc = Array.from({length: 4}, () => new THREE.Vector2());
  private readonly weights = new THREE.Vector4(1, 1, 1, 1);
  private readonly portRay = new THREE.Vector3();
  private zoom = 1;
  private travel = 0;
  private destination = -1;
  private readonly track?: HTMLElement;
  private readonly stops: HTMLElement[];
  private cursor = 0;
  private lastCursor = -1;
  private restingTime = 0;
  private restingMix = 0;
  private stopHover = -1;

  private readonly pointer = {
    ndc: new THREE.Vector2(0, 0),
    smooth: new THREE.Vector2(0, 0),
    parallax: new THREE.Vector2(0, 0),
    inside: false,
    lastMove: -10,
    force: 0,
    downAt: new THREE.Vector2(),
    downTime: 0,
  };
  private readonly perf = { ema: 1 / 60, frames: 0, fpsAcc: 0, fpsFrames: 0, lastAdapt: 0, ceiling: Infinity };

  constructor(container: HTMLElement, endpoints: HTMLElement[], opts: {
    quality?: QualityName; settings?: Partial<LoomSettings>;
    track?: HTMLElement;
  } = {}) {
    this.container = container;
    this.endpoints = endpoints;
    this.track = opts.track;
    this.stops = Array.from(this.track?.querySelectorAll<HTMLElement>('.point') ?? []);
    const quality = opts.quality ?? 'high';
    this.profile = endpoints.length ? QUALITY[quality] : {
      ...QUALITY[quality], threads: quality === 'low' ? 840 : 1460,
      heroes: quality === 'low' ? 145 : 260, samples: quality === 'low' ? 240 : 348, msaa: 2,
    };
    this.settings = { ...DEFAULT_SETTINGS, ...opts.settings };

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (!this.renderer.extensions.has('EXT_color_buffer_float')) {
      this.renderer.dispose();
      throw new Error('The timeline needs floating point render targets');
    }
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 1);
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.classList.add('loom-canvas');

    this.width = Math.max(1, container.clientWidth);
    this.height = Math.max(1, container.clientHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, this.profile.maxDpr);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);

    this.camera = new THREE.PerspectiveCamera(33, this.width / this.height, 0.1, 400);

    // --- world
    this.palette = createPaletteTexture();
    this.field = new ThreadField(
      this.renderer,
      { count: this.profile.threads, heroes: this.profile.heroes, samples: this.profile.samples },
      this.shared,
    );
    this.ribbons = new ThreadRibbons(this.field, this.shared, this.palette);
    this.field.uniforms.uUnbound.value = endpoints.length === 0;
    this.sparks = new ThreadSparks(this.field, this.profile.sparks, this.shared, this.palette);
    this.structure = new LoomStructure(!!this.track);
    this.core = new LoomCore(this.shared, !!this.track);
    this.stars = new Stars(this.profile.stars * (this.track ? 5 : 1), this.shared);
    this.dust = new Dust(this.profile.dust, this.shared);
    this.embers = new Embers(this.profile.embers, this.shared);

    const hemi = new THREE.HemisphereLight(0x5b4a9e, 0x24120a, 0.55);
    const rim = new THREE.DirectionalLight(0x8f7bff, 0.9);
    rim.position.set(-6, 5, -8);
    const plumeFill = new THREE.DirectionalLight(0xff8a5a, 0.55);
    plumeFill.position.set(-8, 1, 5);
    const coolFill = new THREE.DirectionalLight(0x6fb6ff, 0.35);
    coolFill.position.set(8, -3, 4);
    if (this.track) {
      const key = new THREE.DirectionalLight(0xffdfab, 4.3);
      key.position.set(4, 6, 3);
      rim.color.set(0x84c8dc);
      rim.intensity = 4.2;
      coolFill.intensity = 1.9;
      this.storm = makeStorm(X_MOUTH, this.shared.uTime, this.field.uniforms.uWeave);
      this.scene.add(key, this.storm.mesh);
    }

    this.scene.add(
      hemi,
      rim,
      plumeFill,
      coolFill,
      this.stars.points,
      this.structure.group,
      this.core.group,
      this.ribbons.mesh,
      this.sparks.points,
      this.dust.points,
      this.embers.points,
    );

    // --- post
    // high-DPR screens already resolve the thin lattice well; 2× MSAA saves a lot of bandwidth there
    const target = new THREE.WebGLRenderTarget(this.width * this.dpr, this.height * this.dpr, {
      type: THREE.HalfFloatType,
      samples: this.dpr >= 1.75 ? Math.min(2, this.profile.msaa) : this.profile.msaa,
    });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.cinematic = new CinematicPass(this.settings);
    this.composer.addPass(this.cinematic);
    this.composer.setPixelRatio(this.dpr);
    this.composer.setSize(this.width, this.height);

    this.stats = { fps: 60, dpr: this.dpr, quality, threads: this.field.count };

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => {
      // A drawing-buffer resize clears the previous frame. Repaint in
      // this same callback even when the animation loop is suspended.
      if (this.resize() && this.nebula && !document.hidden && !container.closest('.inside')) this.still();
    });
    this.resizeObserver.observe(container);
    if (endpoints.length) this.resizeObserver.observe(endpoints[0].parentElement!);
    this.track?.addEventListener('scroll', this.onScroll, {passive:true});
    this.resize();
    this.updateCamera(0, 0);
  }

  // ------------------------------------------------------------------ public API

  // Ask the driver to link the simulation, scene and bloom in parallel.
  // The final composite is the only pass that draws directly to the screen.
  async prepare() {
    const sky = bakeNebula(this.renderer, this.stats.quality === 'low' ? 512 : 1024, !!this.track);
    this.renderer.setRenderTarget(this.composer.readBuffer);
    try {
      const passes = Promise.all([
        this.field.prepare(this.renderer),
        this.cinematic.prepare(this.renderer, this.camera),
      ]);
      this.nebula = await sky;
      this.scene.background = this.nebula.background;
      this.scene.environment = this.nebula.environment;
      this.scene.environmentIntensity = 1.1;
      this.renderer.setRenderTarget(this.composer.readBuffer);
      await Promise.all([passes, compilePrograms(this.renderer, this.scene, this.camera)]);
    } finally {
      this.renderer.setRenderTarget(null);
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const raw = Math.max(0, (now - this.last) / 1000);
      this.last = now;
      // Skip duplicate frames when the playback clock hasn't advanced.
      if (this.cursor > 0 && this.cursor < 1 && this.cursor === this.lastCursor) return;
      this.measure(raw);
      this.frame(Math.min(0.05, raw));
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /** Send a pulse of energy down every timeline. */
  surge(): void {
    this.surgeAt = this.time;
  }

  select(index: number, target?: HTMLElement): void {
    if (this.track) {
      this.stopHover = target ? this.stops.indexOf(target) : -1;
      return;
    }
    this.destination = index;
  }

  weave(progress: number): void {
    // The last stretch reveals the dates and lets the completed cable
    // breathe. Its idle phase never advances the time in the machine.
    this.cursor = clamp01(progress / .86);
    this.restingMix = smoothstep(.86, 1, progress);
  }

  private onScroll = () => {
    this.measureStops();
    if (!this.running && !document.hidden && !this.container.parentElement?.querySelector('dialog[open]')) this.still();
  }

  private measureStops(): void {
    if (!this.track) return;
    const box = this.track.closest('.work-view')!.getBoundingClientRect();
    this.field.uniforms.uViewport.value.set(this.width, this.height);
    this.stops.forEach((stop,i) => {
      const p = stop.getBoundingClientRect();
      this.field.uniforms.uStops.value[i].set(
        (p.left+p.width/2-box.left)/this.width, .5-(p.top+p.height/2-box.top)/this.height,
        Number(stop.closest('li')?.dataset.branch)
      );
    });
  }

  enter(entering: boolean): void {
    if (entering) this.surge();
    this.travel = entering ? 1 : 0;
  }

  still(): void {
    if (!this.travel) this.zoom = 1;
    this.frame(0);
  }

  dispose(): void {
    this.stop();
    this.track?.removeEventListener('scroll', this.onScroll);
    this.unbindEvents();
    this.resizeObserver.disconnect();
    this.field.dispose();
    this.ribbons.dispose();
    this.sparks.dispose();
    this.structure.dispose();
    this.core.dispose();
    this.cinematic.dispose();
    this.composer.dispose();
    this.nebula?.dispose();
    this.storm?.dispose();
    this.palette.dispose();
    for (const p of [this.stars.points, this.dust.points, this.embers.points]) {
      p.geometry.dispose();
      p.material.dispose();
    }
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ------------------------------------------------------------------ frame

  private frame(dt: number): void {
    const s = this.settings;
    const weave = this.cursor;
    const arrived = weave === 1;
    const travelling = weave > 0 && !arrived;
    // The two endpoints breathe in real time. In between, sample the
    // simulation from the playback clock, including its rotation and pulse.
    if (travelling) dt = 0;
    const machineDt = arrived ? 0 : dt;
    this.lastCursor = weave;
    this.time += machineDt;
    this.introTime += machineDt;
    if (arrived) this.restingTime += dt;
    const drift = 1.7*Math.sin(.33*this.restingTime) + .36*Math.sin(.61*this.restingTime);
    const t = this.time + weave*7 + this.restingMix*drift;
    const it = this.introTime;
    this.field.uniforms.uWeave.value = weave;
    this.structure.group.visible = this.core.group.visible = !arrived;
    this.embers.points.visible = !arrived;
    this.ribbons.mesh.geometry.instanceCount = arrived ? BRAID_THREADS : this.field.count;
    const selected = this.field.uniforms.uHighlight.value;
    const node = this.field.uniforms.uStops.value[this.stopHover];
    if (node) selected.x = node.x;
    selected.y = lerp(selected.y, node ? 1 : 0, dt ? damp(8,dt) : 1);
    if (this.storm) this.scene.backgroundIntensity = lerp(.095, .46, smoothstep(.14,.62,weave));

    // --- intro timeline + surge
    if (this.track && !weave && t - this.surgeAt > 9.5 && t > 1.2) this.surge();
    // Continue any pulse already in flight when playback starts.
    const surgeAge = travelling && this.time - this.surgeAt > 4.5 ? weave*6.4 : t - this.surgeAt;
    const surgeFront = X_START + surgeAge * 9.5;
    const flare =
      Math.exp(-Math.pow((surgeFront - X_MOUTH - 1.5) / 2.4, 2)) * (surgeAge < 5 ? 1 : 0) +
      Math.exp(-Math.pow((it - INTRO.flangeAt - 0.1) / 0.45, 2)) * 0.6;
    const ignite = igniteAt(it);

    const sh = this.shared;
    sh.uTime.value = t;
    sh.uFlow.value = s.flow;
    sh.uReveal.value = revealFront(it);
    sh.uSurge.value = Math.min(surgeAge, 100);
    sh.uIgnite.value = ignite;
    sh.uHueShift.value = s.hueShift;
    sh.uAperture.value = s.aperture;

    // --- pointer → ray in world space
    const p = this.pointer;
    const idle = t - p.lastMove;
    const targetForce = p.inside ? (idle < 1.4 ? 1 : 0.45) : 0;
    p.force += (targetForce - p.force) * damp(targetForce > p.force ? 6 : 2.2, machineDt);
    p.smooth.lerp(p.ndc, damp(10, machineDt));
    p.parallax.lerp(p.inside ? p.ndc : ZERO2, damp(1.6, machineDt));

    this.updateCamera(t, dt);
    this.storm?.update(this.camera.position);

    this.raycaster.setFromCamera(p.smooth, this.camera);
    const fu = this.field.uniforms;
    fu.uRayOrigin.value.copy(this.raycaster.ray.origin);
    fu.uRayDir.value.copy(this.raycaster.ray.direction);
    fu.uPointer.value = p.force;
    fu.uChaos.value = s.chaos;
    fu.uSpin.value = t * 0.16 * s.spin * s.flow;

    // --- GPU: evaluate every timeline
    this.field.compute(this.renderer);

    // --- per-system uniforms
    this.ribbons.uniforms.uIntensity.value = s.threadIntensity;
    this.ribbons.uniforms.uWidth.value = s.threadWidth;
    this.sparks.uniforms.uIntensity.value = s.sparkIntensity;
    this.dust.uniforms.uIntensity.value = s.dust;
    this.embers.uniforms.uIntensity.value = s.embers * (1 + flare * 1.5);
    this.embers.uniforms.uBurst.value = flare;
    if (!arrived) this.structure.update(t, Math.max(0.03, ignite) * (1 + flare * 0.6), s.spin);
    const rolled = this.width / this.height < .96;
    this.core.update(ignite, s.coreIntensity, this.endpoints.length ? flare : flare*.34, t, rolled ? 0.25 : 1);

    // --- post
    this.updateLightScreenPosition();
    this.cinematic.time = t;
    this.cinematic.weave = smoothstep(.37,.86,weave);
    this.cinematic.streakScale = (rolled ? 0.2 : 1) * (1-weave);
    this.cinematic.shafts = 1 - smoothstep(.34,.76,weave);
    this.cinematic.lens = this.track ? .62*this.cinematic.shafts/this.dpr : 0;
    this.cinematic.fade = smoothstep(0, INTRO.fadeIn, it) * 0.85 + 0.15 * Math.min(1, it * 4);

    this.composer.render(dt);
  }

  private updateCamera(t: number, dt: number): void {
    this.rigCamera(t, dt);
    this.camera.updateMatrixWorld();
    if (this.track) {
      this.shared.uFocus.value = lerp(this.camera.position.distanceTo(this.core.corePosition),this.camera.position.z,smoothstep(.32,.94,this.cursor));
      return;
    }
    // Intersect each screen-space pin's viewing ray with the loom's z=0
    // plane. Pins stay attached during camera drift and after a rotation.
    const eye = this.camera.position;
    const focus = this.ribbons.uniforms.uBranch.value;
    this.portNdc.forEach((pin, i) => {
      const ray = this.portRay.set(pin.x, pin.y, 0).unproject(this.camera).sub(eye);
      this.field.uniforms.uPins.value[i].copy(eye).addScaledVector(ray, -eye.z / ray.z);
      const bend = this.field.uniforms.uBends.value[i];
      if (this.camera.aspect < .96) {
        ray.set(pin.x - .42 - .19*i, pin.y, 0).unproject(this.camera).sub(eye);
        bend.copy(eye).addScaledVector(ray, -eye.z / ray.z).setZ(1);
      } else bend.z = 0;
      const value = this.destination < 0 ? 1 : this.destination === i ? 2.4 : .16;
      this.weights.setComponent(i, value);
    });
    focus.lerp(this.weights, dt === 0 ? 1 : damp(7, dt));
    this.shared.uFocus.value = this.camera.position.distanceTo(this.core.corePosition);
  }

  /** Cinematic rig: intro dolly, slow drift and pointer parallax around the loom. */
  private rigCamera(t: number, dt: number): void {
    const aspect = this.width / this.height;
    if (this.track) {
      // One travelling shot. Orbit the output collar, run alongside the
      // outgoing fibres, then face the braid squarely at its measured size.
      const par = this.pointer.parallax;
      const p = this.cursor;
      const pan = smoothstep(.12,1,p);
      const turn = smoothstep(.19,.93,p);
      const approach = Math.sin(Math.PI*smoothstep(0,.91,p));
      const close = Math.max(13.6, 22.7 / aspect);
      const far = TRACK_WIDTH / (2*aspect*Math.tan(THREE.MathUtils.degToRad(this.camera.fov*.5)));
      const drift = 1-smoothstep(0,.26,p);
      const wide = 1-smoothstep(0,.39,p);
      const landscape = smoothstep(.51,1.3,aspect);
      const span = lerp(16,25,landscape);
      const yaw = THREE.MathUtils.degToRad(28*(1-turn)-17*wide + (Math.sin(t*.16)*3 + par.x*5)*drift + approach*10);
      const pitch = THREE.MathUtils.degToRad(8*(1-turn)-5*wide + (Math.sin(t*.13)*2 + par.y*3)*drift - approach*6);
      const radius = lerp(lerp(close,far,pan)*(1-.48*approach), Math.max(17.4,far*span/TRACK_WIDTH),wide);
      const tx = lerp(lerp(aspect < .9 ? 1.17 : .48,TRACK_LEFT+TRACK_WIDTH/2,pan),lerp(-1.85,-3.2,landscape),wide);
      const ty = lerp(aspect < .9 ? .085 : .045,0,pan)*radius*.592;
      this.camera.position.set(tx + Math.sin(yaw)*Math.cos(pitch)*radius,
        Math.sin(pitch)*radius-ty, Math.cos(yaw)*Math.cos(pitch)*radius);
      this.camera.lookAt(tx,-ty,0);
      const roll = lerp((aspect < .9 ? 29 : 5)*(1-pan)-approach*7,lerp(24,-2,landscape),wide);
      this.camera.rotateZ(THREE.MathUtils.degToRad(roll));
      return;
    }
    const portrait = aspect < .96;
    this.camera.up.set(portrait ? -.84 : 0, portrait ? -.54 : 1, 0);
    const fit = portrait ? 1.72 : clamp(1.76 / aspect, .91, 1.82);
    this.zoom += ((1 - this.travel * .32) - this.zoom) * damp(3.5, dt);
    const radius = 18.6 * fit * this.zoom;
    const par = this.pointer.parallax;
    const yaw = THREE.MathUtils.degToRad(13 + Math.sin(t * .061) * 2 + par.x * 3);
    const pitch = THREE.MathUtils.degToRad(6 + Math.sin(t * .041) * 1.4 + par.y * 2.5);
    const tx = portrait ? X_FLANGE : 1.06 * aspect;
    this.camera.position.set(tx + Math.sin(yaw) * radius, Math.sin(pitch) * radius, Math.cos(yaw) * Math.cos(pitch) * radius);
    this.camera.lookAt(tx + par.x * .18, par.y * .12, 0);
  }

  private updateLightScreenPosition(): void {
    const v = this.core.corePosition.clone().project(this.camera);
    this.cinematic.lightUv.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
    const inFront = v.z < 1 ? 1 : 0;
    const edge =
      smoothstep(-0.1, 0.12, this.cinematic.lightUv.x) *
      smoothstep(1.1, 0.88, this.cinematic.lightUv.x) *
      smoothstep(-0.1, 0.12, this.cinematic.lightUv.y) *
      smoothstep(1.1, 0.88, this.cinematic.lightUv.y);
    this.cinematic.lightVisibility = inFront * edge * Math.min(1.5, this.shared.uIgnite.value);
  }

  /**
   * Frame-time bookkeeping + adaptive resolution. Frames from a hidden or
   * throttled page (long gaps) are ignored so a background tab never
   * downgrades the image; the resolution steps back up once there is headroom.
   */
  private measure(raw: number): void {
    const pf = this.perf;
    pf.fpsAcc += raw;
    pf.fpsFrames++;
    if (pf.fpsAcc > 0.5) {
      this.stats.fps = Math.round(pf.fpsFrames / pf.fpsAcc);
      pf.fpsAcc = 0;
      pf.fpsFrames = 0;
    }
    if (document.visibilityState !== 'visible' || raw > 0.1 || raw <= 0) {
      pf.frames = 0;
      return;
    }
    pf.ema += (raw - pf.ema) * 0.05;
    pf.frames++;
    if (this.introTime < 3 || pf.frames < 90 || this.time - pf.lastAdapt < 3) return;
    const maxDpr = Math.min(window.devicePixelRatio || 1, this.profile.maxDpr, pf.ceiling);
    if (pf.ema > 1 / 45 && this.dpr > 0.75) {
      pf.ceiling = this.dpr - 0.25; // never climb back to a level that was too slow
      this.dpr = Math.max(0.75, this.dpr - 0.25);
    } else if (pf.ema < 1 / 58 && this.dpr < maxDpr && this.time - pf.lastAdapt > 8) {
      this.dpr = Math.min(maxDpr, this.dpr + 0.25);
    } else {
      return;
    }
    pf.lastAdapt = this.time;
    pf.frames = 0;
    this.applyPixelRatio();
  }

  // ------------------------------------------------------------------ sizing

  private resize(): boolean {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const resized = width !== this.width || height !== this.height;
    this.width = width;
    this.height = height;
    const rect = this.container.getBoundingClientRect();
    let moved = false;
    this.endpoints.forEach((el, i) => {
      const pin = el.getBoundingClientRect();
      const x = 2*(pin.left + pin.width/2 - rect.left)/width - 1;
      const y = 1 - 2*(pin.top + pin.height/2 - rect.top)/height;
      moved ||= x !== this.portNdc[i].x || y !== this.portNdc[i].y;
      this.portNdc[i].set(x, y);
    });
    const portrait = width / height < .96;
    if (this.track) {
      this.measureStops();
      this.camera.aspect = width/height;
      this.camera.updateProjectionMatrix();
    } else {
      this.camera.setViewOffset(width, height, portrait ? width*.19 : 0, height*(portrait ? .045 : -.063), width, height);
    }
    if (resized) this.applyPixelRatio();
    else {
      this.shared.uPixelRatio.value = this.dpr;
      this.shared.uResolution.value.set(width * this.dpr, height * this.dpr);
    }
    return resized || moved;
  }

  private applyPixelRatio(): void {
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(this.dpr);
    this.composer.setSize(this.width, this.height);
    this.shared.uPixelRatio.value = this.dpr;
    this.shared.uResolution.value.set(this.width * this.dpr, this.height * this.dpr);
    this.stats.dpr = this.dpr;
  }

  // ------------------------------------------------------------------ input

  private onPointerMove = (e: PointerEvent) => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.pointer.inside = true;
    this.pointer.lastMove = this.time;
  };

  private onPointerLeave = () => {
    this.pointer.inside = false;
  };

  private onPointerDown = (e: PointerEvent) => {
    this.pointer.downAt.set(e.clientX, e.clientY);
    this.pointer.downTime = performance.now();
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.cursor > 0) return;
    const moved = Math.hypot(e.clientX - this.pointer.downAt.x, e.clientY - this.pointer.downAt.y);
    if (moved < 6 && performance.now() - this.pointer.downTime < 400) this.surge();
  };

  private bindEvents(): void {
    const el = this.renderer.domElement;
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerleave', this.onPointerLeave);
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointerup', this.onPointerUp);
  }

  private unbindEvents(): void {
    const el = this.renderer.domElement;
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerleave', this.onPointerLeave);
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointerup', this.onPointerUp);
  }
}
