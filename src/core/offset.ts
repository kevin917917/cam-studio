import ClipperLib from 'clipper-lib'
import type { Loop, OpParams, PartData, Segment, Tool } from './types'
import { sliceZ, area } from './slice'

const SC = 1000 // clipper 用整数坐标，1mm = 1000

function toPath(l: Loop) {
  return l.map((p) => ({ X: Math.round(p[0] * SC), Y: Math.round(p[1] * SC) }))
}
function fromPath(p: { X: number; Y: number }[]): Loop {
  return p.map((q) => [q.X / SC, q.Y / SC])
}

/**
 * 多边形偏置（半径补偿的几何实现）。
 * delta > 0 向外扩，delta < 0 向内缩；返回可能被拆成多个环。
 */
export function offsetLoop(loop: Loop, deltaMm: number): Loop[] {
  // 统一成逆时针，避免方向不同导致偏置方向相反
  const ccw = area(loop) < 0 ? [...loop].reverse() : loop
  const co = new ClipperLib.ClipperOffset(2, 0.2 * SC)
  co.AddPath(toPath(ccw), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon)
  const out = new ClipperLib.Paths()
  co.Execute(out, deltaMm * SC)
  return (out as any[]).map(fromPath).filter((l) => l.length >= 3)
}

/**
 * 每列（1mm 栅格）零件的最高点。用于判断某一层能不能从 +Z 直接加工：
 * 上方还有料 → 这一层的轮廓是"悬伸下面"，三轴下刀会切穿上面那层。
 */
function maxTopGrid(part: PartData, cell = 1): { top: Float32Array; nx: number; ny: number; ox: number; oy: number; cell: number } {
  const { pos, idx } = part.mesh
  const ox = part.aabb.min[0], oy = part.aabb.min[1]
  const nx = Math.max(1, Math.ceil((part.aabb.max[0] - ox) / cell))
  const ny = Math.max(1, Math.ceil((part.aabb.max[1] - oy) / cell))
  const top = new Float32Array(nx * ny).fill(-1e9)
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3
    const x0 = Math.min(pos[a], pos[b], pos[c]), x1 = Math.max(pos[a], pos[b], pos[c])
    const y0 = Math.min(pos[a + 1], pos[b + 1], pos[c + 1]), y1 = Math.max(pos[a + 1], pos[b + 1], pos[c + 1])
    const zmax = Math.max(pos[a + 2], pos[b + 2], pos[c + 2])
    const i0 = Math.max(0, Math.floor((x0 - ox) / cell)), i1 = Math.min(nx - 1, Math.floor((x1 - ox) / cell))
    const j0 = Math.max(0, Math.floor((y0 - oy) / cell)), j1 = Math.min(ny - 1, Math.floor((y1 - oy) / cell))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const q = j * nx + i
      if (zmax > top[q]) top[q] = zmax
    }
  }
  return { top, nx, ny, ox, oy, cell }
}

export interface ProfileResult {
  segments: Segment[]
  levels: number
  cutLength: number
  loops: number
  offsetMm: number
  skippedLevels: number   // 因"上方还有料"（悬伸/倒扣）跳过的层数
}

/**
 * 轮廓精修：按层把**外轮廓向外偏** (刀具半径 + 精加工余量) 走一圈。
 * 向外：刀具在零件外侧，贴着外壁加工。向内偏会让刀心落进材料里（实测过切 5 万 mm³）。
 * comp='controller' 时不偏置，输出原始轮廓，由机床用 G41 补偿。
 */
export function buildProfileOp(
  part: PartData,
  zTop: number,
  zBottom: number,
  tool: Tool,
  p: OpParams
): ProfileResult {
  const r = tool.diameter / 2
  const offsetMm = p.comp === 'controller' ? 0 : r + p.finishing
  const n = Math.max(1, Math.ceil((zTop - zBottom) / p.stepdown))
  const segments: Segment[] = []
  let cutLength = 0
  let levels = 0
  let loopCount = 0
  let skippedLevels = 0
  const topGrid = maxTopGrid(part, 1)

  for (let k = 1; k <= n; k++) {
    const z = Math.max(zBottom, zTop - k * p.stepdown)
    const all = sliceZ(part, z - 1e-4)
    if (!all.length) continue
    // 只取外轮廓（面积最大的环）
    const outer = all.reduce((a, b) => (Math.abs(area(b)) > Math.abs(area(a)) ? b : a))
    const paths = offsetMm > 0 ? offsetLoop(outer, offsetMm) : [outer]
    if (!paths.length) continue
    // 上方还有料 → 这一层的轮廓在悬伸下面，三轴下不去（这一步留给 5 轴/翻面）
    const blocked = paths.some((lp) => lp.some(([x, y]) => {
      const i = Math.floor((x - topGrid.ox) / topGrid.cell), j = Math.floor((y - topGrid.oy) / topGrid.cell)
      if (i < 0 || j < 0 || i >= topGrid.nx || j >= topGrid.ny) return false
      return topGrid.top[j * topGrid.nx + i] > z + 0.5
    }))
    if (blocked) { skippedLevels++; continue }
    levels++
    loopCount = Math.max(loopCount, paths.length)
    for (const lp of paths) {
      if (lp.length < 3) continue
      const pts = [...lp, lp[0]]
      for (let i = 0; i + 1 < pts.length; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[i + 1]
        segments.push({ x1, y1, z1: z, x2, y2, z2: z, kind: 'cut' })
        cutLength += Math.hypot(x2 - x1, y2 - y1)
      }
    }
  }
  return { segments, levels, cutLength, loops: loopCount, offsetMm, skippedLevels }
}

export interface ThroughResult {
  segments: Segment[]
  levels: number
  cutLength: number
  loops: number
  offsetMm: number
}

/**
 * 外轮廓铣（铣穿毛坯）：用零件在 +Z 方向的"影子"外形（所有层截面的并集）向外偏
 * (刀半径 + 精加工余量) 得到刀心轨迹，从毛坯顶分层走到毛坯底、铣穿。
 *
 * 为什么要影子外形而不是逐层截面：逐层会跟着侧窗/倒扣缩进去，碰上 5 轴件就会
 * 在侧窗处切进零件。影子外形是"包住零件的最小柱体"，按它铣穿永远不会过切。
 */
export function buildThroughOp(
  part: PartData,
  zTop: number,
  zBottom: number,
  tool: Tool,
  p: OpParams
): ThroughResult {
  const r = tool.diameter / 2
  const offsetMm = p.comp === 'controller' ? 0 : r + p.finishing

  // 1) 影子外形：沿 Z 扫一批截面做并集（步长 1mm 足够，外形变化没这么细）
  const cl = new ClipperLib.Clipper()
  const zs: number[] = []
  for (let z = zBottom + 0.5; z < zTop; z += 1) zs.push(z)
  for (const z of zs) {
    const all = sliceZ(part, z)
    for (const l of all) if (l.length >= 3) cl.AddPath(toPath(area(l) < 0 ? [...l].reverse() : l), ClipperLib.PolyType.ptSubject, true)
  }
  const merged = new ClipperLib.Paths()
  cl.Execute(ClipperLib.ClipType.ctUnion, merged, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)
  if (!merged.length) return { segments: [], levels: 0, cutLength: 0, loops: 0, offsetMm }

  // 2) 整体向外偏 → 刀心轨迹（孔会同步缩进去，正好是不啃孔的刀心）
  const co = new ClipperLib.ClipperOffset(2, 0.2 * SC)
  for (const path of merged) co.AddPath(path, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon)
  const cl_paths = new ClipperLib.Paths()
  co.Execute(cl_paths, offsetMm * SC)
  const contours = (cl_paths as any[]).map(fromPath).filter((l) => l.length >= 3 && Math.abs(area(l)) > 4)

  // 3) 分层走闭合轮廓
  const segments: Segment[] = []
  let cutLength = 0
  let levels = 0
  const n = Math.max(1, Math.ceil((zTop - zBottom) / p.stepdown))
  for (let k = 1; k <= n; k++) {
    const z = Math.max(zBottom, zTop - k * p.stepdown)
    levels++
    for (const lp of contours) {
      const pts = [...lp, lp[0]]
      for (let i = 0; i + 1 < pts.length; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[i + 1]
        segments.push({ x1, y1, z1: z, x2, y2, z2: z, kind: 'cut' })
        cutLength += Math.hypot(x2 - x1, y2 - y1)
      }
    }
  }
  return { segments, levels, cutLength, loops: contours.length, offsetMm }
}

/**
 * 刀具中心的可走区域：毛坯区域 − 材料截面，整体再向内缩 toolR。
 * 用布尔差而不是"扫描线加/减半径"，否则岛的 Y 方向没有让刀量，会啃进侧壁。
 */
export function freeRegion(outer: Loop, material: Loop[], toolR: number): Loop[] {
  const ccw = area(outer) < 0 ? [...outer].reverse() : outer
  const cl = new ClipperLib.Clipper()
  cl.AddPath(toPath(ccw), ClipperLib.PolyType.ptSubject, true)
  for (const l of material) cl.AddPath(toPath(l), ClipperLib.PolyType.ptClip, true)
  const diff = new ClipperLib.Paths()
  cl.Execute(ClipperLib.ClipType.ctDifference, diff, ClipperLib.PolyFillType.pftEvenOdd, ClipperLib.PolyFillType.pftEvenOdd)
  if (!diff.length) return []
  const co = new ClipperLib.ClipperOffset(2, 0.2 * SC)
  for (const p of diff) co.AddPath(p, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon)
  const res = new ClipperLib.Paths()
  // 多让 0.2 mm：避免刀刃正好擦到边界被逐格判成过切
  co.Execute(res, -(toolR + 0.2) * SC)
  // 碎块（面积小于刀具投影）没有加工意义，留着反而会让刀尖去啃角
  return (res as any[]).map(fromPath).filter((l) => l.length >= 3 && Math.abs(area(l)) > 4)
}
