<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { PartData, Segment, Stock } from '../core/types'

const props = defineProps<{
  part: PartData | null
  stock: Stock | null
  segments: Segment[]
  simMesh: { pos: Float32Array; idx: Uint32Array } | null
  simVer: number
  toolDia: number
  toolPos: { x: number; y: number; z: number } | null
  showPath: boolean
  showSim: boolean
}>()

const host = ref<HTMLDivElement>()
let renderer: THREE.WebGLRenderer
let scene: THREE.Scene
let camera: THREE.PerspectiveCamera
let controls: OrbitControls
let partMesh: THREE.Mesh | null = null
let stockBox: THREE.LineSegments | null = null
let pathObj: THREE.LineSegments | null = null
let simMeshObj: THREE.Mesh | null = null
let tool: THREE.Mesh | null = null
let raf = 0

function buildScene() {
  if (!host.value) return
  scene = new THREE.Scene()
  scene.background = new THREE.Color(0xeef2f7)
  camera = new THREE.PerspectiveCamera(42, 1, 0.5, 5000)
  renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  host.value.appendChild(renderer.domElement)
  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true

  scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.1))
  const d1 = new THREE.DirectionalLight(0xffffff, 1.5); d1.position.set(200, -260, 320); scene.add(d1)
  const d2 = new THREE.DirectionalLight(0x88aaff, 0.6); d2.position.set(-260, 180, -120); scene.add(d2)

  const grid = new THREE.GridHelper(600, 30, 0xc2ccd8, 0xdbe2ea)
  grid.rotation.x = Math.PI / 2
  scene.add(grid)

  resize()
  const loop = () => { raf = requestAnimationFrame(loop); controls.update(); renderer.render(scene, camera) }
  loop()
}

function resize() {
  if (!host.value) return
  const w = host.value.clientWidth, h = host.value.clientHeight
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
}

function rebuildPart() {
  if (!scene) return
  if (partMesh) { scene.remove(partMesh); partMesh.geometry.dispose() }
  const p = props.part
  if (!p) return
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.mesh.pos, 3))
  g.setIndex(p.mesh.idx)
  g.computeVertexNormals()
  const m = new THREE.MeshStandardMaterial({ color: 0x9fb6cc, metalness: 0.5, roughness: 0.42, flatShading: false, side: THREE.DoubleSide })
  partMesh = new THREE.Mesh(g, m)
  scene.add(partMesh)
  fit()
}

function rebuildStock() {
  if (!scene) return
  if (stockBox) { scene.remove(stockBox); stockBox.geometry.dispose() }
  const s = props.stock
  if (!s) return
  const box = new THREE.BoxGeometry(s.lenX, s.lenY, s.lenZ)
  const edges = new THREE.EdgesGeometry(box)
  stockBox = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xf5c542 }))
  stockBox.position.set(s.ox + s.lenX / 2, s.oy + s.lenY / 2, s.oz + s.lenZ / 2)
  scene.add(stockBox)
}

function rebuildPath() {
  if (!scene) return
  if (pathObj) { scene.remove(pathObj); pathObj.geometry.dispose() }
  if (tool) { scene.remove(tool); tool = null }
  const segs = props.segments
  if (!segs.length || !props.showPath) return
  const pos: number[] = []
  const col: number[] = []
  for (const s of segs) {
    pos.push(s.x1, s.y1, s.z1, s.x2, s.y2, s.z2)
    const c = s.kind === 'cut' ? [0.30, 0.95, 0.45] : s.kind === 'link' ? [0.95, 0.85, 0.25] : [0.5, 0.5, 0.55]
    col.push(...c, ...c)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  pathObj = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 }))
  scene.add(pathObj)
}

function rebuildSim() {
  if (!scene) return
  if (simMeshObj) { scene.remove(simMeshObj); simMeshObj.geometry.dispose(); simMeshObj = null }
  if (!props.showSim || !props.simMesh) return
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(props.simMesh.pos.slice(), 3))
  g.setIndex(new THREE.BufferAttribute(props.simMesh.idx, 1))
  if (props.simMesh.col) g.setAttribute('color', new THREE.BufferAttribute(props.simMesh.col.slice(), 3))
  g.computeVertexNormals()
  const m = new THREE.MeshStandardMaterial({
    color: props.simMesh.col ? 0xffffff : 0x8ea8c0,
    vertexColors: !!props.simMesh.col,
    metalness: 0.35, roughness: 0.6, side: THREE.DoubleSide
  })
  simMeshObj = new THREE.Mesh(g, m)
  scene.add(simMeshObj)
}

/** 动画中只更新高度场顶点，不重建几何 */
function updateSimVerts() {
  if (!simMeshObj || !props.simMesh) return
  if (props.simMesh.col) return   // 带侧壁/过切着色的结果模型不逐帧改
  const attr = simMeshObj.geometry.getAttribute('position') as THREE.BufferAttribute
  if (attr.array.length !== props.simMesh.pos.length) return
  ;(attr.array as Float32Array).set(props.simMesh.pos)
  attr.needsUpdate = true
  simMeshObj.geometry.computeVertexNormals()
}

/** 刀具标记：圆柱沿 Z，底面对准刀尖 */
function updateToolMarker() {
  if (!scene) return
  const p = props.toolPos
  const r = Math.max(0.4, props.toolDia / 2)
  if (!tool) {
    const g = new THREE.CylinderGeometry(1, 1, 1, 24, 1, false)
    g.rotateX(Math.PI / 2)
    const m = new THREE.MeshStandardMaterial({ color: 0xff8c1a, metalness: 0.55, roughness: 0.35 })
    tool = new THREE.Mesh(g, m)
    scene.add(tool)
  }
  if (!p) { tool.visible = false; return }
  const h = 28
  tool.visible = true
  tool.scale.set(r, r, h)
  tool.position.set(p.x, p.y, p.z + h / 2)
}

function fit() {
  const p = props.part
  if (!p || !camera) return
  const c = new THREE.Vector3(
    (p.aabb.min[0] + p.aabb.max[0]) / 2,
    (p.aabb.min[1] + p.aabb.max[1]) / 2,
    (p.aabb.min[2] + p.aabb.max[2]) / 2
  )
  const r = Math.max(p.aabb.max[0] - p.aabb.min[0], p.aabb.max[1] - p.aabb.min[1]) * 1.5
  camera.position.set(c.x + r * 0.45, c.y - r * 1.05, c.z + r * 0.85)
  camera.up.set(0, 0, 1)
  controls.target.copy(c)
  controls.update()
}

onMounted(() => { buildScene(); rebuildPart(); rebuildStock(); rebuildPath() })
onBeforeUnmount(() => { cancelAnimationFrame(raf); renderer?.dispose() })

watch(() => props.part, () => rebuildPart())
watch(() => props.stock, () => rebuildStock(), { deep: true })
watch(() => props.segments, () => rebuildPath(), { deep: false })
watch(() => [props.showPath, props.showSim], () => {
  rebuildPath(); rebuildSim(); updateToolMarker()
  // 仿真开着就把实体零件藏起来，露出被铣过的毛坯
  if (partMesh) partMesh.visible = !props.showSim
})
watch(() => props.simMesh, () => rebuildSim())
watch(() => props.simVer, () => updateSimVerts())
watch(() => props.toolPos, () => updateToolMarker(), { deep: true })
window.addEventListener('resize', resize)
</script>

<template>
  <div ref="host" class="viewport"></div>
</template>

<style scoped>
.viewport { position: absolute; inset: 0; }
.viewport :deep(canvas) { display: block; width: 100% !important; height: 100% !important; }
</style>
