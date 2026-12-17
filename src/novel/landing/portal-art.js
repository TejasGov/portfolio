import * as THREE from 'three'

// Sample the outlines once. The renderer only receives positions and seeds,
// never a label, image or sprite. The same points drift back into the light.
const marks = {
  Tools: 'M20 7 15 12 12 9 17 4A6 6 0 0 0 9 11L3 17Q1 21 6 21L13 14A6 6 0 0 0 20 7Z',
  'My setup': 'M2 4H22V17H2ZM12 17V21M7 21H17M5 8L8 10 5 12M11 12H15',
  About: 'M17 8A5 5 0 1 1 7 8A5 5 0 1 1 17 8ZM3 21Q4 15 12 15T21 21Z',
  Games: 'M7 6H17Q20 6 21 10L22 17Q22 21 19 19L15 15H9L5 19Q2 21 2 17L3 10Q4 6 7 6ZM5 11H9M7 9V13M15 12H15.3M17.5 10H17.8',
  Movies: 'M3 10H21V20H3ZM3 10 2 6 20 2 21 6ZM6 5 9 8M12 4 15 7M10 13 15 15.5 10 18Z',
  'More projects': 'M2 8 12 3 22 8 12 13ZM2 12 12 17 22 12M2 16 12 21 22 16',
  Lab: 'M8 3H16M9 3V10L4 19Q3 21 6 21H18Q21 21 20 19L15 10V3M7 15Q9 13 12 15T18 15',
  Contact: 'M2 5H22V19H2ZM2 5 12 13 22 5M2 19 9 11M22 19 15 11',
}

// Sample the surfaces of architectural volumes in local 3D. The edge
// samples stay bright as the facets turn and the loose points catch up.
function architecture(title, emit) {
  function block(x, y, z, w, h, d) {
    function face(width, height, put) {
      const nx = Math.ceil(width * 41), ny = Math.ceil(height * 41)
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
        const edge = !i || !j || i === nx || j === ny
        if (!edge && Math.random() > .28) continue
        const [a,b,c] = put((i/nx-.5)*width, (j/ny-.5)*height)
        emit(x+a, y+b, z+c, edge ? 1.3 : .17 + .28*Math.random())
      }
    }
    face(w, d, (a,b) => [a,h/2,b])
    face(w, h, (a,b) => [a,b,d/2])
    face(d, h, (a,b) => [-w/2,b,a])
  }
  if (title === 'Projects') {
    for (let j = -1; j <= 1; j++) block(0,.313*j,0,.62,.045,.62)
  } else {
    block(-.28,-.19,.14,.19,.37,.19)
    block(-.08,-.12,.21,.15,.53,.16)
    block(.23,-.17,.09,.2,.41,.18)
    block(.11,-.06,-.22,.24,.64,.16)
    block(-.14,.04,-.16,.18,.84,.21)
    block(-.14,.49,-.16,.065,.13,.075)
  }
}

export function portalParticles(titles, uniforms) {
  const c = document.createElement('canvas')
  c.width = c.height = 96
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.scale(4, 4)
  ctx.strokeStyle = 'white'
  ctx.fillStyle = '#292929'
  ctx.lineWidth = .56
  ctx.lineJoin = ctx.lineCap = 'round'
  const points = [], seeds = [], detail = []
  titles.forEach((title, door) => {
    function emit(x, y, z, energy) {
      points.push(x, y, z)
      seeds.push(Math.random(), Math.random(), Math.random())
      detail.push(door, energy)
    }
    if (title === 'Projects' || title === 'Work') return architecture(title, emit)
    ctx.clearRect(0, 0, 24, 24)
    const path = new Path2D(marks[title])
    ctx.fill(path, 'evenodd')
    ctx.stroke(path)
    const pixels = ctx.getImageData(0, 0, 96, 96).data
    for (let i = 0; i < 96 * 96; i++) {
      const edge = pixels[i*4] > 90
      if (pixels[i*4+3] < 96 || Math.random() > (edge ? .64 : .27)) continue
      const x = (i%96 - 47.5) / 96, y = (47.5 - Math.floor(i/96)) / 96
      emit(x, y, .04*Math.random() - .25*x*x, edge ? 1 : .26)
    }
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geo.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 3))
  geo.setAttribute('detail', new THREE.Float32BufferAttribute(detail, 2))
  const motes = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 seed;
      attribute vec2 detail;
      uniform vec4 source[10];
      uniform vec3 tone[10], gather[10];
      uniform float time, reveal, scale;
      varying vec3 colorOut;
      void main() {
        int i = int(detail.x);
        vec4 origin = source[i];
        float k = smoothstep(seed.y * .38, .59 + seed.y * .41, origin.w) * step(.08,seed.x);
        float phase = 6.283 * seed.x + .37 * time;
        float lift = fract(seed.y + time * (.046 + .056 * seed.z));
        vec3 start = vec3((seed.x-.5)*1.17 + .10*sin(phase+lift*7.), (lift-.5)*4.94, .4*seed.z);
        // The current converges into a shallow relief in front of the lintel.
        vec3 end = position * 1.84;
        float yaw = .17*sin(time*.61), pitch = .07*sin(time*.41);
        if (i == 4 || i == 5) {
          yaw += .72;
          pitch = i == 5 ? .186 + pitch*.32 : .15 + pitch*.36;
        }
        end.xz = mat2(cos(yaw),-sin(yaw),sin(yaw),cos(yaw))*end.xz;
        end.yz = mat2(cos(pitch),sin(pitch),-sin(pitch),cos(pitch))*end.yz;
        end.xy += vec2(sin(phase), cos(phase))*.009;
        end.y += .045 * sin(time*1.2);
        vec4 view = viewMatrix * vec4(origin.xyz, 1.);
        view.xyz *= 1. - .129*k;
        float lateral = projectionMatrix[0][0] * view.x / max(1.,-view.z);
        end.x -= max(0.,abs(lateral)-.73)*sign(lateral)*max(1.,-view.z)/projectionMatrix[0][0];
        view.xyz += mix(start, end, k);
        view.x += sin(k * 3.14159) * (.49 + seed.x) * cos(phase+lift*4.+k*3.);
        float twinkle = .65 + .35 * sin(time*1.7 + seed.y*134.);
        float idle = smoothstep(.75,1.,seed.z) * sin(3.14159*lift) * .52;
        float light = mix(idle, (.17 + .84 * seed.z) * detail.y, k);
        vec3 tint = mix(gather[i], tone[i], smoothstep(-.95,.12,end.y));
        tint = mix(tint, vec3(1.), .14 + .4 * smoothstep(.12,.58,end.y));
        colorOut = tint * light * (.52 + twinkle) * reveal * (1. + .68*k);
        gl_PointSize = clamp(scale * (.7 + seed.z * 1.22 + .24*k) / max(1., -view.z), 1., 4.5);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 colorOut;
      void main() {
        vec2 d = gl_PointCoord - .5;
        gl_FragColor = vec4(colorOut * (1. - smoothstep(0., .25, dot(d,d))), 1.);
      }`,
  }))
  motes.frustumCulled = false
  return motes
}

// A cool veil above the opening, with a second warmer gradient rising from
// the threshold. Offset the folds so neighbouring portals never move in sync.
export function portalSurface(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform vec3 sky[10], ember[10];
      uniform float opening[10];
      varying vec2 st;
      varying vec3 high, low;
      varying float door, openAmount;
      void main() {
        st = uv;
        door = float(gl_InstanceID);
        high = sky[gl_InstanceID];
        low = ember[gl_InstanceID];
        openAmount = opening[gl_InstanceID];
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 st;
      varying vec3 high, low;
      varying float door, openAmount;
      uniform float time, reveal;
      float bell(float x) { return exp(-x*x); }
      float hash(vec2 p) {
        vec3 q = fract(p.xyx * .1031);
        q += dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float mist(vec2 p) {
        vec2 a=floor(p), b=fract(p);
        b *= b * (3.-2.*b);
        return mix(mix(hash(a),hash(a+vec2(1,0)),b.x),mix(hash(a+vec2(0,1)),hash(a+1.),b.x),b.y);
      }
      void main() {
        float t = time*.31 + door*2.71;
        float x = st.x - .5, y = st.y, k = openAmount;
        vec2 p = vec2(x*2.+door*31., y*5. - t*.58);
        float cloud = .63*mist(p) + .27*mist(p*2.23) + .1*mist(p*5.1);
        float h = y + .13*(cloud-.5) + .046*sin(x*5.+t);
        vec3 color = mix(low, high, smoothstep(.05,.72,h));
        float power = .046 + .14*bell((h-.52)*4.) + .68*bell((h-.18)*5.4);
        color *= power * (.46 + 1.25*cloud*cloud);
        // Narrow strands share the broad glassy folds of the aurora.
        float a = x + .17*sin(y*4.2+t) + .065*sin(7.*y-t*.64) + .07*(cloud-.5);
        float fold = .33*bell(a*9.) + .12*bell((a-.08)*22.) + .45*bell((a+.03)*64.);
        float silk = .3 + .7*mist(vec2(a*120.+t, y*2.-t*.34));
        color += mix(low, high, smoothstep(.09,.95,y)) * silk * fold * bell((y-.35)*2.4);
        // Hover lifts the light in a wave, leaving a dark space for the stars.
        float front = .05 + k * 1.04 -.075*cos(x*7.+t);
        color += low * bell((y-front)*9.) * k * (1.-k) * 2.8;
        color *= 1. - k*.97*bell((y-.51)*4.);
        float sill = bell((y-.038)*17.) + .31*bell((h-.09)*9.);
        color += mix(low, vec3(1.),.225) * (1.43+.58*k) * sill;
        color += high * (.29 + .46*k) * bell((y-.81)*7.);
        color *= .88 + .12 * sin(t+y*5.);
        gl_FragColor = vec4(color * reveal, 1.);
      }`,
  })
}
