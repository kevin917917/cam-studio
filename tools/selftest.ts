/** 计算内核自检：不依赖浏览器，直接跑核心模块并断言结果 */
import { readFileSync } from 'node:fs'
import { sliceZ, area, pointInLoop, materialArea, nestingDepth } from '../src/core/slice'
import { buildOp, buildClearOp, rasterLoops, rectLoop } from '../src/core/toolpath'
import { ZMap, rasterizeTop, resultGeometry, makeInside } from '../src/core/sim'
import { emitGcode, planMoves, timeOfMoves, originShift, moveLen, moveRate } from '../src/core/gcode'
import type { PostOptions } from '../src/core/types'
const POST: PostOptions = {
  origin: 'corner-top', toolComp: true, coolant: true, ramp: false,
  rapidRate: 15000, toolChangeSec: 15, clampSec: 3
}
import { offsetLoop, buildProfileOp } from '../src/core/offset'
import { checkHolder } from '../src/core/collision'
import { calcCutting, spindleFor, buildMatrix, drillCalc, tapCalc, DEFAULT_MATERIALS, DEFAULT_COOLANTS, type Material } from '../src/core/materials'
import { DEFAULT_TOOLS } from '../src/core/tools'
import { makeTopGrid, filterReachable } from '../src/core/reach'
import { voxelCheck } from '../src/core/voxel'
import { roughKiri } from '../src/core/roughKiri'
import type { PartData, Segment, Stock, Tool, Machine, OpParams } from '../src/core/types'

const parts = JSON.parse(readFileSync('public/data/xr_box.json', 'utf8')) as PartData
let pass = 0
let fail = 0
const rows: string[] = []

function ok(name: string, cond: boolean, detail: string) {
  if (cond) { pass++; rows.push(`  PASS  ${name}   ${detail}`) }
  else { fail++; rows.push(`  FAIL  ${name}   ${detail}`) }
}
function near(a: number, b: number, tol: number) { return Math.abs(a - b) <= tol }

const tool: Tool = { id: 'T1003', name: 'x', type: 'flat', diameter: 6, flutes: 3, length: 20, stickout: 35, holderDia: 16 }
const params: OpParams = { faceZ: 41, stepdown: 2, stepover: 2, finishing: 0.3, angle: 0, safeZ: 63, feed: 1200, plunge: 200, spindle: 6000, comp: 'offset' }

// ---------- 1 包围盒 / 毛坯 ----------
const a = parts.aabb
const alw = 5, topA = 2
const lenX = +(a.max[0] - a.min[0] + 2 * alw).toFixed(2)
const lenY = +(a.max[1] - a.min[1] + 2 * alw).toFixed(2)
const lenZ = +(a.max[2] - a.min[2] + topA).toFixed(2)
ok('M1 毛坯尺寸', near(lenX, 139, 0.01) && near(lenY, 82, 0.01) && near(lenZ, 43, 0.01), `${lenX}×${lenY}×${lenZ}`)
ok('M1 毛坯原点', near(a.min[0] - alw, -69.5, 0.01) && near(a.min[1] - alw, -41, 0.01) && near(a.min[2], 0, 0.01),
  `${(a.min[0] - alw).toFixed(2)}, ${(a.min[1] - alw).toFixed(2)}, ${a.min[2].toFixed(2)}`)
ok('M1 体积', near(parts.volume, 77880.1, 1), `${parts.volume} mm³`)

// ---------- 2 切片 ----------
const floor = 2.0
const ceilLoops = sliceZ(parts, floor - 1e-3)
const ceilArea = materialArea(ceilLoops)
ok('M2 腔底切片为实体', ceilLoops.length >= 1 && ceilArea > 9000 && ceilArea <= 9288,
  `环 ${ceilLoops.length} 个，材料面积 ${ceilArea.toFixed(0)} mm²（129×72=9288，圆角占 ${(9288 - ceilArea).toFixed(0)}）`)

const midLoops = sliceZ(parts, 20)
const midMat = materialArea(midLoops)
ok('M2 中段切片为环', midLoops.length >= 2 && midMat > 1000 && midMat < 9288,
  `环 ${midLoops.length} 个，材料面积 ${midMat.toFixed(0)} mm²（腔体已被挖空）`)
ok('M2 嵌套深度', nestingDepth(midLoops).filter((d) => d === 0).length === 1,
  `外轮廓 1 个，其余为深度 1 的岛`)

let crossSegs = 0
for (let z = 3; z < 40; z += 5) crossSegs += sliceZ(parts, z).length
ok('M2 多高度切片稳定', crossSegs > 0, `3..40mm 共 ${crossSegs} 个环`)

// ---------- 3 绕岛（合成几何：100 方框 + 40..60 方孔） ----------
const square = rectLoop(0, 0, 100, 100)
const hole = rectLoop(40, 40, 60, 60)
const rr = rasterLoops([square, hole], 0, 5, 3, 0)
let crossingHole = 0
for (const s of rr.segs) {
  if (s.kind !== 'cut') continue
  for (let k = 1; k < 10; k++) {
    const x = s.x1 + (s.x2 - s.x1) * k / 10
    const y = s.y1 + (s.y2 - s.y1) * k / 10
    if (x > 41 && x < 59 && y > 41 && y < 59) crossingHole++
  }
}
ok('M3 合成：刀路不进孔', crossingHole === 0, `穿孔采样点 ${crossingHole} 个`)
ok('M3 合成：覆盖率合理', rr.covered > 0.7 && rr.covered <= 1, `覆盖率 ${(rr.covered * 100).toFixed(1)}%`)

// ---------- 4 面铣 ----------
const stockRect = rectLoop(-69.5, -41, 69.5, 41)
const face = buildOp('face', parts, { zTop: 43, zBottom: 41, fixed: [stockRect] }, tool, params, 1)
ok('M4 面铣层数', face.levels === 1, `${face.levels} 层（43→41，切深 2）`)
ok('M4 面铣长度', face.cutLength > 3000 && face.cutLength < 8000, `${face.cutLength.toFixed(0)} mm`)
ok('M4 面铣 z 值', face.segments.every((s) => s.z1 === 41 && s.z2 === 41), '全部在 Z=41')

// ---------- 5 清料 ----------
const clear = buildClearOp(parts, stockRect, 43, a.min[2], tool, params)
const expLayers = Math.ceil((43 - 0) / 2) - 1   // 最后一层 z=0 无材料，实际 21 层
ok('M5 清料层数', clear.levels === expLayers, `${clear.levels} 层（43→1，切深 2，末层 z=0 空层跳过）`)
ok('M5 清料长度', clear.cutLength > 50000 && clear.cutLength < 120000, `${clear.cutLength.toFixed(0)} mm`)
const outRange = clear.segments.filter((s) =>
  s.x1 < -69.5 - 6 || s.x1 > 69.5 + 6 || s.y1 < -41 - 6 || s.y1 > 41 + 6 ||
  s.x2 < -69.5 - 6 || s.x2 > 69.5 + 6 || s.y2 < -41 - 6 || s.y2 > 41 + 6).length
ok('M5 刀路不出毛坯', outRange === 0, `越界段 ${outRange} 个`)

// 抽样：切削中点不得落在零件实体里
let inside = 0, sampled = 0
const cuts = clear.segments.filter((s) => s.kind === 'cut')
for (let i = 0; i < cuts.length; i += Math.max(1, Math.floor(cuts.length / 120))) {
  const s = cuts[i]
  const mx = (s.x1 + s.x2) / 2, my = (s.y1 + s.y2) / 2
  const loops = sliceZ(parts, s.z1 - 1e-3)
  if (!loops.length) continue
  let cnt = 0
  for (const l of loops) if (pointInLoop([mx, my], l)) cnt++
  sampled++
  if (cnt % 2 === 1) inside++   // 奇偶=在零件材料内
}
ok('M5 清料不切零件', inside === 0, `抽样 ${sampled} 段，落在实体内的 ${inside} 段`)

// ---------- 6 仿真 ----------
const zm = new ZMap(-69.5, -41, 69.5, 41, 43, 190)
const one: Segment[] = [{ x1: -30, y1: 0, z1: 35, x2: 30, y2: 0, z2: 35, kind: 'cut' }]
zm.carve(one, 3)
const g = zm.geometry()
let hit = 0, low = 0
for (let i = 0; i < zm.h.length; i++) { if (zm.h[i] < 43) hit++; if (zm.h[i] < 35) low++ }
ok('M6 仿真切出材料', hit > 100 && low === 0, `降低格点 ${hit}，低于刀底 ${low}`)
ok('M6 仿真最低高度', near(g.zmin, 35, 0.001), `min Z = ${g.zmin}`)
ok('M6 网格尺寸', zm.nx === 190 && zm.ny > 50, `${zm.nx}×${zm.ny}`)

const zm2 = new ZMap(-69.5, -41, 69.5, 41, 43, 190)
zm2.carve(clear.segments, 3)
const g2 = zm2.geometry()
ok('M6 全刀路仿真', g2.zmin >= 0 && g2.zmin <= 3, `min Z = ${g2.zmin.toFixed(2)}`)

// ---------- 7 后处理 ----------
const stock: Stock = { shape: 'box', lenX, lenY, lenZ, ox: -69.5, oy: -41, oz: 0, allowance: 5, topAllowance: 2, material: '铝合金6061', state: '' }
const machine: Machine = { control: 'FANUC 0i-MF', config: '3轴(立式加工中心)', wcs: 'G54', travelX: 500, travelY: 400, travelZ: 350, maxSpindle: 10000, maxFeed: 8000, power: 7.5 }
const segs = [...face.segments, ...clear.segments]
const nc = emitGcode({ progName: 'selftest', stock, machine, tool, params, segments: segs, partName: 'part', post: POST })
const lines = nc.split('\n')
ok('M7 NC 头尾', lines[0] === '%' && lines[1] === 'O0001' && lines[lines.length - 2] === '%' || lines[lines.length - 1] === '%',
  `${lines.length} 行`)
ok('M7 初始化指令', nc.includes('N10 G17 G21 G40 G49 G80 G90') && nc.includes('G54') && nc.includes('M30'), 'G17/G21/G54/M30 齐全')
ok('M7 无 NaN', !/NaN|undefined|Infinity/.test(nc), '无非数值')
const bad = lines.filter((l) => {
  if (!/^G[01] /.test(l)) return false
  if (l.includes('G43')) return false      // 刀长补偿定位行：G0 G43 H1003 Z..
  const toks = l.slice(3).trim().split(/\s+/)
  return toks.some((tk) => !/^[XYZF]-?\d+(\.\d+)?$/.test(tk))
}).length
ok('M7 坐标行合法', bad === 0, `异常行 ${bad}`)
const xs = [...nc.matchAll(/X(-?\d+\.\d+)/g)].map((m) => +m[1])
ok('M7 坐标范围（毛坯角原点）', Math.min(...xs) > -1 && Math.max(...xs) < stock.lenX + 1,
  `X ∈ [${Math.min(...xs).toFixed(1)}, ${Math.max(...xs).toFixed(1)}]，毛坯长 ${stock.lenX}`)

// ---------- 8 确定性 ----------
const again = emitGcode({ progName: 'selftest', stock, machine, tool, params, segments: segs, partName: 'part', post: POST })
const clear2 = buildClearOp(parts, stockRect, 43, a.min[2], tool, params)
ok('M8 后处理确定性', again === nc, '两次输出逐字节相同')
ok('M8 刀路确定性', clear2.cutLength === clear.cutLength && clear2.segments.length === clear.segments.length,
  `两次长度均 ${clear.cutLength.toFixed(1)} mm`)

// ---------- 9 半径补偿（几何偏置） ----------
const sq = rectLoop(0, 0, 100, 100)
const off = offsetLoop(sq, -3)
const offArea = off.reduce((s, l) => s + Math.abs(area(l)), 0)
ok('M9 向内偏置 3mm', off.length === 1 && near(offArea, 94 * 94, 40), `面积 ${offArea.toFixed(0)} mm²（94²=8836）`)
const out2 = offsetLoop(sq, 3)
const outArea = out2.reduce((s, l) => s + Math.abs(area(l)), 0)
ok('M9 向外偏置 3mm', near(outArea, 106 * 106, 60), `面积 ${outArea.toFixed(0)} mm²（106²=11236）`)

const prof = buildProfileOp(parts, 41, 2, tool, params)
ok('M10 轮廓精修层数', prof.levels > 0 && prof.levels <= 21, `${prof.levels} 层，偏置 ${prof.offsetMm.toFixed(2)} mm`)
ok('M10 轮廓精修长度', prof.cutLength > 300, `${prof.cutLength.toFixed(0)} mm`)
const profOuter = sliceZ(parts, 20).reduce((x, y) => (Math.abs(area(y)) > Math.abs(area(x)) ? y : x))
let outside = 0
for (const s of prof.segments) {
  if (s.z1 > 20.5 || s.z1 < 19.5) continue
  if (!pointInLoop([s.x1, s.y1], profOuter)) outside++
}
ok('M10 轮廓在零件内', outside === 0, `越界点 ${outside}`)

// ---------- 11 刀柄碰撞 ----------
const fx = { type: 'x', height: 50, safeDist: 10, support: 'x', xMin: -20, xMax: 0, yMin: -30, yMax: 30 }
const longTool = { ...tool, length: 60 }
const shortTool = { ...tool, length: 3 }
const repLong = checkHolder(parts, stock, longTool, fx, [...face.segments, ...clear.segments])
ok('M11 长刀无干涉', repLong.issues.length === 0, `采样 ${repLong.samples}，最小余量 ${repLong.minClearance.toFixed(1)} mm`)
const repShort = checkHolder(parts, stock, shortTool, fx, [...face.segments, ...clear.segments])
ok('M11 短刀报干涉', repShort.issues.length > 0, repShort.issues.map((i) => `${i.kind}×${i.count}`).join(', '))
ok('M11 干涉定位', repShort.issues.some((i) => i.worstZ < 41 && i.at.length === 2), '给出最深 Z 与坐标')

// ---------- 12 机床 G41 补偿 ----------
const nc41 = emitGcode({ progName: 't', stock, machine, tool, params: { ...params, comp: 'controller' }, segments: face.segments, partName: 'p', post: POST })
ok('M12 G41 输出', nc41.includes('G41 D1') && nc41.includes('G40'), '含 G41 D1 与 G40')
const ncOff = emitGcode({ progName: 't', stock, machine, tool, params, segments: face.segments, partName: 'p', post: POST })
ok('M12 刀心轨迹不带 G41', !ncOff.includes('G41'), '几何偏置模式不含 G41')

// ---------- 13 材料库与切削参数 ----------
const al = DEFAULT_MATERIALS[0]           // 铝合金6061: vc 300, fz 0.05
const st45 = DEFAULT_MATERIALS[1]         // 45钢:       vc 90,  fz 0.04
ok('M13 转速公式 n=1000vc/(πD)', spindleFor(al, 6) === 15915, `D6 铝: ${spindleFor(al, 6)} rpm（理论 15915）`)
ok('M13 转速限幅', calcCutting(al, 6, 3, 10000, 8000).n === 10000 && calcCutting(al, 6, 3, 10000, 8000).clampedN,
  '铝 D6 超 10000 → 截断到 10000')
const c45 = calcCutting(st45, 6, 3, 10000, 8000)
ok('M13 进给 F=fz·z·n', c45.n === 4775 && c45.f === 573, `45钢 D6: n=${c45.n}, F=${c45.f} mm/min`)
ok('M13 计算链条可读', c45.formula.includes('1000×90') && c45.formula.includes('573'), c45.formula)
ok('M13 材料默认值合法', DEFAULT_MATERIALS.every((m) => m.vc > 0 && m.fz > 0 && m.name), `${DEFAULT_MATERIALS.length} 种`)

// ---------- 14 刀具系数 · 冷却液联动 ----------
const tiAlN = DEFAULT_TOOLS[0]   // vc 1.15, maxRpm 12000
const hss = DEFAULT_TOOLS[3]     // vc 0.45, maxRpm 4000
const oil = DEFAULT_COOLANTS.find((c) => c.id === 'oil')!
const c2 = calcCutting(al, 6, 3, 10000, 8000, tiAlN.vcFactor, oil.factor, tiAlN.maxRpm)
ok('M14 有效 vc = 材料×刀具×冷却液', Math.abs(c2.vcEff - 396.75) < 0.1, `300×1.15×1.15 = ${c2.vcEff} m/min`)
ok('M14 刀具系数叠加进转速', Math.abs(c2.nRaw - 21046) <= 2, `n 理论 ${c2.nRaw} rpm（基准 15915 → 提速）`)
ok('M14 转速按 min(刀具,机床) 限幅', c2.n === 10000 && c2.clampedN, `截断到 ${c2.n} rpm`)
const c3 = calcCutting(al, 8, 4, 10000, 8000, hss.vcFactor, 1, hss.maxRpm)
ok('M14 高速钢低系数低上限', c3.vcEff === 135 && c3.n === 4000 && c3.clampedN,
  `vc ${c3.vcEff} m/min → 理论 ${c3.nRaw} rpm，按刀具上限 ${hss.maxRpm} 截断`)
const mx = buildMatrix(DEFAULT_MATERIALS.slice(0, 2), DEFAULT_COOLANTS, 6, 3, 10000, 8000, tiAlN.vcFactor, tiAlN.maxRpm)
ok('M14 联动表尺寸', mx.length === 2 && mx[0].cells.length === DEFAULT_COOLANTS.length,
  `${mx.length} 材料 × ${mx[0].cells.length} 冷却液`)
ok('M14 冷却液影响转速', mx[0].cells[0].vcEff !== mx[0].cells[2].vcEff,
  `干切 vc ${mx[0].cells[0].vcEff} vs 切削油 vc ${mx[0].cells[2].vcEff}`)
ok('M14 联动表标注限幅', mx[0].cells.some((c) => c.clamped) && mx[0].cells.every((c) => c.n > 0 && c.f > 0),
  '铝 D6 全列限幅且数值为正')
ok('M14 刀具库默认项完整', DEFAULT_TOOLS.every((x) => x.vcFactor > 0 && x.maxRpm > 0 && x.diameter > 0 && x.coating),
  DEFAULT_TOOLS.map((x) => `${x.id}:${x.vcFactor}`).join(' '))
// 45钢 + 刀具 1.3 + 切削油 1.15：vc 134.5 → n 7135（未触限）→ F 856
const c4 = calcCutting(st45, 6, 3, 10000, 8000, 1.3, 1.15, 12000)
ok('M14 三段链条数值闭合', c4.vcEff === 134.5 && c4.n === 7135 && c4.f === 856 && !c4.clampedN,
  `${c4.vcEff} m/min → ${c4.n} rpm → F ${c4.f}`)

// ---------- 15 切削力/功率校核 + 钻孔攻丝 ----------
const heavy: Material = { id: 't', name: '重载测试', vc: 300, fz: 0.1, kc: 2400, vcDrill: 100, fDrill: 0.1 }
const c6 = calcCutting(heavy, 6, 3, 10000, 8000, 1, 1, 12000, { ap: 20, ae: 6 }, 6)
// n=10000, F=3000, P=6×20×3000×2400/6e7=14.4 kW > 6 → F 反推到 1250
ok('M15 功率超限反推进给', c6.clampedP && c6.f === 1250, `F ${c6.fRaw} → ${c6.f} mm/min`)
ok('M15 反推后 P 恰好用满', Math.abs(c6.P - 6) < 0.01, `P = ${c6.P} kW / 可用 ${c6.Pmax} kW`)
ok('M15 扭矩 M=9550P/n', Math.abs(c6.torque - 5.73) < 0.02, `M = ${c6.torque} N·m`)
const c7 = calcCutting(heavy, 6, 3, 10000, 8000, 1, 1, 12000, { ap: 20, ae: 6 }, 6, 50)
ok('M15 进给倍率参与校核', c7.fRaw === 1500 && c7.f === 1250 && c7.clampedP, `50% → F ${c7.fRaw}，仍被功率压到 ${c7.f}`)
const c8 = calcCutting(DEFAULT_MATERIALS[0], 6, 3, 10000, 8000, 1, 1, 12000, { ap: 2, ae: 2 }, 6)
ok('M15 轻切不触发限幅', !c8.clampedP && c8.P > 0 && c8.P < 1, `P = ${c8.P} kW（余量充足）`)
const dl = drillCalc(DEFAULT_MATERIALS[0], 6, 10000)
ok('M15 钻孔 n/F', dl.n === 6366 && dl.f === 573, `D6 铝：n=${dl.n} rpm，F=${dl.f} mm/min`)
const tp = tapCalc(DEFAULT_MATERIALS[0], 6, 1.25, 10000)
ok('M15 攻丝 F=n×螺距', tp.n === 3183 && tp.f === 3979, `M6×1.25：n=${tp.n} rpm，F=${tp.f} mm/min`)
ok('M15 攻丝 vc 为钻孔一半', tp.vcEff === dl.vcEff / 2, `${tp.vcEff} vs ${dl.vcEff}`)
const tpHi = tapCalc(DEFAULT_MATERIALS[0], 6, 1.25, 1000)
ok('M15 攻丝受机床上限', tpHi.n === 1000 && tpHi.clampedN && tpHi.f === 1250, `限到 ${tpHi.n} rpm → F ${tpHi.f}`)

// ---------- 16 上机设置（原点/刀长补偿/冷却/斜插）+ 加工时间 ----------
const mvCorner = planMoves({ stock, machine, tool, params, segments: face.segments, post: POST })
const cutMv = mvCorner.filter((m) => m.kind === 'cut')
const cutX = cutMv.flatMap((m) => [m.x2])
const zs = cutMv.map((m) => m.z2)
ok('M16 原点=毛坯角 → X 从 0 起', Math.min(...cutX) >= -0.01 && Math.max(...cutX) <= stock.lenX + 0.01,
  `X ${Math.min(...cutX).toFixed(1)} ~ ${Math.max(...cutX).toFixed(1)}（毛坯 ${stock.lenX}）`)
ok('M16 原点=顶面 → 切削面 Z≈0', Math.max(...zs) < 1, `切削 Z 最大 ${Math.max(...zs).toFixed(2)}（应为 0 或负）`)
const shiftC = originShift(stock, 'center-bottom')
ok('M16 中心/底面对照', Math.abs(shiftC.x0) < 1e-6 && Math.abs(shiftC.z0) < 1e-6, `x0=${shiftC.x0} z0=${shiftC.z0}`)

const ncCorner = emitGcode({ progName: 't', stock, machine, tool, params, segments: face.segments, partName: 'p', post: POST })
ok('M16 刀号与刀长补偿', ncCorner.includes('T1003') && ncCorner.includes('M06') && ncCorner.includes('G43 H1003'),
  'T1003 / M06 / G43 H1003 齐全')
ok('M16 冷却 M08/M09', ncCorner.includes('M08') && ncCorner.includes('M09'), '开冷却')
ok('M16 原点写进注释', ncCorner.includes('X0Y0 = 毛坯左下角'), '程序头声明对刀点')
const ncNoComp = emitGcode({ progName: 't', stock, machine, tool, params, segments: face.segments, partName: 'p', post: { ...POST, toolComp: false, coolant: false } })
ok('M16 可关刀长补偿/冷却', !ncNoComp.includes('G43') && !ncNoComp.includes('M06') && !ncNoComp.includes('M08'),
  '无 G43 / M06 / M08')

const mvRamp = planMoves({ stock, machine, tool, params, segments: face.segments, post: { ...POST, ramp: true } })
const rampPlunges = mvRamp.filter((m) => m.kind === 'cut' && m.feed === params.plunge)
ok('M16 斜插下刀带水平位移', rampPlunges.length > 0 && rampPlunges.every((m) => Math.hypot(m.x2 - m.x1, m.y2 - m.y1) > 0),
  `${rampPlunges.length} 段斜插，均有 XY 位移`)
const mvPlunge = mvCorner.filter((m) => m.kind === 'cut' && m.feed === params.plunge)
ok('M16 垂直下刀无水平位移', mvPlunge.length > 0 && mvPlunge.every((m) => Math.hypot(m.x2 - m.x1, m.y2 - m.y1) < 1e-6),
  `${mvPlunge.length} 段垂直下刀`)

const t1 = timeOfMoves(mvCorner, params, POST)
const t2 = timeOfMoves(mvCorner, params, { ...POST, rapidRate: POST.rapidRate * 2 })
ok('M16 时间 = 切削 + 快速', t1.cutMin > 0 && t1.rapidMin > 0 && Math.abs(t1.totalMin - (t1.cutMin + t1.rapidMin)) < 1e-9,
  `切削 ${t1.cutMin.toFixed(2)} min + 快速 ${t1.rapidMin.toFixed(2)} min`)
ok('M16 快速速度翻倍 → 快速时间减半', Math.abs(t2.rapidMin - t1.rapidMin / 2) < 1e-6,
  `${t1.rapidMin.toFixed(3)} → ${t2.rapidMin.toFixed(3)} min`)
ok('M16 切削时间与长度/进给一致', (() => {
  const plungeLen = mvPlunge.reduce((a, m) => a + Math.abs(m.z2 - m.z1), 0)
  const expect = (t1.cutLen - plungeLen) / params.feed + plungeLen / params.plunge
  return Math.abs(t1.cutMin - expect) < 1e-6
})(),
  `长度 ${t1.cutLen.toFixed(0)} mm，下刀 ${mvPlunge.reduce((a, m) => a + Math.abs(m.z2 - m.z1), 0).toFixed(0)} mm 走 F${params.plunge}，实得 ${t1.cutMin.toFixed(3)} min`)

// ---------- 17 仿真逐段推进与批量一致 ----------
const zA = new ZMap(stock.ox, stock.oy, stock.ox + stock.lenX, stock.oy + stock.lenY, 43)
zA.carve(face.segments, 3)
const zB = new ZMap(stock.ox, stock.oy, stock.ox + stock.lenX, stock.oy + stock.lenY, 43)
for (const s of face.segments) zB.carveOne(s, 3)
const sameH = zA.h.length === zB.h.length && zA.h.every((v, i) => v === zB.h[i])
ok('M17 逐段切削 = 批量切削', sameH, `网格 ${zA.nx}×${zA.ny}，最低 ${Math.min(...zA.h).toFixed(2)}`)
const posBuf = new Float32Array(zB.nx * zB.ny * 3)
const zminB = zB.writeGeometry(posBuf)
const gA = zA.geometry()
const samePos = posBuf.every((v, i) => Math.abs(v - gA.pos[i]) < 1e-6)
ok('M17 writeGeometry 与 geometry 一致', samePos && Math.abs(zminB - gA.zmin) < 1e-6, `zmin ${zminB.toFixed(2)}`)
ok('M17 索引只依赖网格尺寸', zB.makeIndex().length === gA.idx.length && zB.makeIndex()[0] === 0,
  `${gA.idx.length / 6} 个四边形`)

// ---------- 18 真实节奏仿真 ----------
const mvModel = planMoves({ stock, machine, tool, params, segments: face.segments, post: POST }, false)
const mvShift = planMoves({ stock, machine, tool, params, segments: face.segments, post: POST }, true)
const sh = originShift(stock, POST.origin)
const sameShift = mvModel.length === mvShift.length && mvModel.every((m, i) =>
  Math.abs(moveLen(m) - moveLen(mvShift[i])) < 1e-6 && m.kind === mvShift[i].kind && m.feed === mvShift[i].feed)
ok('M18 不偏移 = 偏移后加回零点', sameShift && mvModel.length === mvShift.length, `${mvModel.length} 段运动`)
const modelX = mvModel.filter((m) => m.kind === 'cut').map((m) => m.x2)
ok('M18 模型坐标范围', Math.min(...modelX) < 0 && Math.max(...modelX) > 0,
  `X ${Math.min(...modelX).toFixed(1)} ~ ${Math.max(...modelX).toFixed(1)}`)
ok('M18 每段速度为正', mvModel.every((m) => moveRate(m, params, POST) > 0), '快速/切削/下刀都有速度')
const rapid = mvModel.find((m) => m.kind === 'rapid')
ok('M18 快速用快速速度', !!rapid && moveRate(rapid!, params, POST) === POST.rapidRate, `${rapid ? moveRate(rapid, params, POST) : '-'} mm/min`)
const plungeMv = mvModel.find((m) => m.kind === 'cut' && moveRate(m, params, POST) === params.plunge)
ok('M18 下刀用下刀进给', !!plungeMv, `F${params.plunge}`)
const sumT = mvModel.reduce((a, m) => a + moveLen(m) / moveRate(m, params, POST), 0)
const tAll = timeOfMoves(mvModel, params, POST)
ok('M18 逐段累加 = 总时间', Math.abs(sumT - tAll.totalMin) < 1e-9,
  `${sumT.toFixed(4)} min（真实节奏倍率 ×60 → 看 ${(sumT * 60).toFixed(0)} s）`)


// ---------- 19 设计面比对与侧壁 ----------
const gTop = new ZMap(stock.ox, stock.oy, stock.ox + stock.lenX, stock.oy + stock.lenY, 43)
const dz = rasterizeTop(parts.mesh, gTop)
let finiteN = 0, dzMax = -Infinity
for (let k = 0; k < dz.length; k++) if (isFinite(dz[k])) { finiteN++; if (dz[k] > dzMax) dzMax = dz[k] }
ok('M19 设计高度场有效', finiteN > 1000, `${finiteN} 格有材料，顶面 Z=${dzMax.toFixed(2)}`)
ok('M19 设计顶面 = 零件顶', Math.abs(dzMax - parts.aabb.max[2]) < 0.6, `${dzMax.toFixed(2)} vs AABB ${parts.aabb.max[2]}`)

const topTris = (gTop.nx - 1) * (gTop.ny - 1) * 2
const r0 = resultGeometry(gTop, dz)
ok('M19 未切削 → 无过切且只有顶面', r0.gougeCells === 0 && r0.idx.length / 3 === topTris,
  `${r0.idx.length / 3} 三角面`)

const gLow = new ZMap(stock.ox, stock.oy, stock.ox + stock.lenX, stock.oy + stock.lenY, 43)
gLow.h.fill(40)
const r1 = resultGeometry(gLow, dz)
ok('M19 低于设计面判定为过切', r1.gougeCells > 0 && Math.abs(r1.maxDepth - 1) < 0.02,
  `${r1.gougeCells} 格 / ${r1.gougeArea} mm²，深 ${r1.maxDepth} mm`)

const gWall = new ZMap(stock.ox, stock.oy, stock.ox + stock.lenX, stock.oy + stock.lenY, 41)
gWall.h.fill(41)
for (let j = 0; j < gWall.ny; j++) for (let i = 0; i < Math.floor(gWall.nx / 2); i++) gWall.h[j * gWall.nx + i] = 31
const r2 = resultGeometry(gWall, null)
ok('M19 高差处补竖直侧壁', r2.idx.length / 3 > topTris,
  `${r2.idx.length / 3} 三角面（顶面 ${topTris}，多出 ${r2.idx.length / 3 - topTris} = 侧壁）`)
let wallVertical = false
for (let v = 0; v + 1 < r2.pos.length / 3; v += 2) {
  const ax = r2.pos[v * 3], ay = r2.pos[v * 3 + 1], az = r2.pos[v * 3 + 2]
  const bx = r2.pos[(v + 1) * 3], by = r2.pos[(v + 1) * 3 + 1], bz = r2.pos[(v + 1) * 3 + 2]
  if (Math.abs(ax - bx) < 1e-6 && Math.abs(ay - by) < 1e-6 && Math.abs(az - bz) > 1) { wallVertical = true; break }
}
ok('M19 墙面确实竖直', wallVertical, '存在 X/Y 相同、Z 相差 10 的顶点对')


// ---------- 20 倒扣 vs 真过切（真实零件） ----------
const zi = new ZMap(stock.ox, stock.oy, stock.ox + stock.lenX, stock.oy + stock.lenY, 43)
zi.carve(face.segments, tool.diameter / 2)
zi.carve(clear.segments, tool.diameter / 2)
const dzI = rasterizeTop(parts.mesh, zi)
const insideMesh = makeInside(parts.mesh)
const r3 = resultGeometry(zi, dzI, 0.05, insideMesh)
ok('M20 倒扣被识别而非报过切', r3.undercutCells > 50 && r3.gougeCells < 30,
  `倒扣 ${r3.undercutCells} 格 · 真过切 ${r3.gougeCells} 格 / ${r3.gougeArea} mm²`)
ok('M20 网格射线判定与几何一致', insideMesh(0, 0, 42) === false && insideMesh(0, -35, 20) === true,
  '零件外(0,0,42)不在体内，侧壁(0,-35,20)在体内')

// ---------- 21 3D 等高粗加工（全高分层清料，同 Kiri:Moto 的 slice+offset 算法） ----------
{
  const full = buildClearOp(parts, rectLoop(stock.ox, stock.oy, stock.ox + stock.lenX, stock.oy + stock.lenY),
    stock.oz + stock.lenZ, stock.oz + 0.5, tool, params)
  const g = makeTopGrid(parts, 1)
  const gate = filterReachable(full.segments, g, 0.5, 1, tool.diameter / 2)
  ok('M21 全高分层清料出刀路', full.levels >= 20 && full.segments.length > 1000,
    `${full.levels} 层 / ${full.segments.length} 段 / 切削 ${full.cutLength.toFixed(0)} mm`)
  ok('M21 可达性闸门挡掉顶棚下的刀路', gate.dropped > 1000 && gate.kept > 300,
    `留 ${gate.kept} / 挡 ${gate.dropped}（${gate.droppedLength.toFixed(0)} mm）`)
  const mv = planMoves({ stock, machine, tool, params, segments: gate.segments, post: POST }, false)
  const vv = voxelCheck(parts.mesh, mv, { min: [stock.ox, stock.oy, stock.oz], max: [stock.ox + stock.lenX, stock.oy + stock.lenY, stock.oz + stock.lenZ] },
    { diameter: tool.diameter, length: 20 }, 0.5)
  ok('M21 体素判定：过切可控、残料优于 2.5D', vv.stats.gougeVolume < 200 && vv.stats.realVolume < 13000,
    `过切 ${vv.stats.gougeVolume} mm³ · 真残料 ${vv.stats.realVolume} · 余量皮 ${vv.stats.skinVolume}`)
}

// ---------- 22 Kiri:Moto 清料算法（移植后必须能跑，且过同一套体素判定） ----------
await (async () => {
  const r = await roughKiri(parts, stock as any, { diameter: 6, stepdown: 2, stepover: 2, allowance: 0.5 })
  ok('M22 Kiri 引擎跑全高', r.levels >= 20 && r.segments.length > 5000,
    `${r.levels} 层 / ${r.segments.length} 段 / 长 ${r.cutLen.toFixed(0)} mm / ${r.ms} ms`)
  const gg = makeTopGrid(parts, 1)
  const fr = filterReachable(r.segments, gg, 0.5, 1, 3)
  const mv = planMoves({ stock, machine, tool, params, segments: fr.segments, post: POST }, false)
  const vv = voxelCheck(parts.mesh, mv, { min: [stock.ox, stock.oy, stock.oz], max: [stock.ox + stock.lenX, stock.oy + stock.lenY, stock.oz + stock.lenZ] },
    { diameter: 6, length: 20 }, 0.5)
  ok('M22 Kiri + 闸门：过切与残料在预期区间', vv.stats.gougeVolume < 400 && vv.stats.realVolume < 13000,
    `过切 ${vv.stats.gougeVolume} mm³ · 真残料 ${vv.stats.realVolume} · 余量皮 ${vv.stats.skinVolume}`)
})()

console.log(rows.join('\n'))
console.log(`\n合计 ${pass + fail} 项：PASS ${pass}，FAIL ${fail}`)
if (fail > 0) process.exit(1)
