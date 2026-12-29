<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import Viewport from './components/Viewport.vue'
import HelpDialog from './components/HelpDialog.vue'
import LicenseGate from './components/LicenseGate.vue'
import MaterialDialog from './components/MaterialDialog.vue'
import ToolDialog from './components/ToolDialog.vue'
import MatrixDialog from './components/MatrixDialog.vue'
import DrillDialog from './components/DrillDialog.vue'
import { calcCutting, findMaterial, loadMaterials, DEFAULT_COOLANTS, type Material, type CuttingCalc } from './core/materials'
import { loadTools, toTool, type ToolItem } from './core/tools'
import { getState } from './core/license'
import { analyzeDirections, type DirResult } from './core/multidir'
import { pickPart, saveText } from './core/host'
import { lang, t, toggleLang, opName } from './i18n'
import type { Fixture, Machine, OpParams, OpResult, PartData, PostOptions, Segment, Stock, Tool } from './core/types'
import { buildClearOp, buildOp, rectLoop } from './core/toolpath'
import { buildProfileOp, buildThroughOp } from './core/offset'
import { voxelCheck } from './core/voxel'
import { roughKiri } from './core/roughKiri'
import { makeTopGrid, filterReachable, type TopGrid } from './core/reach'
import { toSurf, rasterSegments, parallelFinish, clToSegments, wallTopGrid, countUntrusted } from './core/ocl3d'
import { checkHolder, type CollisionReport } from './core/collision'
import { importCad, detectFloorFromMesh } from './core/importer'
import { materialArea, sliceZ } from './core/slice'
import { emitGcode, planMoves, timeOfMoves, originLabel, moveLen, moveRate, type Move } from './core/gcode'
import { ZMap, rasterizeTop, resultGeometry, makeInside } from './core/sim'
import { SIX, makeField, rasterDesign, carveField, fieldGeometry, DIR_NAME, type Bounds } from './core/sixview'

const part = ref<PartData | null>(null)
const step = ref(0)
const log = ref<string[]>([])
const gcode = ref('')
const tab = ref<'gcode' | 'log'>('log')
const showPath = ref(true)
const showSim = ref(false)
const busy = ref('')
const simMesh = ref<{ pos: Float32Array; idx: Uint32Array; col?: Float32Array } | null>(null)
const simVer = ref(0)
const toolPos = ref<{ x: number; y: number; z: number } | null>(null)
const simPlaying = ref(false)
const simProgress = ref(0)
const simPreset = ref<'real10' | 'real30' | 'real60' | 'real300' | 's1500' | 's3000'>('real60')
const simDone = ref(false)
const gouge = ref<{ cells: number; area: number; depth: number; undercut: number } | null>(null)
const sideGouge = ref<string[]>([])
// 体素判定（唯一判据）：过切体积 / 未加工体积 / 未加工区清单
const vox = ref<{ gougeVol: number; leftoverVol: number; inShadow: number; outside: number; skin: number; real: number; skinMm: number; regions: any[]; ms: number; cell: number } | null>(null)
let designH: Float32Array | null = null
let designKey = ''
let zm: ZMap | null = null
let simMoves: Move[] | null = null
const simIdx = ref(0)
const simTotal = ref(0)
let simSub = 0
let simRAF = 0
let lastTs = 0
let lastFlush = 0
const isRealMode = computed(() => simPreset.value.startsWith('real'))
const realScale = computed(() => (isRealMode.value ? +simPreset.value.slice(4) : 0))
const fixedSpeed = computed(() => (simPreset.value === 's1500' ? 1500 : 3000))
const selNode = ref('model')

const steps = computed(() => [
  t('模型与特征'), t('装夹与毛坯'), t('刀具'), t('加工工序'), t('验证与仿真'), t('输出')
])

const stock = reactive<Stock>({
  shape: 'box', lenX: 0, lenY: 0, lenZ: 0, ox: 0, oy: 0, oz: 0,
  allowance: 5, topAllowance: 2, material: '铝合金6061', state: '粗毛坯(需表面处理)'
})
const machine = reactive<Machine>({
  control: 'FANUC 0i-MF', config: '3轴(立式加工中心)', wcs: 'G54',
  travelX: 500, travelY: 400, travelZ: 350, maxSpindle: 10000, maxFeed: 8000, power: 7.5
})
const fixture = reactive<Fixture>({
  type: '平口钳(自动夹紧)', height: 50, safeDist: 10, support: '底面支撑(bottom)',
  xMin: -20, xMax: 0, yMin: -30, yMax: 30
})
const tool = reactive<Tool>({
  id: 'T1003', name: '平底立铣刀 D6', type: 'flat', diameter: 6, flutes: 3,
  length: 20, stickout: 35, holderDia: 16
})
const params = reactive<OpParams>({
  faceZ: 0, stepdown: 2, stepover: 2, finishing: 0.3, angle: 0,
  safeZ: 40, feed: 1200, plunge: 200, spindle: 6000, comp: 'offset'
})
const coll = ref<CollisionReport | null>(null)
const post = reactive<PostOptions>({
  origin: 'corner-top', toolComp: true, coolant: true, ramp: false,
  rapidRate: 15000, toolChangeSec: 15, clampSec: 3
})
const ignoreCollision = ref(false)
const cadParts = ref<PartData[]>([])
const cadIndex = ref(0)
const materials = ref<Material[]>(loadMaterials())
const showMat = ref(false)
const tools = ref<ToolItem[]>(loadTools())
const activeToolId = ref(tools.value[0].id)
const coolants = DEFAULT_COOLANTS
const coolantId = ref('flood')
const showTools = ref(false)
const showMatrix = ref(false)
const feedScale = ref(100)
const lastCut = ref<CuttingCalc | null>(null)
const pAvail = computed(() => +(machine.power * 0.8).toFixed(2))
const showDrill = ref(false)
const curTool = computed(() => tools.value.find((x) => x.id === activeToolId.value) || tools.value[0])
const curCoolant = computed(() => coolants.find((c) => c.id === coolantId.value) || coolants[0])

const ops = ref<OpResult[]>([])
const multiPlan = ref<DirResult[]>([])
const allSegs = computed<Segment[]>(() => ops.value.flatMap((o) => o.segments))
const showHelp = ref(false)
const locked = ref(false)
const partTop = computed(() => (part.value ? part.value.aabb.max[2] : 0))
const stockTop = computed(() => stock.oz + stock.lenZ)
const floorZ = ref(0)

const opTitle = (o: OpResult) => opName(o.type as any, o.dia)

function say(msg: string) {
  const ts = new Date().toLocaleTimeString('zh-CN', { hour12: false })
  log.value.push(`[${ts}] ${msg}`)
  if (log.value.length > 400) log.value.splice(0, 100)
}

function applyStock() {
  const p = part.value
  if (!p) return
  const a = p.aabb
  stock.lenX = +(a.max[0] - a.min[0] + 2 * stock.allowance).toFixed(2)
  stock.lenY = +(a.max[1] - a.min[1] + 2 * stock.allowance).toFixed(2)
  stock.lenZ = +(a.max[2] - a.min[2] + stock.topAllowance).toFixed(2)
  stock.ox = +(a.min[0] - stock.allowance).toFixed(2)
  stock.oy = +(a.min[1] - stock.allowance).toFixed(2)
  stock.oz = +a.min[2].toFixed(2)
  params.safeZ = +(stock.oz + stock.lenZ + 20).toFixed(2)
  say(t('毛坯已按包围盒生成：{0}×{1}×{2}，原点({3}, {4}, {5})',
    stock.lenX, stock.lenY, stock.lenZ, stock.ox, stock.oy, stock.oz))
}

const showStepTip = ref(false)
const stepTipPath = ref('')
const openMenu = ref('')

const menus = computed(() => [
  { label: t('文件(F)'), items: [
    { t: t('载入零件…'), a: () => openPart() },
    { t: t('导出 G 代码 (.nc)…'), a: () => exportNC(true) },
    { t: t('清空工序与代码'), a: () => clearOps() }
  ]},
  { label: t('项目(P)'), items: [
    { t: t('按包围盒重算毛坯'), a: () => { applyStock(); detectFloor() } },
    { t: t('查看模型信息'), a: () => { step.value = 0 } },
    { t: t('查看工序列表'), a: () => { step.value = 3 } }
  ]},
  { label: t('仿真(S)'), items: [
    { t: t('开始毛坯仿真'), a: () => runSim() },
    { t: t('暂停 / 继续'), a: () => toggleSimPlay() },
    { t: t('重置仿真'), a: () => { stopSim(true); zm = null } },
    { t: t('停止/隐藏仿真'), a: () => clearSim() }
  ]},
  { label: t('视图(V)'), items: [
    { t: t('显示 / 隐藏刀路'), a: () => { showPath.value = !showPath.value } },
    { t: t('显示 / 隐藏仿真'), a: () => { showSim.value = !showSim.value } }
  ]},
  { label: t('帮助(H)'), items: [
    { t: t('用户手册 (F1)'), a: () => { showHelp.value = true } }
  ]}
])

function pickItem(m: any, it: any) {
  openMenu.value = ''
  it.a()
}

function copyCmd() {
  const cmd = `python tools/step2json.py "${stepTipPath.value}" "public/data/part.json"`
  navigator.clipboard?.writeText(cmd)
  say(t('已复制转换命令，粘贴到命令行执行'))
}

function clearOps() {
  ops.value = []
  gcode.value = ''
  clearSim()
  say(t('已清空工序与 G 代码'))
}

function onMatSaved(list: Material[], name: string) {
  materials.value = list
  stock.material = name
  showMat.value = false
  say(t('材料库已保存，共 {0} 种；当前材料 {1}', list.length, name))
}

function onToolChange(e: Event) {
  activeToolId.value = (e.target as HTMLSelectElement).value
  const item = tools.value.find((x) => x.id === activeToolId.value)
  if (item) { Object.assign(tool, toTool(item)); say(t('已切换刀具：{0}', item.name)) }
}

function onToolsSaved(list: ToolItem[], id: string) {
  tools.value = list
  activeToolId.value = id
  const item = list.find((x) => x.id === id)
  if (item) Object.assign(tool, toTool(item))
  showTools.value = false
  say(t('刀具库已保存，共 {0} 把；当前 {1}', list.length, item ? item.name : ''))
}

function onMatrixApply(mat: string, coolant: string) {
  stock.material = mat
  coolantId.value = coolant
  showMatrix.value = false
  calcFromMaterial()
}

function onDrillApply(mat: string, kind: 'drill' | 'tap', n: number, f: number) {
  stock.material = mat
  params.spindle = n
  params.feed = f
  showDrill.value = false
  say(kind === 'drill'
    ? t('钻孔参数已套用（{0}）：n={1} rpm，F={2} mm/min（G81/G83）', mat, n, f)
    : t('攻丝参数已套用（{0}）：n={1} rpm，F={2} mm/min（G84，F=n×螺距）', mat, n, f))
}

function calcFromMaterial() {
  const m = findMaterial(materials.value, stock.material)
  if (!m) { say(t('当前材料不在材料库中，请先编辑材料')); return }
  const tl = curTool.value
  const cl = curCoolant.value
  const c = calcCutting(
    m, tool.diameter, tool.flutes, machine.maxSpindle, machine.maxFeed,
    tl.vcFactor, cl.factor, tl.maxRpm,
    { ap: params.stepdown, ae: params.stepover }, pAvail.value, feedScale.value
  )
  lastCut.value = c
  params.spindle = c.n
  params.feed = c.f
  say(t('按材料计算（{0} · {1}）：{2}', m.name, cl.name, c.formula))
  if (c.clampedN) say(t('转速截断：刀具上限 {0} rpm / 机床上限 {1} rpm', tl.maxRpm, machine.maxSpindle))
  if (c.clampedF) say(t('进给截断：机床上限 {0} mm/min', machine.maxFeed))
  if (c.clampedP) say(t('功率校核：按可用功率 {0} kW 反推进给 {1} → {2} mm/min（扭矩 {3} N·m）', pAvail.value, c.fRaw, c.f, c.torque))
  else if (c.P > 0) say(t('功率校核：{0} kW / 可用 {1} kW（{2}%），扭矩 {3} N·m', c.P, pAvail.value, Math.round((c.P / pAvail.value) * 100), c.torque))
}

function onSolidChange(e: Event) {
  const i = +(e.target as HTMLSelectElement).value
  cadIndex.value = i
  if (cadParts.value[i]) {
    applyPart(cadParts.value[i])
    say(t('已切换到实体：{0}', cadParts.value[i].name))
  }
}

function applyPart(d: PartData) {
  part.value = d
  say(t('已载入 {0}：{1} 面 / {2} 三角面 / 体积 {3} mm³',
    d.name, d.stats.faces, d.stats.triangles, d.volume))
  say(`AABB = ${(d.aabb.max[0] - d.aabb.min[0]).toFixed(1)} × ${(d.aabb.max[1] - d.aabb.min[1]).toFixed(1)} × ${(d.aabb.max[2] - d.aabb.min[2]).toFixed(1)} mm`)
  ops.value = []
  gcode.value = ''
  clearSim()
  applyStock()
  detectFloor()
  step.value = 0
}

async function loadBuiltin() {
  busy.value = t('载入模型…')
  try {
    const d = await fetch('/data/xr_box.json').then((r) => r.json())
    applyPart(d as PartData)
  } finally { busy.value = '' }
}

async function openPart() {
  const r = await pickPart()
  if (r.kind === 'cancel') return
  if (r.kind === 'error') { say(t('载入失败：{0}', r.msg)); return }
  if (r.kind === 'cad') {
    busy.value = t('解析 {0}…', r.ext.toUpperCase())
    try {
      const res = await importCad(r.bytes, r.ext, r.name)
      cadParts.value = res.parts
      cadIndex.value = res.index
      applyPart(res.parts[res.index])
      const tri = res.parts.reduce((s, p) => s + p.stats.triangles, 0)
      say(t('{0} 直接解析完成：{1} 个实体 / {2} 三角面 / 耗时 {3} ms',
        r.ext.toUpperCase(), res.parts.length, tri, res.ms))
      if (res.parts.length > 1) {
        say(t('装配体：共 {0} 个实体（{1}），已选中 {2}，可在第 1 步切换',
          res.parts.length, res.solids.map((s) => s.name).join(' / '), res.parts[res.index].name))
      }
      if (res.warnings && res.warnings.length) say(t('解析警告 {0} 条：{1}', res.warnings.length, res.warnings[0]))
    } catch (e: any) {
      say(t('解析失败：{0}', e.message))
    } finally { busy.value = '' }
    return
  }
  try {
    const d = JSON.parse(r.text) as PartData
    if (!d || !d.mesh || !d.mesh.pos || !d.aabb) throw new Error('mesh / aabb missing')
    applyPart(d)
    say(t('已从文件载入：{0}', r.name))
  } catch (e: any) {
    say(t('不是有效的零件 JSON：{0}', e.message))
  }
}

/** 腔底 = 低于顶面且面积最大的 +Z 平面（B-rep 数据，不靠猜） */
function detectFloor() {
  const p = part.value
  if (!p) return
  const top = p.aabb.max[2], bot = p.aabb.min[2]
  const cands = (p.planesTop || []).filter((q) => q.z < top - 1 && q.z > bot + 1e-3)
  if (cands.length) {
    const best = cands.reduce((a, b) => (b.area > a.area ? b : a))
    floorZ.value = +best.z.toFixed(2)
    say(t('腔底识别：Z = {0}（+Z 平面，面积 {1} mm²）', floorZ.value.toFixed(2), best.area))
  } else if (p.mesh && p.mesh.pos.length) {
    // 直接导入的 STEP/IGES 没有 B-rep 平面清单，用截面面积突变推腔底
    const z = detectFloorFromMesh(p, (zz) => materialArea(sliceZ(p, zz - 1e-4)))
    floorZ.value = z
    say(t('腔底识别（网格推断）：Z = {0}', z.toFixed(2)))
  } else {
    floorZ.value = +bot.toFixed(2)
    say(t('未找到内部 +Z 平面，型腔深度取毛坯底'))
  }
  params.faceZ = +top.toFixed(2)
}

/** 生成刀路前先过功率校核：超限就把进给压到刚好用满，不让机床过载 */
function guardFeed(ap: number) {
  const m = findMaterial(materials.value, stock.material)
  if (!m || !(ap > 0)) return
  const c = calcCutting(
    m, tool.diameter, tool.flutes, machine.maxSpindle, machine.maxFeed,
    curTool.value.vcFactor, curCoolant.value.factor, curTool.value.maxRpm,
    { ap, ae: params.stepover }, pAvail.value, feedScale.value
  )
  lastCut.value = c
  if (c.clampedP && c.f < params.feed) {
    const old = params.feed
    params.feed = c.f
    say(t('功率校核：ap {0} × ae {1} mm 需 {2} kW > 可用 {3} kW，进给 {4} → {5} mm/min', 
      ap, params.stepover, +(c.fRaw * ap * params.stepover * c.kc / 6e7).toFixed(1), pAvail.value, old, c.f))
  }
}

// 自上而下可达性闸门：上方还有零件的区域直接不放刀（否则刀杆会切穿上层）
let topGridCache: TopGrid | null = null
function gateOp(op: OpResult) {
  if (!part.value) return op
  if (!topGridCache) topGridCache = makeTopGrid(part.value, 0.5)
  const g = filterReachable(op.segments, topGridCache, 0.5, 1, tool.diameter / 2)
  if (!g.dropped) return op
  op.segments = g.segments
  op.cutLength = g.segments.reduce((a, s2) => a + (s2.kind === 'cut' ? Math.hypot(s2.x2 - s2.x1, s2.y2 - s2.y1, s2.z2 - s2.z1) : 0), 0)
  op.timeMin = op.cutLength / params.feed
  say(t('可达性闸门：{0} 处被移除（上方有零件材料，共 {1} mm 刀路）', g.dropped, g.droppedLength.toFixed(0)))
  return op
}

function genFace() {
  const p = part.value
  if (!p) return
  guardFeed(+(stockTop.value - partTop.value).toFixed(2))
  busy.value = t('生成面铣刀路…')
  const t0 = performance.now()
  const region = { zTop: stockTop.value, zBottom: partTop.value, fixed: [rectLoop(stock.ox, stock.oy, stock.ox + stock.lenX, stock.oy + stock.lenY)] }
  const r = buildOp('face', p, region, tool, params, ops.value.length + 1)
  const op: OpResult = {
    id: ops.value.length + 1, type: 'face', name: opName('face', tool.diameter), dia: tool.diameter,
    toolId: tool.id, segments: r.segments, cutLength: r.cutLength, levels: r.levels,
    regions: 1, islands: 0, timeMin: r.cutLength / params.feed, covered: r.covered
  }
  gateOp(op)
  ops.value.push(op)
  say(t('面铣：{0} 层，{1} 段切削，长度 {2} mm，覆盖率 {3}%，耗时 {4} ms',
    r.levels, r.segments.filter((s) => s.kind === 'cut').length,
    r.cutLength.toFixed(0), (r.covered * 100).toFixed(1), (performance.now() - t0).toFixed(0)))
  busy.value = ''
  step.value = 3
  clearSim()
}

function genPocket() {
  const p = part.value
  if (!p) return
  guardFeed(params.stepdown)
  busy.value = t('生成清料刀路…')
  const t0 = performance.now()
  const rect = rectLoop(stock.ox, stock.oy, stock.ox + stock.lenX, stock.oy + stock.lenY)
  const zb = floorZ.value > p.aabb.min[2] ? floorZ.value : p.aabb.min[2]
  const r = buildClearOp(p, rect, stockTop.value, zb, tool, params)
  const op: OpResult = {
    id: ops.value.length + 1, type: 'pocket', name: opName('pocket', tool.diameter), dia: tool.diameter,
    toolId: tool.id, segments: r.segments, cutLength: r.cutLength, levels: r.levels,
    regions: 1, islands: r.islands, timeMin: r.cutLength / params.feed, covered: r.covered
  }
  gateOp(op)
  ops.value.push(op)
  say(t('清料：{0} 层 / 岛 {1} / 切削 {2} mm / 覆盖率 {3}% / 耗时 {4} ms',
    r.levels, r.islands, r.cutLength.toFixed(0), (r.covered * 100).toFixed(1), (performance.now() - t0).toFixed(0)))
  busy.value = ''
  step.value = 3
  clearSim()
}

function genLevelRough() {
  const p = part.value
  if (!p) return
  guardFeed(params.stepdown)
  busy.value = t('生成 3D 等高粗加工刀路…')
  const t0 = performance.now()
  const rect = rectLoop(stock.ox, stock.oy, stock.ox + stock.lenX, stock.oy + stock.lenY)
  // 全高分层：从毛坯顶一层层切到留量面（同 Kiri:Moto 的 slice + offset 清料）
  const r = buildClearOp(p, rect, stockTop.value, stock.oz + 0.5, tool, params)
  const op: OpResult = {
    id: ops.value.length + 1, type: 'rough3d', name: opName('rough3d', tool.diameter), dia: tool.diameter,
    toolId: tool.id, segments: r.segments, cutLength: r.cutLength, levels: r.levels,
    regions: 1, islands: r.islands, timeMin: r.cutLength / params.feed, covered: r.covered
  }
  gateOp(op)
  ops.value.push(op)
  say(t('3D 等高粗加工：{0} 层 / 切削 {1} mm / 覆盖率 {2}% / 闸门挡掉 {3} 段 / 耗时 {4} ms',
    r.levels, r.cutLength.toFixed(0), (r.covered * 100).toFixed(1), op.dropped ?? 0, (performance.now() - t0).toFixed(0)))
  busy.value = ''
  step.value = 3
  clearSim()
}

async function genKiriRough() {
  const p = part.value
  if (!p) return
  guardFeed(params.stepdown)
  busy.value = t('生成 3D 粗加工刀路（Kiri 算法）…')
  try {
    const r = await roughKiri(p, stock.value, {
      diameter: tool.diameter, stepdown: params.stepdown > 0 ? params.stepdown : 2,
      stepover: params.stepover > 0 ? params.stepover : tool.diameter * 0.5, allowance: 0.5
    })
    if (!r.segments.length) { say(t('Kiri 算法没有生成刀路')); return }
    const op: OpResult = {
      id: ops.value.length + 1, type: 'rough3d', name: t('3D 粗加工 D{0}（Kiri）', tool.diameter), dia: tool.diameter,
      toolId: tool.id, segments: r.segments, cutLength: r.cutLen, levels: r.levels,
      regions: 1, islands: 0, timeMin: r.cutLen / params.feed, covered: 1
    }
    gateOp(op)
    ops.value.push(op)
    say(t('3D 粗加工（Kiri）：{0} 层 / {1} 段 / 切削 {2} mm / 闸门挡掉 {3} 段 / 耗时 {4} ms',
      r.levels, r.segments.length, r.cutLen.toFixed(0), op.dropped ?? 0, r.ms))
    step.value = 3
    clearSim()
  } catch (e: any) {
    say(t('Kiri 算法失败：{0}', e?.message ?? String(e)))
  } finally {
    busy.value = ''
  }
}

function genProfile() {
  const p = part.value
  if (!p) return
  guardFeed(params.stepdown)
  busy.value = t('生成轮廓精修刀路…')
  const t0 = performance.now()
  const zb = floorZ.value > p.aabb.min[2] ? floorZ.value : p.aabb.min[2]
  const r = buildProfileOp(p, partTop.value, zb, tool, params)
  const op: OpResult = {
    id: ops.value.length + 1, type: 'profile', name: opName('profile', tool.diameter), dia: tool.diameter,
    toolId: tool.id, segments: r.segments, cutLength: r.cutLength, levels: r.levels,
    regions: 1, islands: 0, timeMin: r.cutLength / params.feed, covered: 1
  }
  gateOp(op)
  ops.value.push(op)
  say(t('轮廓精修：{0} 层 / 偏置 {1} mm / 长度 {2} mm / 耗时 {3} ms',
    r.levels, r.offsetMm.toFixed(2), r.cutLength.toFixed(0), (performance.now() - t0).toFixed(0)))
  busy.value = ''
  step.value = 3
  clearSim()
}

function genThrough() {
  const p = part.value
  if (!p) return
  guardFeed(params.stepdown)
  busy.value = t('生成外轮廓铣穿刀路…')
  const t0 = performance.now()
  const r = buildThroughOp(p, stockTop.value, stock.oz, tool, params)
  if (!r.segments.length) { busy.value = ''; say(t('外轮廓铣穿没有生成刀路：检查零件截面与刀具半径')); return }
  const op3: any = {
    id: ops.value.length + 1, type: 'through', name: opName('through', tool.diameter), dia: tool.diameter,
    toolId: tool.id, segments: r.segments, cutLength: r.cutLength, levels: r.levels,
    regions: r.loops, islands: 0, timeMin: r.cutLength / params.feed, covered: 1
  }
  gateOp(op3)
  ops.value.push(op3)
  say(t('外轮廓铣穿：{0} 层 / {1} 个影子轮廓 / 偏置 {2} mm / 长度 {3} mm / 耗时 {4} ms',
    r.levels, r.loops, r.offsetMm.toFixed(2), r.cutLength.toFixed(0), (performance.now() - t0).toFixed(0)))
  busy.value = ''
  step.value = 3
  clearSim()
}

async function analyzeMulti() {
  const p = part.value
  if (!p) return
  busy.value = t('多方向分析：逐个姿态试算…')
  try {
    const plan = await analyzeDirections(p, tool, { ...params }, { ...post }, machine, {
      cell: 1.0,
      onLog: (s) => say(s)
    })
    multiPlan.value = plan
    const last = plan[plan.length - 1]
    say(t('多方向分析：{0} 个装夹，真残料 {1} → {2} mm³', plan.length, plan[0].cumulative.toFixed(0), last.cumulative.toFixed(0)))
  } catch (e: any) {
    say(t('多方向分析失败：{0}', e?.message ?? String(e)))
  } finally {
    busy.value = ''
  }
}

async function genParallel3d() {
  const p = part.value
  if (!p) return
  busy.value = t('生成 3D 平行精加工刀路…')
  const t0 = performance.now()
  const mod: any = await import('@opencamlib/opencamlib')
  const ocl = mod.default ?? mod
  const box = { min: p.aabb.min as [number, number, number], max: p.aabb.max as [number, number, number] }
  const surf = toSurf(ocl, p.mesh)
  const segs = rasterSegments(box, params.angle, params.stepover, tool.diameter / 2)
  const r = await parallelFinish(ocl, surf, segs, {
    angleDeg: params.angle, stepover: params.stepover, sampling: Math.max(0.2, params.stepover / 2),
    tool: 'ball', diameter: tool.diameter, length: 20, zTop: stockTop.value
  })
  if (!r.points.length) { busy.value = ''; say(t('3D 精加工没有生成任何点：检查刀具半径与行距')); return }
  const { segments, cutLength } = clToSegments(r.lines, params.feed)
  const untrusted = countUntrusted(r.lines, wallTopGrid(p.mesh, box, 1), tool.diameter / 2)
  ops.value.push({
    id: ops.value.length + 1, type: 'parallel3d', name: opName('parallel3d', tool.diameter), dia: tool.diameter,
    toolId: tool.id, segments, cutLength, levels: r.spans, regions: 1, islands: 0,
    timeMin: cutLength / params.feed, covered: 1, untrusted
  })
  gateOp(ops.value[ops.value.length - 1])
  say(t('3D 平行精加工：{0} 行 / CL {1} 点 / 切削 {2} mm / 耗时 {3} ms{4}',
    r.spans, r.points.length, cutLength.toFixed(0), (performance.now() - t0).toFixed(0),
    untrusted ? t('；其中 {0} 点落在近垂直面附近（OCL 在该处不可信，标黄）', untrusted) : ''))
  busy.value = ''
  step.value = 3
  clearSim()
}

function runCollision() {
  const p = part.value
  if (!p || !allSegs.value.length) { say(t('没有刀路，先生成工序')); return }
  const t0 = performance.now()
  const rep = checkHolder(p, stock, tool, fixture, allSegs.value)
  coll.value = rep
  say(t('刀柄干涉检测：采样 {0} 点 / 最小余量 {1} mm / 问题 {2} 项 / 耗时 {3} ms',
    rep.samples, rep.minClearance.toFixed(1), rep.issues.length, (performance.now() - t0).toFixed(0)))
  for (const iss of rep.issues) {
    say(t('干涉 [{0}]：{1} 处，最深 Z={2}，位置 ({3}, {4})',
      iss.kind, iss.count, iss.worstZ.toFixed(1), iss.at[0].toFixed(1), iss.at[1].toFixed(1)))
  }
  step.value = 4
}

function runSim() {
  if (!allSegs.value.length) { say(t('没有刀路，先生成工序')); return }
  stopSim(true)
  zm = new ZMap(stock.ox, stock.oy, stock.ox + stock.lenX, stock.oy + stock.lenY, stockTop.value)
  const pos = new Float32Array(zm.nx * zm.ny * 3)
  const idx = zm.makeIndex()
  zm.writeGeometry(pos)
  simMesh.value = { pos, idx }
  simVer.value++
  // 按后处理的实际运动走（含抬刀/快速定位/下刀），坐标不做原点偏移
  simMoves = planMoves({ stock, machine, tool, params, segments: allSegs.value, post }, false)
  buildDesign()
  gouge.value = null
  sideGouge.value = []
  simTotal.value = simMoves.length
  simIdx.value = 0
  simSub = 0
  simProgress.value = 0
  simDone.value = false
  showSim.value = true
  simPlaying.value = true
  lastTs = 0
  lastFlush = 0
  simRAF = requestAnimationFrame(tickSim)
  step.value = 4
  say(t('开始仿真：{0} 段运动，{1}', simMoves.length,
    isRealMode.value ? t('真实节奏 ×{0}', realScale.value) : t('固定 {0} mm/s', fixedSpeed.value)))
}

/** 设计模型高度场（同一网格，按零件缓存） */
/** 五个侧面/底面高度场：把切削扫掠体投到 ±X/±Y/−Z 上 */
function buildSixView() {
  const p = part.value
  if (!p || !simMoves || !stock.lenX) return null
  const b: Bounds = {
    min: [stock.ox, stock.oy, stock.oz],
    max: [stock.ox + stock.lenX, stock.oy + stock.lenY, stock.oz + stock.lenZ]
  }
  const P: number[] = [], I: number[] = [], C: number[] = []
  const lines: string[] = []
  let cells = 0, area = 0
  const t0 = performance.now()
  for (const v of SIX) {
    if (v.axis === 2 && v.sign === 1) continue      // 顶面已由高度场负责
    const f = makeField(b, v, 0.9)
    // 底面用刀具删不到（刀从上方来），只画成平板示意，不参与切削
    if (!(v.axis === 2 && v.sign === -1)) carveField(f, simMoves, tool.diameter / 2, tool.length > 0 ? tool.length : 20, 2.2)
    const dg = rasterDesign(p.mesh, f)
    const g = fieldGeometry(f, dg)
    const off = P.length / 3
    for (const q of g.pos) P.push(q)
    for (const q of g.col) C.push(q)
    for (const q of g.idx) I.push(q + off)
    if (g.gougeCells > 0) { cells += g.gougeCells; area += g.gougeArea; lines.push(`${DIR_NAME(v)} ${g.gougeArea}mm²`) }
  }
  say(t('六面高度场重建：{0} 三角面，耗时 {1} ms', Math.round(I.length / 3), Math.round(performance.now() - t0)))
  return { pos: Float32Array.from(P), idx: Uint32Array.from(I), col: Float32Array.from(C), cells, area: +area.toFixed(2), lines }
}

function buildDesign() {
  const p = part.value
  if (!p || !zm) { designH = null; return }
  const key = p.name + '|' + zm.nx + 'x' + zm.ny
  if (designKey === key && designH) return
  designH = rasterizeTop(p.mesh, zm)
  designKey = key
}

function lerpSeg(s: Move, t: number) {
  return {
    x: s.x1 + (s.x2 - s.x1) * t,
    y: s.y1 + (s.y2 - s.y1) * t,
    z: s.z1 + (s.z2 - s.z1) * t
  }
}

function tickSim(ts: number) {
  if (!simPlaying.value || !zm || !simMoves) return
  const moves = simMoves
  if (!lastTs) lastTs = ts
  const dt = Math.min(0.05, (ts - lastTs) / 1000)
  lastTs = ts
  const R = tool.diameter / 2
  // 真实节奏：预算 = 机床时间（秒）；固定速度：预算 = 动画距离（mm）
  let tBudget = isRealMode.value ? dt * realScale.value : 0
  let dBudget = isRealMode.value ? 0 : fixedSpeed.value * dt

  while (simIdx.value < moves.length) {
    const m = moves[simIdx.value]
    const len = moveLen(m) || 1e-3
    const rate = moveRate(m, params, post) / 60      // mm/s（机床真实速度）
    const remainLen = len * (1 - simSub)
    let adv: number
    if (isRealMode.value) {
      const remainT = rate > 0 ? remainLen / rate : 0
      if (remainT <= tBudget) { adv = remainLen; tBudget -= remainT }
      else { adv = Math.max(0, tBudget * rate); tBudget = 0 }
    } else {
      if (remainLen <= dBudget) { adv = remainLen; dBudget -= remainLen }
      else { adv = dBudget; dBudget = 0 }
    }
    if (adv <= 1e-9) break
    const t0 = simSub
    const t1 = Math.min(1, simSub + adv / len)
    const p0 = lerpSeg(m, t0)
    const p1 = lerpSeg(m, t1)
    if (m.kind === 'cut') zm.carveOne({ kind: 'cut', x1: p0.x, y1: p0.y, z1: p0.z, x2: p1.x, y2: p1.y, z2: p1.z }, R)
    simSub = t1
    toolPos.value = p1
    if (t1 >= 1 - 1e-9) { simIdx.value++; simSub = 0 }
  }

  simProgress.value = (simIdx.value + simSub) / Math.max(1, moves.length)
  // 高度场刷新限到 ~15fps，避免每帧重算法线
  if (simMesh.value && ts - lastFlush > 66) {
    zm.writeGeometry(simMesh.value.pos)
    simVer.value++
    lastFlush = ts
  }

  if (simIdx.value >= moves.length) {
    simPlaying.value = false
    simDone.value = true
    toolPos.value = null
    const res = resultGeometry(zm, designH, 0.05, part.value ? makeInside(part.value.mesh) : undefined)
    const side = buildSixView()
    if (side) {
      // 顶面用高度场那套（带竖直侧壁），五个侧面/底面用六面高度场拼上去
      const pos = new Float32Array(res.pos.length + side.pos.length)
      pos.set(res.pos, 0); pos.set(side.pos, res.pos.length)
      const col = new Float32Array(res.col.length + side.col.length)
      col.set(res.col, 0); col.set(side.col, res.col.length)
      const idx = new Uint32Array(res.idx.length + side.idx.length)
      idx.set(res.idx, 0)
      const off = res.pos.length / 3
      for (let i = 0; i < side.idx.length; i++) idx[res.idx.length + i] = side.idx[i] + off
      simMesh.value = { pos, idx, col }
      // 报表用顶视判据（已做倒扣分类）；侧面数字只作参考，先不改口径
      gouge.value = {
        cells: res.gougeCells,
        area: res.gougeArea,
        depth: res.maxDepth,
        undercut: res.undercutCells
      }
      sideGouge.value = side.lines
      if (side.lines.length) say(t('六面高度场（参考）：侧面过切 {0}', side.lines.join(' ')))
    } else {
      simMesh.value = { pos: res.pos, idx: res.idx, col: res.col }
      gouge.value = { cells: res.gougeCells, area: res.gougeArea, depth: res.maxDepth, undercut: res.undercutCells }
    }
    simVer.value++
    say(t('仿真完成：{0}×{1} 高度场，最低 Z={2}，{3} 段走完；模型 {4} 三角面（含侧壁）',
      zm.nx, zm.ny, Math.min(...zm.h).toFixed(2), moves.length, Math.round(res.idx.length / 3)))
    if (res.gougeCells > 0) say(t('高度场参考：{0} 格低于设计面 / {1} mm²，最大 {2} mm', res.gougeCells, res.gougeArea, res.maxDepth))
    if (res.undercutCells > 0) say(t('高度场参考：倒扣/侧槽 {0} 格', res.undercutCells))
    runVoxelVerdict(moves)
    return
  }
  simRAF = requestAnimationFrame(tickSim)
}

function toggleSimPlay() {
  if (simDone.value) { runSim(); return }
  if (!zm) { runSim(); return }
  simPlaying.value = !simPlaying.value
  if (simPlaying.value) { lastTs = 0; simRAF = requestAnimationFrame(tickSim) }
  else cancelAnimationFrame(simRAF)
}

function stopSim(reset = false) {
  simPlaying.value = false
  cancelAnimationFrame(simRAF)
  toolPos.value = null
  if (reset) { simIdx.value = 0; simSub = 0; simProgress.value = 0; simDone.value = false }
}

/**
 * 体素判定：0.5 mm 布尔，过切=零件有料被切走，未加工=不是零件却有残料。
 * 这是唯一判据；六面/顶视高度场只当显示与参考。
 */
function runVoxelVerdict(moves: any[]) {
  const p = part.value
  if (!p || !moves.length) { vox.value = null; return }
  const t0 = performance.now()
  const b = {
    min: [stock.ox, stock.oy, stock.oz] as [number, number, number],
    max: [stock.ox + stock.lenX, stock.oy + stock.lenY, stock.oz + stock.lenZ] as [number, number, number]
  }
  const r = voxelCheck(p.mesh, moves, b, { diameter: tool.diameter, length: tool.length > 0 ? tool.length : 20 }, 0.5)
  vox.value = { gougeVol: r.stats.gougeVolume, leftoverVol: r.stats.leftoverVolume, inShadow: r.stats.leftoverInShadow, outside: r.stats.leftoverOutside, skin: r.stats.skinVolume, real: r.stats.realVolume, skinMm: r.stats.skinMm, regions: r.stats.regions, ms: r.stats.ms, cell: r.stats.cell }

  // 判定网格并入结果模型：过切红、未加工蓝（与仿真结果同一份几何，不另开渲染路径）
  if (simMesh.value) {
    const parts = [
      { m: r.badMesh, c: [0.95, 0.15, 0.15] },
      { m: r.leftMesh, c: [0.25, 0.55, 0.95] }
    ].filter((x) => x.m.idx.length > 0)
    if (parts.length) {
      const nPos = simMesh.value.pos.length + parts.reduce((a, x) => a + x.m.pos.length, 0)
      const nIdx = simMesh.value.idx.length + parts.reduce((a, x) => a + x.m.idx.length, 0)
      const pos = new Float32Array(nPos), col = new Float32Array(nPos), idx = new Uint32Array(nIdx)
      pos.set(simMesh.value.pos, 0)
      col.set(simMesh.value.col ?? new Float32Array(simMesh.value.pos.length).fill(0.7), 0)
      idx.set(simMesh.value.idx, 0)
      let po = simMesh.value.pos.length / 3, io = simMesh.value.idx.length
      for (const { m, c } of parts) {
        pos.set(m.pos, po * 3)
        for (let i = 0; i < m.pos.length / 3; i++) { col[(po + i) * 3] = c[0]; col[(po + i) * 3 + 1] = c[1]; col[(po + i) * 3 + 2] = c[2] }
        for (let i = 0; i < m.idx.length; i++) idx[io + i] = m.idx[i] + po
        po += m.pos.length / 3; io += m.idx.length
      }
      simMesh.value = { pos, idx, col }
      simVer.value++
    }
  }
  say(t('体素判定（{6} mm）：过切 {0} mm³ · 余量皮 {1} mm³（≤{7} mm，属精加工余量）· 真残料 {2} mm³ · 总共 {3} 处，耗时 {4} ms',
    r.stats.gougeVolume, r.stats.skinVolume, r.stats.realVolume, r.stats.regions.length,
    (performance.now() - t0).toFixed(0), r.stats.cell, r.stats.skinMm))
  const why = { blocked: '自上而下不可达（需翻面/多轴）', narrow: '刀太大进不去', residual: '残料/步距过大' }
  for (const g of r.stats.regions.slice(0, 5)) {
    say(t('  未加工 #{0} {1} mm³ · {2} · bbox {3}', g.id, g.volume, (why as any)[g.reason], g.bbox.join(',')))
  }
}

function resetGate() { topGridCache = null }

function clearSim() {
  stopSim(true)
  zm = null
  simMoves = null
  simTotal.value = 0
  simMesh.value = null
  vox.value = null
  simVer.value++
  showSim.value = false
}

/**
 * 可加工性分析报告（照那份人工报告的结构生成，内容全部来自计算）：
 * 一 零件与依据 / 二 工序 / 三 三色判定 / 四 刀具与碰撞 / 五 无法加工区域 / 六 声明
 * 用 .doc（Word 可直接打开的 HTML）导出，方便直接发给客户。
 */
async function exportReport() {
  const p = part.value
  if (!p) { say(t('先载入模型')); return }
  const esc = (x: any) => String(x).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' } as any)[c])
  const why: any = { blocked: '该区域正上方还有零件材料（+Z 方向无法到达）', narrow: '特征尺寸小于可用刀具', residual: '走刀残料/步距过大' }
  const rows = (v: any[]) => v.map((r) => `<tr>${r.map((c: any) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')
  const vb = vox.value
  const opRows = rows([['序', '工序', '刀具', '层', '长度 mm', '工时 min'],
    ...ops.value.map((o) => [o.id, o.name, `D${o.dia}`, o.levels, o.cutLength.toFixed(0), o.timeMin.toFixed(1)])])
  const regRows = vb ? rows([['#', '体积 mm³', '原因', '包围盒 Xmin,Ymin,Zmin → Xmax,Ymax,Zmax'],
    ...vb.regions.map((g) => [g.id, g.volume, why[g.reason] ?? g.reason, g.bbox.join(', ')])]) : ''
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>可加工性分析</title>
<style>body{font-family:"Microsoft YaHei",SimSun;font-size:10.5pt;line-height:1.6}
h1{font-size:16pt}h2{font-size:12pt;margin-top:18pt}table{border-collapse:collapse;width:100%;font-size:9.5pt}
td,th{border:1px solid #999;padding:3px 6px}th{background:#eee}</style></head><body>
<h1>${esc(p.name)} — CNC 可加工性分析（计算生成）</h1>
<h2>一、零件与依据</h2>
<table>${rows([
    ['项目', '值'],
    ['零件名', p.name],
    ['包围盒 X/Y/Z', [p.aabb.max[0] - p.aabb.min[0], p.aabb.max[1] - p.aabb.min[1], p.aabb.max[2] - p.aabb.min[2]].map((v) => v.toFixed(2)).join(' / ') + ' mm'],
    ['面数（平面/圆柱）', `${p.stats.faces}（${p.stats.planes} / ${p.stats.cylinders}）`],
    ['三角面', p.stats.triangles],
    ['毛坯', `${stock.lenX.toFixed(1)} × ${stock.lenY.toFixed(1)} × ${stock.lenZ.toFixed(1)} mm（四周留 ${stock.allowance}，顶留 ${stock.topAllowance}）`],
    ['材料 / 刀具', `${stock.material} / ${tool.name}`],
    ['加工方向', '仅 +Z 单装夹（本报告不含多装夹与五轴刀轴）']
  ])}</table>
<h2>二、工序</h2>
<table>${opRows || '<tr><td colspan="6">尚未生成工序</td></tr>'}</table>
<h2>三、材料去除判定（0.5 mm 体素布尔）</h2>
${vb ? `<table>${rows([
    ['判定', '数值'],
    ['过切（零件材料被切走）', `${vb.gougeVol} mm³`],
    ['真残料（> ' + vb.skinMm + ' mm，须处理）', `${vb.real} mm³`],
    ['余量皮（≤ ' + vb.skinMm + ' mm，精加工余量）', `${vb.skin} mm³`],
    ['　其中 零件影子内', `${vb.inShadow} mm³`],
    ['　其中 影子外余料（可弃）', `${vb.outside} mm³`],
    ['未加工区域数', `${vb.regions.length} 处`],
    ['判定耗时', `${vb.ms} ms`]
  ])}</table>` : '<p>未运行仿真判定（先在第 5 步开始仿真）</p>'}
<h2>四、刀具与刀柄碰撞</h2>
${coll.value ? `<table>${rows([
    ['项目', '值'],
    ['采样点', coll.value.samples],
    ['最小间隙 mm', coll.value.minClearance.toFixed(3)],
    ['刀柄最低 mm', coll.value.holderBottomMin.toFixed(2)],
    ['干涉点数', coll.value.issues.length]
  ])}</table>` + (coll.value.issues.length ? `<p>干涉位置（前 10 条）：</p><table>${rows([['#', 'X', 'Y', 'Z', '说明'], ...coll.value.issues.slice(0, 10).map((i, n) => [n + 1, i.x?.toFixed(2) ?? '-', i.y?.toFixed(2) ?? '-', i.z?.toFixed(2) ?? '-', i.msg ?? ''])])}</table>` : '<p>未发现刀柄干涉。</p>') : '<p>未做碰撞检查。</p>'}
<h2>五、无法加工区域清单</h2>
${vb && vb.regions.length ? `<table>${regRows}</table>` : '<p>无。</p>'}
<h2>六、声明</h2><ul>
<li>判定为 0.5 mm 体素布尔比对，小于 0.5 mm 的特征不会被识别。</li>
<li>本报告仅覆盖 +Z 单装夹三轴工序；多装夹、倒扣、五轴刀轴不在范围内。</li>
<li>过切/未加工为几何结论，可直接复算；装夹刚性、刀具挠曲、热变形、材料牌号需人工确认。</li>
<li>导出时间：${new Date().toLocaleString('zh-CN')}</li>
</ul></body></html>`
  const f = await saveText(`${p.name}_可加工性分析.doc`, html)
  if (f) say(t('可加工性分析报告已导出：{0}', f))
}

async function exportLeftover() {
  if (!vox.value) return
  const why: any = { blocked: '自上而下不可达（需翻面/多轴）', narrow: '刀太大进不去', residual: '残料/步距过大' }
  const lines = [
    `# ${part.value?.name ?? ''} 未加工清单（体素 ${vox.value.cell} mm 布尔）`,
    `# 过切 ${vox.value.gougeVol} mm³ · 未加工 ${vox.value.leftoverVol} mm³ · ${vox.value.regions.length} 处`,
    '# id  体积mm³  原因  包围盒 Xmin,Ymin,Zmin,Xmax,Ymax,Zmax',
    ...vox.value.regions.map((g) => `${g.id}	${g.volume}	${why[g.reason]}	${g.bbox.join(',')}`)
  ]
  const f = await saveText(`${part.value?.name ?? 'part'}_未加工清单.txt`, lines.join('\n'))
  if (f) say(t('未加工清单已导出：{0}', f))
}

async function exportNC(save = false) {
  if (!allSegs.value.length) { say(t('没有刀路可导出，请先生成面铣/清料刀路')); return }
  if (coll.value && coll.value.issues.length && !ignoreCollision.value) {
    say(t('存在刀柄干涉，已阻止导出（勾选“忽略干涉并强制导出”可放行）'))
    step.value = 4
    return
  }
  gcode.value = emitGcode({
    progName: `${part.value?.name ?? 'part'}_face_pocket`,
    stock, machine, tool, params, segments: allSegs.value, partName: part.value?.name ?? '',
    post
  })
  const lines = gcode.value.split('\n').length
  say(t('已生成 NC：{0} 行，原点 {1}', lines, t(originLabel(post.origin))))
  if (timeTotal.value > 0) say(t('单件估算工时：{0}（切削 {1} + 快速/换刀/装夹）', fmtMin(timeTotal.value), fmtMin(timeRows.value.reduce((a, b) => a + b.cutMin, 0))))
  tab.value = 'gcode'
  step.value = 5
  if (save) {
    const name = `${part.value?.name ?? 'part'}_${new Date().toISOString().slice(0, 10)}.nc`
    const p = await saveText(name, gcode.value)
    if (p) say(t('NC 已保存到：{0}', p))
    else say(t('已取消保存'))
  }
}

const gcodeLines = computed(() => gcode.value.split('\n'))
const totalCut = computed(() => ops.value.reduce((s, o) => s + o.cutLength, 0))

/** 每个工序的实际运动（含抬刀/快速/下刀）→ 时间 */
const timeRows = computed(() => ops.value.map((o) => {
  const moves = planMoves({ stock, machine, tool, params, segments: o.segments, post })
  const r = timeOfMoves(moves, params, post)
  return { id: o.id, name: o.name, cutLen: r.cutLen, rapidLen: r.rapidLen, cutMin: r.cutMin, rapidMin: r.rapidMin, totalMin: r.totalMin }
}))
const toolChanges = computed(() => {
  let n = 0, prev = ''
  for (const o of ops.value) { if (o.toolId !== prev) { n++; prev = o.toolId } }
  return Math.max(0, n - 1)
})
const timeTotal = computed(() => {
  const s = timeRows.value.reduce((a, b) => a + b.totalMin, 0)
  return s + (toolChanges.value * post.toolChangeSec) / 60 + post.clampSec / 60
})
const cutTotalMin = computed(() => timeRows.value.reduce((a, b) => a + b.cutMin, 0))
const rapidTotalMin = computed(() => timeRows.value.reduce((a, b) => a + b.rapidMin, 0))
const fmtMin = (m: number) => {
  if (!isFinite(m) || m <= 0) return '—'
  const h = Math.floor(m / 60)
  const mi = m - h * 60
  return h > 0 ? `${h} h ${mi.toFixed(0)} min` : `${mi.toFixed(1)} min`
}
const treeOps = computed(() => ops.value)

onMounted(async () => {
  say(t('CAM Studio 启动 · Vue3 + Three.js + Z 高度场仿真'))
  say(t('内核为纯前端实现：截面切片 / 扫描线绕岛 / 分层 / 后处理，无外部 CAM 依赖'))
  try {
    const st = await getState()
    locked.value = !!st.expired && !st.activated
  } catch { locked.value = false }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F1') { e.preventDefault(); showHelp.value = !showHelp.value }
    if (e.key === 'Escape') showHelp.value = false
  })
  installCopyGuard()
  loadBuiltin()
})

/** 防复制：右键菜单 / 拖拽 / 全选复制快捷键一律拦掉，输入框和 G 代码区除外 */
function installCopyGuard() {
  const editable = (el: EventTarget | null) => {
    const e = el as HTMLElement | null
    return !!e && !!e.closest && !!e.closest('input, textarea, .cbody, .code')
  }
  document.addEventListener('contextmenu', (ev) => ev.preventDefault())
  document.addEventListener('dragstart', (ev) => { if (!editable(ev.target)) ev.preventDefault() })
  document.addEventListener('selectstart', (ev) => { if (!editable(ev.target)) ev.preventDefault() })
  document.addEventListener('keydown', (ev) => {
    const k = ev.key.toLowerCase()
    if (!(ev.ctrlKey || ev.metaKey)) return
    const inField = editable(document.activeElement)
    if (k === 'u' || k === 's' || k === 'p') { ev.preventDefault(); return }
    if ((k === 'a' || k === 'c') && !inField) ev.preventDefault()
  })
}
</script>

<template>
  <div class="app">
    <div class="menubar">
      <img class="logo" src="/icon-256.png" alt="" />
      <span class="brand">CAM Studio</span>
      <div v-for="m in menus" :key="m.label" class="mwrap">
        <span class="menu" :class="{ open: openMenu === m.label }"
              @click.stop="openMenu = openMenu === m.label ? '' : m.label">{{ m.label }}</span>
        <div v-if="openMenu === m.label" class="drop">
          <div v-for="it in m.items" :key="it.t" class="ditem" @click.stop="pickItem(m, it)">{{ it.t }}</div>
        </div>
      </div>
      <span class="spacer"></span>
      <span class="langbtn" @click="toggleLang">{{ lang === 'zh' ? 'EN' : '中文' }}</span>
      <span class="chip">{{ part ? part.name : t('未载入') }}</span>
    </div>

    <div class="toolbar">
      <button @click="openPart">{{ t('载入模型 (STEP/IGES)') }}</button>
      <button @click="step = 1; applyStock()">{{ t('生成毛坯') }}</button>
      <button @click="genFace">{{ t('生成面铣刀路') }}</button>
      <button @click="genPocket">{{ t('生成清料刀路') }}</button>
      <button @click="runSim">{{ t('开始仿真') }}</button>
      <button @click="exportNC(false)">{{ t('生成 G 代码') }}</button>
      <span class="spacer"></span>
      <label class="tgl"><input type="checkbox" v-model="showPath" /> {{ t('刀路') }}</label>
      <label class="tgl"><input type="checkbox" v-model="showSim" /> {{ t('仿真') }}</label>
      <span class="busy" v-if="busy">{{ busy }}</span>
    </div>

    <div class="main">
      <aside class="tree">
        <div class="th">{{ t('加工项目') }}</div>
        <div class="node" :class="{ on: selNode === 'proj' }" @click="selNode = 'proj'">📁 {{ part?.name || t('CNC 项目') }}</div>
        <div class="node" :class="{ on: selNode === 'model' }" @click="selNode = 'model'; step = 0">
          🧊 {{ t('3D模型') }}: {{ part?.name }}.stp
        </div>
        <div class="node" :class="{ on: selNode === 'stock' }" @click="selNode = 'stock'; step = 1">
          📦 {{ t('毛坯') }}: {{ stock.lenX.toFixed(1) }}×{{ stock.lenY.toFixed(1) }}×{{ stock.lenZ.toFixed(1) }}
        </div>
        <div class="node" :class="{ on: selNode === 'fixture' }" @click="selNode = 'fixture'; step = 1">
          🗜 {{ t('夹具') }}: {{ t(fixture.type) }}
        </div>
        <div class="node" :class="{ on: selNode === 'tool' }" @click="selNode = 'tool'; step = 2">
          🔧 {{ t('刀具') }}: {{ t(tool.name) }}
        </div>
        <div class="node" :class="{ on: selNode === 'ops' }" @click="selNode = 'ops'; step = 3">
          ⚙ {{ t('加工工序') }} ({{ ops.length }})
        </div>
        <div v-for="o in treeOps" :key="o.id" class="node sub" :class="{ on: selNode === 'op' + o.id }" @click="selNode = 'op' + o.id; step = 3">
          {{ o.id }}. {{ opTitle(o) }} · {{ (o.covered * 100).toFixed(0) }}%
        </div>
        <div class="node" :class="{ on: selNode === 'nc' }" @click="selNode = 'nc'; step = 5">
          📄 {{ t('G代码') }} {{ gcode ? t('(已生成)') : t('(未生成)') }}
        </div>
      </aside>

      <section class="view">
        <Viewport :part="part" :stock="stock" :segments="allSegs" :sim-mesh="simMesh"
                  :sim-ver="simVer" :tool-pos="toolPos"
                  :tool-dia="tool.diameter" :show-path="showPath" :show-sim="showSim" />
        <div class="hud">
          <div>AABB {{ part ? (part.aabb.max[0] - part.aabb.min[0]).toFixed(1) : 0 }} × {{ part ? (part.aabb.max[1] - part.aabb.min[1]).toFixed(1) : 0 }} × {{ part ? (part.aabb.max[2] - part.aabb.min[2]).toFixed(1) : 0 }} mm</div>
          <div>{{ t('刀路') }} {{ totalCut.toFixed(0) }} mm · {{ t('加工工序') }} {{ ops.length }}</div>
        </div>
      </section>

      <aside class="panel">
        <div class="steps">
          <div v-for="(s, i) in steps" :key="s" class="stp" :class="{ on: step === i, done: step > i }" @click="step = i">
            <b>{{ i + 1 }}</b>{{ s }}
          </div>
        </div>

        <div class="body">
          <!-- 1 模型 -->
          <div v-if="step === 0" class="form">
            <div class="fh">{{ t('模型与特征') }}</div>
            <div class="row" v-if="cadParts.length > 1"><label>{{ t('装配实体') }}</label>
              <select :value="cadIndex" @change="onSolidChange">
                <option v-for="(p, i) in cadParts" :key="i" :value="i">{{ p.name }}（{{ p.stats.triangles }} 三角面）</option>
              </select>
            </div>
            <div class="row"><label>{{ t('零件名') }}</label><span>{{ part?.name }}</span></div>
            <div class="row"><label>{{ t('包围盒 X/Y/Z') }}</label><span>{{ part ? (part.aabb.max[0] - part.aabb.min[0]).toFixed(2) : '-' }} / {{ part ? (part.aabb.max[1] - part.aabb.min[1]).toFixed(2) : '-' }} / {{ part ? (part.aabb.max[2] - part.aabb.min[2]).toFixed(2) : '-' }}</span></div>
            <div class="row"><label>{{ t('面数 / 三角面') }}</label><span>{{ part?.stats.faces }} / {{ part?.stats.triangles }}</span></div>
            <div v-if="part?.stats.cones !== undefined" class="row"><label>{{ t('面类型') }}</label>
              <span>{{ t('平面 {0} / 圆柱 {1} / 圆锥 {2} / 球 {3} / 其它 {4}', part?.stats.planes, part?.stats.cylinders, part?.stats.cones, part?.stats.spheres, part?.stats.others) }}</span>
            </div>
            <div class="row"><label>{{ t('平面 / 圆柱面') }}</label><span>{{ part?.stats.planes }} / {{ part?.stats.cylinders }}</span></div>
            <div class="row"><label>{{ t('体积') }}</label><span>{{ part?.volume }} mm³</span></div>
            <div class="row"><label>{{ t('腔底 Z') }}</label><span>{{ floorZ.toFixed(2) }}</span></div>
            <div class="row"><label>{{ t('圆柱半径') }}</label><span class="tiny">{{ part?.cylRadii.join(', ') }}</span></div>
            <div class="hint">{{ t('顶面(+Z) 为加工基准面；Z 高度场按毛坯范围 190 列网格。') }}</div>
          </div>

          <!-- 2 装夹与毛坯 -->
          <div v-if="step === 1" class="form">
            <div class="fh">{{ t('毛坯定义') }}</div>
            <div class="row"><label>{{ t('毛坯形状') }}</label><select v-model="stock.shape"><option value="box">box</option></select></div>
            <div class="row"><label>{{ t('长度 X (mm)') }}</label><input type="number" step="0.1" v-model.number="stock.lenX" /></div>
            <div class="row"><label>{{ t('宽度 Y (mm)') }}</label><input type="number" step="0.1" v-model.number="stock.lenY" /></div>
            <div class="row"><label>{{ t('高度 Z (mm)') }}</label><input type="number" step="0.1" v-model.number="stock.lenZ" /></div>
            <div class="row"><label>{{ t('原点 X / Y / Z') }}</label><span>{{ stock.ox }} / {{ stock.oy }} / {{ stock.oz }}</span></div>
            <div class="row"><label>{{ t('材料') }}</label>
              <div class="inline">
                <select v-model="stock.material">
                  <option v-for="m in materials" :key="m.id" :value="m.name">{{ t(m.name) }}</option>
                </select>
                <button class="mini" @click="showMat = true">{{ t('编辑…') }}</button>
              </div>
            </div>
            <div class="row"><label>{{ t('毛坯余量 (mm)') }}</label><input type="number" step="0.5" v-model.number="stock.allowance" @change="applyStock" /></div>
            <div class="row"><label>{{ t('顶面余量 (mm)') }}</label><input type="number" step="0.5" v-model.number="stock.topAllowance" @change="applyStock" /></div>
            <button class="primary" @click="applyStock">{{ t('应用毛坯设置') }}</button>

            <div class="fh" style="margin-top:14px">{{ t('夹具') }}</div>
            <div class="row"><label>{{ t('夹具类型') }}</label>
              <select v-model="fixture.type">
                <option value="平口钳(自动夹紧)">{{ t('平口钳(自动夹紧)') }}</option>
                <option value="无夹具(自由状态)">{{ t('无夹具(自由状态)') }}</option>
              </select>
            </div>
            <div class="row"><label>{{ t('夹具总高 (mm)') }}</label><input type="number" step="1" v-model.number="fixture.height" /></div>
            <div class="row"><label>{{ t('安全避让距离 (mm)') }}</label><input type="number" step="1" v-model.number="fixture.safeDist" /></div>
            <div class="row"><label>{{ t('支撑方向') }}</label><span>{{ t(fixture.support) }}</span></div>
            <div class="row"><label>{{ t('夹持 X 最小/最大') }}</label><span>{{ fixture.xMin }} / {{ fixture.xMax }}</span></div>
            <div class="row"><label>{{ t('夹持 Y 最小/最大') }}</label><span>{{ fixture.yMin }} / {{ fixture.yMax }}</span></div>
            <div class="hint">{{ t('刀路与夹持盒 +{0}mm 的干涉判定在 MVP 中仅做提示，未做强干涉拦截。', fixture.safeDist) }}</div>
          </div>

          <!-- 3 刀具 -->
          <div v-if="step === 2" class="form">
            <div class="fh">{{ t('刀具') }}</div>
            <div class="row"><label>{{ t('刀具库') }}</label>
              <div class="inline">
                <select :value="activeToolId" @change="onToolChange">
                  <option v-for="x in tools" :key="x.id" :value="x.id">{{ x.id }} {{ x.name }}（D{{ x.diameter }}）</option>
                </select>
                <button class="mini" @click="showTools = true">{{ t('编辑…') }}</button>
              </div>
            </div>
            <div class="row"><label>{{ t('材质/涂层') }}</label><span>{{ curTool.coating }} · vc 系数 {{ curTool.vcFactor }} · 刀具上限 {{ curTool.maxRpm }} rpm</span></div>
            <div class="row"><label>{{ t('刀具编号') }}</label><span>{{ tool.id }}</span></div>
            <div class="row"><label>{{ t('刀具名') }}</label><span>{{ t(tool.name) }}</span></div>
            <div class="row"><label>{{ t('直径 D (mm)') }}</label><input type="number" step="0.5" v-model.number="tool.diameter" /></div>
            <div class="row"><label>{{ t('刃数') }}</label><input type="number" step="1" v-model.number="tool.flutes" /></div>
            <div class="row"><label>{{ t('刃长 (mm)') }}</label><input type="number" step="1" v-model.number="tool.length" /></div>
            <div class="row"><label>{{ t('悬伸 (mm)') }}</label><input type="number" step="1" v-model.number="tool.stickout" /></div>
            <div class="row"><label>{{ t('刀柄直径 (mm)') }}</label><input type="number" step="1" v-model.number="tool.holderDia" /></div>
            <div class="row"><label>{{ t('最高转速 (rpm)') }}</label><span>{{ machine.maxSpindle }}</span></div>
            <div class="row"><label>{{ t('最大进给 (mm/min)') }}</label><span>{{ machine.maxFeed }}</span></div>
            <div class="row"><label>{{ t('主轴转速 S') }}</label><input type="number" step="100" v-model.number="params.spindle" /></div>
            <div class="row"><label>{{ t('切削进给 F') }}</label><input type="number" step="50" v-model.number="params.feed" /></div>
            <div class="row"><label>{{ t('下刀进给') }}</label><input type="number" step="20" v-model.number="params.plunge" /></div>
            <div class="row"><label>{{ t('进给倍率 (%)') }}</label><input type="number" step="10" min="10" max="200" v-model.number="feedScale" /></div>
            <div class="row" v-if="lastCut && lastCut.P > 0"><label>{{ t('切削功率') }}</label>
              <span :class="{ over: lastCut.clampedP }">
                P {{ lastCut.P }} / {{ lastCut.Pmax }} kW · {{ t('扭矩') }} {{ lastCut.torque }} N·m · kc {{ lastCut.kc }}
                {{ lastCut.clampedP ? t('· 已按功率反推进给') : '' }}
              </span>
            </div>
            <div class="row"><label>{{ t('冷却液') }}</label>
              <div class="inline">
                <select v-model="coolantId">
                  <option v-for="c in coolants" :key="c.id" :value="c.id">{{ t(c.name) }}（×{{ c.factor }}）</option>
                </select>
                <button class="mini" @click="showMatrix = true">{{ t('联动表') }}</button>
              </div>
            </div>
            <div class="btns">
              <button @click="calcFromMaterial">{{ t('按材料计算 S/F') }}</button>
              <button @click="showDrill = true">{{ t('钻孔/攻丝参数表') }}</button>
            </div>
            <div class="hint">{{ t('机床：{0} · {1} · 行程 {2}/{3}/{4} · {5} · 主轴功率 {6} kW', machine.control, t(machine.config), machine.travelX, machine.travelY, machine.travelZ, machine.wcs, machine.power) }}</div>
          </div>

          <!-- 4 工序 -->
          <div v-if="step === 3" class="form">
            <div class="fh">{{ t('加工工序') }}</div>
            <div class="row"><label>{{ t('加工面') }}</label><span>{{ t('顶面(+Z) · Z={0}', partTop.toFixed(2)) }}</span></div>
            <div class="row"><label>{{ t('工序类型') }}</label><span>{{ t('面铣 / 型腔清料') }}</span></div>
            <div class="row"><label>{{ t('步距 / 每层切深') }}</label><input type="number" step="0.5" v-model.number="params.stepover" /></div>
            <div class="row"><label>{{ t('每层切深 (mm)') }}</label><input type="number" step="0.5" v-model.number="params.stepdown" /></div>
            <div class="row"><label>{{ t('行刀角度 (°)') }}</label><input type="number" step="15" v-model.number="params.angle" /></div>
            <div class="row"><label>{{ t('精加工余量 (mm)') }}</label><input type="number" step="0.1" v-model.number="params.finishing" /></div>
            <div class="row"><label>{{ t('安全平面 Z') }}</label><input type="number" step="5" v-model.number="params.safeZ" /></div>
            <div class="row"><label>{{ t('半径补偿') }}</label>
              <select v-model="params.comp">
                <option value="offset">{{ t('几何偏置（刀心轨迹）') }}</option>
                <option value="controller">{{ t('机床 G41 补偿') }}</option>
              </select>
            </div>
            <div class="btns">
              <button class="primary" @click="genFace">{{ t('生成面铣刀路') }}</button>
              <button class="primary" @click="genPocket">{{ t('2.5D 清料（毛坯−零件）') }}</button>
            </div>
            <div class="btns">
              <button @click="genProfile">{{ t('生成轮廓精修刀路') }}</button>
              <button class="primary" @click="genLevelRough">{{ t('3D 等高粗加工（全高分层）') }}</button>
              <button class="primary" @click="genKiriRough">{{ t('3D 粗加工（Kiri 算法）') }}</button>
              <button class="primary" @click="genParallel3d">{{ t('3D 平行精加工（OCL 投影）') }}</button>
              <button class="primary" @click="genThrough">{{ t('外轮廓铣穿（按零件影子外形）') }}</button>
            </div>
            <div class="btns">
              <button @click="analyzeMulti">{{ t('多方向分析（自动挑装夹）') }}</button>
            </div>
            <div class="list" v-if="multiPlan.length">
              <div v-for="d in multiPlan" :key="d.pose.label" class="op">
                <b>{{ d.pose.label }}</b>
                <span>{{ t('切削 {0} mm / 闸门挡 {1} 段 / 真残料 {2} mm³', d.cutLength.toFixed(0), d.dropped, d.cumulative.toFixed(0)) }}</span>
              </div>
            </div>
            <div class="list">
              <div v-for="o in ops" :key="o.id" class="op">
                <b>{{ o.id }}</b> <span>{{ opTitle(o) }} — {{ t('{0} 层 / 岛 {1} / 覆盖率 {2}% / {3} mm', o.levels, o.islands, (o.covered * 100).toFixed(1), o.cutLength.toFixed(0)) }}</span>
                <span v-if="o.untrusted" class="warn"> · {{ t('{0} 点不可信', o.untrusted) }}</span>
              </div>
              <div v-if="!ops.length" class="hint">{{ t('还没有工序') }}</div>
            </div>
          </div>

          <!-- 5 仿真 -->
          <div v-if="step === 4" class="form">
            <div class="fh">{{ t('验证与仿真') }}</div>
            <div class="row"><label>{{ t('仿真方式') }}</label><span>{{ t('Z 高度场（扫描线 Z-buffer）') }}</span></div>
            <div class="row"><label>{{ t('网格') }}</label><span>{{ t('190 列（自适应行数）') }}</span></div>
            <div class="row"><label>{{ t('刀路总长') }}</label><span>{{ totalCut.toFixed(0) }} mm</span></div>
            <div class="row"><label>{{ t('预计切削时间') }}</label><span>{{ fmtMin(cutTotalMin) }}</span></div>
            <div class="row"><label>{{ t('毛坯顶 / 腔底 Z') }}</label><span>{{ stockTop.toFixed(2) }} / {{ floorZ.toFixed(2) }}</span></div>
            <div class="btns">
              <button class="primary" @click="runSim">{{ simPlaying ? t('重新仿真') : t('开始仿真') }}</button>
              <button @click="toggleSimPlay">{{ simDone ? t('重播') : (simPlaying ? t('暂停') : t('继续')) }}</button>
            </div>
            <div class="progress"><i :style="{ width: (simProgress * 100).toFixed(1) + '%' }"></i></div>
            <div class="row"><label>{{ t('仿真进度') }}</label>
              <span>{{ (simProgress * 100).toFixed(0) }}% · {{ t('段 {0}', Math.min(simIdx, simTotal)) }} / {{ simTotal }}{{ simDone ? ' · ' + t('已完成') : '' }}</span>
            </div>
            <div v-if="vox" class="gouge" :class="{ bad: vox.gougeVol > 0 }">
              <span v-if="vox.gougeVol <= 0">✓ {{ t('体素判定：无过切') }}</span>
              <span v-else>⚠ {{ t('体素判定：过切 {0} mm³（红色）', vox.gougeVol) }}</span>
              <span v-if="vox.real > 0" class="void">· {{ t('真残料 {0} mm³（{1} 处）', vox.real, vox.regions.filter((g: any) => g.real > 1).length) }}</span>
              <span v-if="vox.skin > 0" class="hint"> · {{ t('余量皮 {0} mm³（≤{1} mm，精加工余量，不计入）', vox.skin, vox.skinMm) }}</span>
            </div>
            <div v-if="vox && vox.regions.length" class="list">
              <div v-for="g in vox.regions.slice(0, 8)" :key="g.id" class="op">
                <span>{{ t('残料 #{0}', g.id) }} — {{ t('真残料 {0} / 余量皮 {1}', g.real, g.skin) }} mm³ ·
                  {{ g.reason === 'blocked' ? t('自上而下不可达') : g.reason === 'narrow' ? t('刀太大进不去') : t('残料') }}</span>
                <span class="void"> bbox {{ g.bbox.join(', ') }}</span>
              </div>
              <button @click="exportLeftover">{{ t('导出未加工清单') }}</button>
            </div>
            <div class="btns">
              <button class="primary" @click="exportReport">{{ t('导出可加工性分析报告（.doc）') }}</button>
            </div>
            <div v-if="gouge" class="hint">{{ t('高度场参考：{0} 格低于设计面 / {1} mm² · 倒扣 {2} 格', gouge.cells, gouge.area, gouge.undercut) }}</div>
            <div class="hint">{{ t('结果模型带竖直侧壁：相邻格子有高差就补一片墙面；红色 = 低于设计面。') }}</div>
            <div class="row"><label>{{ t('仿真节奏') }}</label>
              <select v-model="simPreset">
                <option value="real10">{{ t('真实 ×10（快 10 倍）') }}</option>
                <option value="real30">{{ t('真实 ×30') }}</option>
                <option value="real60">{{ t('真实 ×60（1 秒 = 1 分钟机床时间）') }}</option>
                <option value="real300">{{ t('真实 ×300') }}</option>
                <option value="s1500">{{ t('固定 1500 mm/s（示意）') }}</option>
                <option value="s3000">{{ t('固定 3000 mm/s（示意）') }}</option>
              </select>
            </div>
            <div class="hint">{{ t('真实节奏按每段实际速度推进：切削走 F、下刀走下刀进给、空行程走快速速度。') }}</div>
            <div class="btns"><button @click="runCollision">{{ t('运行刀柄碰撞检测') }}</button></div>
            <div v-if="coll" class="list">
              <div v-if="!coll.issues.length" class="okline">
                ✓ {{ t('无干涉：刀柄全程安全') }} · 最小余量 {{ coll.minClearance.toFixed(1) }} mm · 采样 {{ coll.samples }}
              </div>
              <div v-for="i in coll.issues" :key="i.kind" class="warnline">
                {{ t('干涉 [{0}]：{1} 处，最深 Z={2}，位置 ({3}, {4})', i.kind, i.count, i.worstZ.toFixed(1), i.at[0].toFixed(1), i.at[1].toFixed(1)) }}
              </div>
              <label class="tgl" style="margin-top:8px"><input type="checkbox" v-model="ignoreCollision" /> {{ t('忽略干涉并强制导出') }}</label>
            </div>
            <div class="hint">{{ t('仿真只做材料去除，不做刀具/刀柄碰撞；上机前仍需空运行。') }}</div>
          </div>

          <!-- 6 输出 -->
          <div v-if="step === 5" class="form">
            <div class="fh">{{ t('加工时间估算') }}</div>
            <div class="tt" v-if="timeRows.length">
              <div class="ttr tth">
                <span>#</span><span>{{ t('工序') }}</span><span>{{ t('切削') }}</span><span>{{ t('快速') }}</span><span>{{ t('小计') }}</span>
              </div>
              <div class="ttr" v-for="r in timeRows" :key="r.id">
                <span>{{ r.id }}</span><span class="nm">{{ r.name }}</span>
                <span>{{ r.cutMin.toFixed(1) }}</span><span>{{ r.rapidMin.toFixed(1) }}</span><span>{{ r.totalMin.toFixed(1) }}</span>
              </div>
            </div>
            <div class="ttsum">
              <div><label>{{ t('切削') }}</label><b>{{ fmtMin(cutTotalMin) }}</b></div>
              <div><label>{{ t('快速移动') }}</label><b>{{ fmtMin(rapidTotalMin) }}</b></div>
              <div><label>{{ t('换刀 {0} 次', toolChanges) }}</label><b>{{ fmtMin(toolChanges * post.toolChangeSec / 60) }}</b></div>
              <div><label>{{ t('装夹/复位') }}</label><b>{{ fmtMin(post.clampSec / 60) }}</b></div>
            </div>
            <div class="bigtime">{{ t('单件工时') }} <b>{{ fmtMin(timeTotal) }}</b></div>

            <div class="fh">{{ t('上机设置') }}</div>
            <div class="row"><label>{{ t('原点') }}</label>
              <select v-model="post.origin">
                <option value="corner-top">{{ t('毛坯角 · 顶面') }}</option>
                <option value="corner-bottom">{{ t('毛坯角 · 底面') }}</option>
                <option value="center-top">{{ t('毛坯中心 · 顶面') }}</option>
                <option value="center-bottom">{{ t('毛坯中心 · 底面') }}</option>
              </select>
            </div>
            <div class="hint">{{ t(originLabel(post.origin)) }}</div>
            <div class="row"><label>{{ t('刀长补偿') }}</label>
              <label class="chk"><input type="checkbox" v-model="post.toolComp" /><span>{{ t('输出 T / M06 / G43 H（需刀库刀长表）') }}</span></label>
            </div>
            <div class="row"><label>{{ t('冷却液') }}</label>
              <label class="chk"><input type="checkbox" v-model="post.coolant" /><span>{{ t('输出 M08 / M09') }}</span></label>
            </div>
            <div class="row"><label>{{ t('斜插下刀') }}</label>
              <label class="chk"><input type="checkbox" v-model="post.ramp" /><span>{{ t('钢件推荐，铝件可关') }}</span></label>
            </div>
            <div class="row"><label>{{ t('快速速度 (mm/min)') }}</label><input type="number" step="1000" v-model.number="post.rapidRate" /></div>
            <div class="row"><label>{{ t('换刀时间 (s)') }}</label><input type="number" step="5" v-model.number="post.toolChangeSec" /></div>
            <div class="row"><label>{{ t('装夹时间 (min)') }}</label><input type="number" step="0.5" v-model.number="post.clampSec" /></div>

            <div class="fh">{{ t('输出') }}</div>
            <div class="row"><label>{{ t('程序名') }}</label><span>{{ part?.name }}_face_pocket</span></div>
            <div class="row"><label>{{ t('行数') }}</label><span>{{ gcode ? gcodeLines.length : 0 }}</span></div>
            <div class="row"><label>{{ t('控制器') }}</label><span>{{ machine.control }}</span></div>
            <div class="btns">
              <button class="primary" @click="exportNC(false)">{{ t('生成 G 代码') }}</button>
              <button @click="exportNC(true)">{{ t('导出 .nc 文件…') }}</button>
            </div>
            <div class="warn">{{ t('上机前：空运行抬 Z100 → 单段 1% 倍率 → 首件留 0.3 mm 余量。仿真只验证顶面材料去除，不验证侧壁过切。') }}</div>
          </div>
        </div>
      </aside>
    </div>

    <footer class="console">
      <div class="ctabs">
        <span :class="{ on: tab === 'gcode' }" @click="tab = 'gcode'">{{ t('G代码') }}</span>
        <span :class="{ on: tab === 'log' }" @click="tab = 'log'">{{ t('日志') }}</span>
        <span class="sp"></span>
        <span class="exp" @click="exportNC(true)">{{ t('导出 .nc') }}</span>
        <span class="exp" @click="exportNC(false)">{{ t('重新生成') }}</span>
      </div>
      <div class="cbody">
        <pre v-if="tab === 'gcode'">{{ gcode || t('（尚未生成，点“生成 G 代码”）') }}</pre>
        <pre v-else>{{ log.join('\n') }}</pre>
      </div>
    </footer>

    <div v-if="showStepTip" class="tipwrap" @click.self="showStepTip = false">
      <div class="tipbox">
        <div class="tip-h">{{ t('这个文件是 STEP，需要先转换') }}</div>
        <p>{{ t('软件在浏览器内核里跑，读的是转换后的 JSON（STEP → OCC 解析 → JSON）。STEP 原件需要先离线转换一次：') }}</p>
        <pre>python tools/step2json.py "{{ stepTipPath }}" "public/data/part.json"</pre>
        <p>{{ t('转换完，再点「载入 STEP 模型」选择那个 .json 文件即可（.json 可直接载入）。') }}</p>
        <div class="tip-btns">
          <button class="primary" @click="copyCmd">{{ t('复制命令') }}</button>
          <button @click="showStepTip = false">{{ t('知道了') }}</button>
        </div>
      </div>
    </div>

    <MaterialDialog v-if="showMat" :list="materials" :current="stock.material"
                    @close="showMat = false" @saved="onMatSaved" />
    <ToolDialog v-if="showTools" :list="tools" :current="activeToolId"
                @close="showTools = false" @saved="onToolsSaved" />
    <MatrixDialog v-if="showMatrix" :mats="materials" :coolants="coolants"
                  :dia="tool.diameter" :flutes="tool.flutes"
                  :max-spindle="machine.maxSpindle" :max-feed="machine.maxFeed"
                  :tool-factor="curTool.vcFactor" :tool-max-rpm="curTool.maxRpm"
                  :tool-name="curTool.name" :cur-mat="stock.material" :cur-coolant="coolantId"
                  :ap="params.stepdown" :ae="params.stepover" :p-avail="pAvail" :feed-scale="feedScale"
                  @close="showMatrix = false" @apply="onMatrixApply" />
    <DrillDialog v-if="showDrill" :mats="materials" :dia="tool.diameter" :pitch="1.25"
                 :max-spindle="machine.maxSpindle" :max-feed="machine.maxFeed"
                 :tool-factor="curTool.vcFactor" :coolant-factor="curCoolant.factor"
                 :tool-max-rpm="curTool.maxRpm" :cur-mat="stock.material"
                 @close="showDrill = false" @apply="onDrillApply" />
    <HelpDialog v-if="showHelp" @close="showHelp = false" />
    <LicenseGate v-if="locked" @activated="locked = false" />
  </div>
</template>
