import * as THREE from 'three'

// A single transparent draw for the soft occlusion right underneath the feet.
// The sun still supplies each figure's directional shadow.
export function footShadows(scene, capacity) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const g = canvas.getContext('2d')
  const falloff = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  falloff.addColorStop(0, 'rgba(255,255,255,0.71)')
  falloff.addColorStop(0.42, 'rgba(255,255,255,0.38)')
  falloff.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = falloff
  g.fillRect(0, 0, 64, 64)
  const material = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(canvas), color: '#201323', transparent: true, depthWrite: false,
  })
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material, capacity)
  mesh.frustumCulled = false
  mesh.count = 0
  scene.add(mesh)
  const m = new THREE.Matrix4()
  return (index, x, y, z, width, depth) => {
    m.makeScale(width, 1, depth).setPosition(x, y + 0.014, z)
    mesh.setMatrixAt(index, m)
    mesh.count = index + 1
    mesh.instanceMatrix.needsUpdate = true
  }
}
