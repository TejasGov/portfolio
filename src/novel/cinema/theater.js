import * as THREE from 'three'
import { ShaderPass } from 'postprocessing'

// A pair of travelling curtains inside the baked proscenium. Keep the material
// coordinates fixed to the cloth as the track gathers it towards the wings.
export function makeCurtains(detail, uDraw) {
  const panel = new THREE.PlaneGeometry(1, 1, 224, 24)
  const cloth = new THREE.InstancedBufferGeometry().copy(panel)
  cloth.instanceCount = 2
  const curtains = new THREE.Mesh(cloth, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uDraw, uLeader: { value: 0 }, tVelvet: { value: detail } },
    vertexShader: /* glsl */ `
      uniform float uDraw;
      varying vec3 vCloth, vStage;
      void main() {
        float side = gl_InstanceID == 0 ? -1.0 : 1.0;
        float drop = 1.0 - uv.y;
        float travel = uDraw * (1.0 - uDraw);
        // The track leads the heavy hem. Let the folds fan out and sway below it.
        float hang = smoothstep(0.0, 1.0, drop) * (1.0 - uv.x);
        float x = 9.23 * (1.0 - uDraw * (1.0 - uv.x)) - travel * hang * 1.65;
        float a = uv.x * 87.965 + 0.95 * sin(uv.x * 24.0 + side) + 0.38 * sin(uv.x * 51.0)
          + drop * (1.24 * sin(uv.x * 19.0) + travel * 6.0 * sin(uv.x * 12.0 + uDraw * 5.0))
          + 0.46 * sin(drop * 4.0 + uv.x * 37.0);
        float fold = cos(a) + 0.24 * cos(a * 2.0 + 0.8);
        float y = 8.08 - drop * (8.01 + 0.026 * fold - travel * hang * 0.6);
        float z = 15.0 - (0.13 + 0.05 * drop) * fold - 0.065 * sin(uv.x * 27.0 + side + drop);
        vCloth = vec3(uv, a);
        vStage = vec3(side * x, y, z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vStage, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCloth, vStage;
      uniform sampler2D tVelvet;
      uniform float uLeader;
      void main() {
        float a = vCloth.z;
        float x = abs(vStage.x), y = vStage.y;
        float pile = texture2D(tVelvet, vCloth.xy * vec2(4.0, 3.4)).a;
        float face = smoothstep(-0.9, 1.2, cos(a) + 0.24 * cos(a * 2.0 + 0.8));
        float sheen = pow(max(0.0, cos(a - 0.62)), 6.0);
        // Under a pixel, the gathered pleats read as a single strip of fabric.
        float gathered = smoothstep(0.65, 3.1, fwidth(a));
        face = mix(face, 0.28, gathered);
        sheen *= 1.0 - gathered;
        float seam = smoothstep(0.0, 0.12, x);
        // Pools from the footlights widen as they climb the velvet.
        float dx = min(abs(x - 3.25), abs(x - 8.25)) / (0.74 + 0.25 * y);
        float foot = exp(-dx * dx - y * 0.36);
        float wash = 0.28 + 0.23 * sin(vCloth.y * 3.14) + 0.92 * foot;
        vec2 spot = vStage.xy - vec2(-2.4, 4.85);
        float beam = exp(-dot(spot, spot) * 0.067);
        wash += beam * (0.66 + uLeader * 1.35);
        vec3 velvet = vec3(0.51, 0.048, 0.082) * (0.18 + 0.82 * face)
          + vec3(0.17, 0.049, 0.048) * sheen + vec3(0.21, 0.08, 0.0) * face * foot;
        velvet += vec3(0.045, 0.061, 0.092) * beam * (0.22 + face);
        float hem = abs(vCloth.y - 0.032);
        float line = 1.0 - smoothstep(0.0, max(0.0018, fwidth(hem)), abs(hem - 0.004));
        velvet = mix(velvet, vec3(0.68, 0.36, 0.13) * (0.18 + 0.82 * face), line);
        gl_FragColor = vec4(velvet * wash * seam * (0.78 + 0.44 * pile), 1.0);
      }`,
  }))
  curtains.frustumCulled = false // positioned by the vertex shader
  curtains.visible = false
  return curtains
}

// Chapter Five. The three colours read from the picture are also the hall's area lights.
// Recover the local tint of the screen along a row (+X is screen left).
export const PIC_ROOM = 26
const SPILL = /* glsl */ `
  uniform float uScreening;
  uniform vec3 uPic[3];
  uniform vec2 uAfterglow;
  // Share a wave in metres between the carpet and the chair material. The centre
  // of the screen lights the room first. A wider violet tail follows the crest.
  vec3 reflectionAt(vec2 xz) {
    float p = uAfterglow.x;
    float x = xz.x;
    float bend = 1.5 * sin(0.49 * x + 5.4 * p) + 0.55 * sin(0.88 * x - 4.0 * p);
    float d = xz.y - (15.1 - 19.0 * p + 0.024 * x*x + bend * smoothstep(0.0, 0.4, p));
    float width = mix(0.68, 2.6, smoothstep(0.0, 0.45, p));
    float crest = exp(-d*d / (width*width));
    float tail = exp(-0.048 * (d - 2.7) * (d - 2.7));
    vec3 peach = mix(vec3(0.92, 0.17, 0.12), vec3(1.0, 0.5, 0.21), 0.5 + 0.5 * sin(0.58*x + p*6.0));
    return uAfterglow.y * exp(-0.011 * x*x) * (peach * crest + vec3(0.32, 0.1, 0.58) * tail);
  }
  vec3 spill(float x) {
    return mix(uPic[1], x > 0.0 ? uPic[0] : uPic[2], min(abs(x) / 6.0, 1.0)) / ${PIC_ROOM.toFixed(1)};
  }
`

// Material IDs and cove positions come from scripts/cinema/hall_build.py. Keep all these
// details on the actual surfaces so they move with the seat and respect the depth buffer.
export const SCREENING_LIGHT = /* glsl */ `
  ${SPILL}
  uniform float uDraw;
  vec3 auditorium(vec3 lit, float id, float detail) {
    float x = abs(vWorld.x);
    float y = vWorld.y;
    float z = vWorld.z;
    vec3 pixel = max(fwidth(vWorld), vec3(0.001));
    vec3 tint = spill(vWorld.x);
    if (id == 1.0) {
      // Carpet. The screen grazes the front of the stage, falling off towards the seats.
      float stage = smoothstep(5.0, 15.5, z);
      lit *= 0.45 + 0.31 * stage;
      lit += tint * vec3(0.12, 0.09, 0.08) * stage * stage;
      float foot = min(abs(x - 3.25), abs(x - 8.25));
      lit += vec3(0.3, 0.076, 0.03) * exp(-foot * foot * 0.45) * stage * stage * uDraw;
      if (x < 0.6 && z < 4.9) {
        // A pair of inset amber guides on the tread of each step. Soften subpixel strips.
        vec2 d = abs(vec2(x - 0.32, mod(4.9 - z + 0.36, 1.02) - 0.51));
        vec2 aa = pixel.xz;
        vec2 edge = 1.0 - smoothstep(vec2(0.042, 0.012) - aa, vec2(0.042, 0.012) + aa, d);
        float pool = exp(-length(d * vec2(11.0, 6.0)));
        lit += vec3(1.0, 0.55, 0.23) * (0.52 * edge.x * edge.y + 0.18 * pool);
      }
    } else if (id == 4.0) {
      // Light skims the velvet pleats, leaving their valleys in shadow.
      float fold = smoothstep(15.21, 15.47, z);
      lit += vec3(0.21, 0.027, 0.042) * (1.0 - 0.88 * fold)
        * (0.48 + tint) * (1.0 - smoothstep(7.5, 10.45, y)) * mix(1.0, detail, 0.35);
    } else if (id == 3.0 && y > 11.5) {
      lit += (vec3(0.042, 0.054, 0.084) + tint * 0.12) * smoothstep(-8.0, 13.0, z);
    }
    if (z > 15.1) {
      // Dim the practical strip while the feature plays and let it wash the masking.
      float cove = min(max(abs(y - 8.25), x - 9.55), max(abs(x - 9.55), y - 8.25));
      if (id == 0.0 && cove < 0.065 && z < 15.25) {
        float width = clamp(min(pixel.x, pixel.y), 0.005, 0.04);
        lit = vec3(0.72, 0.42, 0.21) * (1.0 - smoothstep(0.012 - width, 0.012 + width, cove));
      }
      lit += vec3(0.17, 0.071, 0.022) * exp(-cove * 5.0);
      if (y > 8.25) lit += (vec3(0.024, 0.03, 0.052) + tint * 0.12) * exp(-0.36 * (y - 8.25));
    }
    return lit;
  }
`

export function theaterSeating(seats, { uScreening, uPic, uAfterglow }) {
  // The area light hits the front of each chair. On the back, pick up a softer wash
  // from the room and a narrow, picture-coloured sheen around the rolled headrest.
  seats.material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { uScreening, uPic, uAfterglow })
    shader.vertexShader = 'varying vec3 vChair;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vChair = vec3(instanceMatrix[3].x, position.y, instanceMatrix[3].z);
    `)
    shader.fragmentShader = SPILL + '\nvarying vec3 vChair;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      if (uScreening > 0.0) {
        vec3 tint = spill(vChair.x);
        float top = smoothstep(0.58, 1.06, vChair.y);
        float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.0);
        vec3 cloth = vec3(0.135, 0.032, 0.048) * (0.25 + 0.75 * top);
        cloth *= (0.7 + 0.65 * tint) * (0.8 + diffuseColor.r);
        cloth += (vec3(0.13, 0.048, 0.034) + tint * 0.4) * (rim + 0.35 * max(normal.y, 0.0)) * top;
        outgoingLight = mix(outgoingLight, outgoingLight * 0.45 + cloth, uScreening);
      }
      if (uAfterglow.y > 0.0) {
        float top = smoothstep(0.44, 1.05, vChair.y);
        float rim = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        outgoingLight += reflectionAt(vChair.xz) * top * (0.13 + 1.65 * rim*rim + 0.68 * max(normal.y, 0.0));
      }
      #include <opaque_fragment>
    `)
  }

  // One instanced draw. At the fixed seat, compact the visible chairs only when the
  // lens changes. Pad their bounds for pointer travel and the slow breathing motion.
  const layout = seats.instanceMatrix.array.slice()
  const bounds = new THREE.Sphere(), matrix = new THREE.Matrix4(), frustum = new THREE.Frustum()
  seats.geometry.computeBoundingSphere()
  let aspect = 0, fov = 0
  return camera => {
    const fixed = uScreening.value === 1
    if (fixed ? aspect === camera.aspect && fov === camera.fov : !aspect) return
    aspect = fixed ? camera.aspect : 0
    fov = camera.fov
    if (fixed) {
      camera.updateMatrixWorld()
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
      seats.count = 0
      for (let i = 0; i < layout.length; i += 16) {
        matrix.fromArray(layout, i)
        bounds.copy(seats.geometry.boundingSphere).applyMatrix4(matrix)
        bounds.radius += 0.25
        if (frustum.intersectsSphere(bounds)) seats.setMatrixAt(seats.count++, matrix)
      }
    } else {
      seats.instanceMatrix.array.set(layout)
      seats.count = seats.instanceMatrix.count
    }
    seats.instanceMatrix.needsUpdate = true
  }
}

// Replace the final copy to the canvas for the screening. Use the hall's existing
// depth texture to defocus the nearest rows, keeping the projected image untouched.
export class TheaterFocusPass extends ShaderPass {
  constructor(camera, uScreening) {
    super(new THREE.ShaderMaterial({
      uniforms: {
        inputBuffer: { value: null }, tDepth: { value: null }, uScreening,
        uClip: { value: new THREE.Vector2(camera.near, camera.far) },
      },
      depthWrite: false,
      depthTest: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: /* glsl */ `
        #include <packing>
        uniform sampler2D inputBuffer;
        uniform highp sampler2D tDepth;
        uniform float uScreening;
        uniform vec2 uClip;
        varying vec2 vUv;
        void main() {
          float z = texture2D(tDepth, vUv).r;
          float depth = -perspectiveDepthToViewZ(z, uClip.x, uClip.y);
          vec4 c = texture2D(inputBuffer, vUv);
          if (depth < 14.0) {
            vec2 size = vec2(textureSize(inputBuffer, 0));
            float radius = clamp(6.0 / max(depth, 1.0) - 0.42, 0.0, 3.6);
            vec2 d = uScreening * radius * (size.y / 900.0) / size;
            // Two rings of four taps, rotated by 45 degrees.
            vec2 e = d * 0.42;
            c += texture2D(inputBuffer, vUv + e) + texture2D(inputBuffer, vUv - e);
            c += texture2D(inputBuffer, vUv + vec2(e.x, -e.y)) + texture2D(inputBuffer, vUv - vec2(e.x, -e.y));
            c += texture2D(inputBuffer, vUv + vec2(d.x, 0.0)) + texture2D(inputBuffer, vUv - vec2(d.x, 0.0));
            c += texture2D(inputBuffer, vUv + vec2(0.0, d.y)) + texture2D(inputBuffer, vUv - vec2(0.0, d.y));
            c /= 9.0;
          }
          gl_FragColor = c;
        }`,
    }))
    this.needsDepthTexture = true
  }

  setDepthTexture(depth) {
    this.fullscreenMaterial.uniforms.tDepth.value = depth
  }
}
