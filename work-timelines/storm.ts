import * as THREE from 'three'

// Sample two independent noise fields with one filtered lookup. Seeded so
// scroll, reverse and the static fallback all travel through the same storm.
function noiseMap() {
  const pixels = new Uint8Array(256 * 256 * 2)
  let seed = 23671
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    pixels[i] = seed >>> 24
  }
  const map = new THREE.DataTexture(pixels, 256, 256, THREE.RGFormat)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

const vertexShader = /* glsl */ `
varying vec2 vPoint;
void main() {
  vPoint = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
}
`

const fragmentShader = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
uniform float uWeave;
varying vec2 vPoint;

vec2 noiseAt(vec2 p) {
  vec2 q = fract(p);
  return texture2D(uNoise, (floor(p) + q*q*(3.-2.*q) + .5)/256.).rg - .5;
}
vec2 turbulence(vec2 p) {
  mat2 rot = mat2(1.58,1.29,-1.29,1.58);
  vec2 f = vec2(0.);
  float strength = 1.;
  for (int i=0; i<6; i++) {
    f += strength * noiseAt(p);
    p = rot*p + vec2(16.4,51.2);
    strength *= .535;
  }
  return f;
}
float cloud(vec2 p, vec2 extent) {
  vec2 q = p/extent;
  return exp(-dot(q,q));
}
void main() {
  vec2 p = vPoint;
  float t = uTime*.085;
  vec2 flow = vec2(p.x - t, p.y + .82*sin(.55*p.x-t*.42));
  vec2 w = turbulence(flow*.39 + vec2(37.,19.));
  vec2 n = turbulence(flow*vec2(.57,.84) + w*1.83 + vec2(3.6,t*.65));
  vec2 curl = turbulence(flow*vec2(.76,2.1) + w*2.1 + n*1.51);
  float folds = .16 + .84*smoothstep(-.32,.55,.63*w.x + n.x + curl.y*.4);
  float ridges = pow(max(0.,1.-abs(n.y+curl.x*.45)*1.58),4.);
  float billows = folds*(.58 + .84*curl.y + .45*ridges);
  vec2 eddy = p + w*1.42 + n*.78;

  // A cold shelf extends well past the intake. The offset below the
  // machine separates the silhouette of the exit drum from deep space.
  vec3 color = vec3(.006,.018,.052) * cloud(p,vec2(17.,8.));
  color += vec3(.022,.113,.26)*(.17+billows) * cloud(eddy-vec2(3.,-1.3),vec2(9.6,4.4));
  color += vec3(.034,.18,.29)*folds*cloud(eddy-vec2(6.,1.4),vec2(6.6,1.8));
  vec2 bank = eddy - vec2(-12.,.68*sin(p.x*.53));
  float vapor = cloud(bank,vec2(7.1,4.8));
  vec3 violet = mix(vec3(.15,.032,.53),vec3(.047,.29,.79),smoothstep(-.6,.6,w.y-n.x));
  color += violet*vapor*(.39+billows*2.2);
  color += vec3(.52,.37,1.) * cloud(bank-vec2(-1.2,1.65),vec2(6.3,1.95))
         * (billows+.13)*(1.+1.8*ridges);

  // Fire blows back up the intake. The base is white hot, the torn
  // extremities are thin, rusty and translucent.
  vec2 jet = eddy + vec2(1.06+.32*p.y, -1.33);
  float plume = cloud(jet,vec2(1.87,3.76));
  float fire = plume*(.19 + folds*(.6+.56*curl.x+.53*ridges));
  color += vec3(2.2,.118,.008)*fire + vec3(2.9,.58,.03)*fire*fire;
  color += vec3(1.56,.48,.11)*cloud(p+vec2(.56,0.),vec2(1.14,1.86))*(.52+billows);
  color += vec3(.46,.082,.016)*cloud(eddy+vec2(3.,.12),vec2(2.92,2.46))*folds;

  float visibility = 1.-smoothstep(.125,.615,uWeave);
  float edge = (1.-smoothstep(16.,21.,abs(p.x)))*(1.-smoothstep(8.,12.,abs(p.y)));
  gl_FragColor = vec4(color*edge*visibility,1.);
}
`

export function makeStorm(mouth: number, uTime: THREE.IUniform<number>, uWeave: THREE.IUniform<number>) {
  const map = noiseMap()
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime, uWeave, uNoise: {value:map} },
    vertexShader, fragmentShader, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(42,24),material)
  mesh.position.z = -5.3
  mesh.renderOrder = -2
  return {
    mesh,
    // Project the furnace behind the actual mouth as the camera moves
    // past it. Leave a little parallax in the distant gas.
    update(eye: THREE.Vector3) {
      mesh.visible = uWeave.value < .615
      const depth = .78 * mesh.position.z / eye.z
      mesh.position.x = mouth + depth * (eye.x-mouth)
      mesh.position.y = depth * eye.y
    },
    dispose() {
      map.dispose()
      mesh.geometry.dispose()
      material.dispose()
    },
  }
}
