import * as THREE from 'three'
import { portalParticles, portalSurface } from './portal-art'

// Lintel pairs in stage_meta.json, with the colours of the crown and sill.
// Keep the central arch open to the sky behind the portrait.
const entrances = [
  [0, 'Tools', '#7052cb', '#ffa278'],
  [1, 'My setup', '#275fc2', '#61ffda'],
  [3, 'About', '#52499f', '#ffac6f'],
  [4, 'Games', '#5533ef', '#f28ade'],
  [5, 'Work', '#284dc7', '#5bdfff'],
  [7, 'Projects', '#a03b94', '#ff9a53'],
  [8, 'Movies', '#5e469e', '#ff7887'],
  [9, 'More projects', '#683591', '#f8af83'],
  [10, 'Lab', '#3151c6', '#51ffe6'],
  [12, 'Contact', '#7543be', '#febc91'],
]
const titles = entrances.map(entry => entry[1])
const crowns = entrances.map(entry => new THREE.Color(entry[2]))
const sills = entrances.map(entry => new THREE.Color(entry[3]))
const front = [3, 4, 5, 6]

export function makePortals({ scene, camera, canvas, feet, reduce, lights }) {
  const nav = document.getElementById('portals')
  const buttons = titles.map(title => nav.querySelector('[data-door="' + title + '"]'))
  const u = {
    time: { value: 0 }, reveal: { value: 0 }, scale: { value: 22 },
    sky: { value: crowns.map(c => c.clone()) },
    ember: { value: sills.map(c => c.clone()) },
    tone: { value: sills }, gather: { value: crowns },
    source: { value: entrances.map(() => new THREE.Vector4(0, 0, 0, 0)) },
    opening: { value: new Float32Array(entrances.length) },
  }
  const doors = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.06, 5.28), portalSurface(u), entrances.length)
  const anchors = entrances.map(([i], k) => {
    const a = feet[i], b = feet[i + 1]
    const pos = new THREE.Vector3((a[0] + b[0]) / 2, 2.57, (a[1] + b[1]) / 2)
    doors.setMatrixAt(k, new THREE.Matrix4().makeRotationY((a[4] + b[4]) / 2).setPosition(pos))
    return pos
  })
  const sparks = portalParticles(titles, u)
  scene.add(doors, sparks)
  front.forEach((slot, j) => lights.uDoorPos.value[j].set(anchors[slot].x, anchors[slot].z))

  // Occlusion uses the baked stones' oriented bounds. Only test the nearest
  // doorway once per animation frame, even with high-rate pointing devices.
  const blockers = feet.slice(0, 16).map(([x, z, w, d, yaw], i) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(w * .94, i < 14 ? 5 : 10, d * .96))
    box.position.set(x, i < 14 ? 2.5 : 5, z)
    box.rotation.y = yaw
    box.updateMatrixWorld()
    return box
  })
  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2(), point = new THREE.Vector3()
  const hits = []
  let hovered = -1, pending = false, overScene = false
  const lastCamera = new THREE.Vector3()
  const slots = entrances.map((_, i) => i)
  const previews = slots.slice()
  function hit() {
    if (u.reveal.value < .2) return -1
    ray.setFromCamera(pointer, camera)
    hits.length = 0
    const door = ray.intersectObject(doors, false, hits)[0]
    if (!door || door.uv.y > .97) return -1
    hits.length = 0
    const rock = ray.intersectObjects(blockers, false, hits)[0]
    return rock && rock.distance < door.distance ? -1 : door.instanceId
  }
  function route(i) {
    // For chapters behind the camera use the nearer of the two inner arches.
    point.copy(anchors[i]).project(camera)
    if (front.includes(i) && Math.abs(point.x) < .91 && point.z < 1) return i
    return anchors[i].x < 0 ? 4 : 5
  }
  function select(i, fromScene = false) {
    pending = false
    if (hovered === i) return
    if (hovered !== -1) buttons[hovered].removeAttribute('data-lit')
    hovered = i
    if (i === -1) return
    buttons[i].setAttribute('data-lit', '')
    slots[i] = fromScene ? i : route(i)
    previews[slots[i]] = i
  }
  buttons.forEach((button, i) => {
    button.style.setProperty('--light', '#' + sills[i].clone().lerp(new THREE.Color(0xffffff), .29).getHexString())
    button.addEventListener('pointerenter', () => select(i))
    button.addEventListener('pointerleave', () => select(-1))
    button.addEventListener('focus', () => select(i))
    button.addEventListener('blur', () => select(-1))
  })
  function sample(e) {
    pointer.set(2 * e.clientX / innerWidth - 1, 1 - 2 * e.clientY / innerHeight)
    overScene = pending = true
  }
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType !== 'touch') sample(e)
  }, { passive: true })
  canvas.addEventListener('pointerleave', () => {
    overScene = false
    canvas.style.cursor = ''
    select(-1)
  })
  canvas.addEventListener('click', e => {
    sample(e)
    const i = hit()
    select(i, true)
    if (i !== -1) buttons[i].click()
  })

  return {
    origin(title) {
      const i = titles.indexOf(title)
      if (i < 0) return
      point.copy(anchors[i === hovered ? slots[i] : route(i)]).project(camera)
      return {
        x: THREE.MathUtils.clamp(.5 + point.x * .5, 0, 1),
        y: THREE.MathUtils.clamp(.5 - point.y * .5, 0, 1),
      }
    },
    update(time, amount, dt, paused) {
      u.time.value = time
      u.reveal.value = amount
      u.scale.value = canvas.height / 34
      doors.visible = sparks.visible = amount > .001
      if (pending || (amount < .2 && hovered !== -1) ||
          (overScene && amount >= .2 && lastCamera.distanceToSquared(camera.position) > .000016)) {
        const i = hit()
        lastCamera.copy(camera.position)
        if (i !== hovered) canvas.style.cursor = i < 0 ? '' : 'pointer'
        select(i, true)
      }
      const ease = reduce || paused ? 1 : 1 - Math.exp(-8 * dt)
      for (let i = 0; i < titles.length; i++) {
        // Each destination has its own reversible gathering clock. When
        // switching quickly the previous constellation can still disperse.
        const source = u.source.value[i]
        const target = Number(i === hovered)
        source.w = reduce || paused ? target : THREE.MathUtils.clamp(source.w + (target ? 1.55 : -2.1) * dt, 0, 1)
        if (!source.w && !target) slots[i] = i
        const anchor = anchors[slots[i]]
        source.set(anchor.x, anchor.y, anchor.z, source.w)
        const active = hovered !== -1 && slots[hovered] === i
        const k = u.opening.value[i] = THREE.MathUtils.lerp(u.opening.value[i], active ? u.source.value[hovered].w : 0, ease)
        if (!active && k < .001) previews[i] = i
        u.sky.value[i].copy(crowns[i]).lerp(crowns[previews[i]], k)
        u.ember.value[i].copy(sills[i]).lerp(sills[previews[i]], k)
      }
      front.forEach((i, j) => {
        const k = u.opening.value[i]
        lights.uDoorTint.value[j].copy(u.ember.value[i]).lerp(u.sky.value[i], .18).multiplyScalar(amount * (1.6 + 2.25 * k))
      })
    },
  }
}
