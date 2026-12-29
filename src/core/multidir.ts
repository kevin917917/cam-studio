/**
 * 多方向装夹自动分析：从候选姿态里贪心挑“再翻一次能多吃掉最多料”的方向。
 *
 * 关键点：每个姿态的体素毛坯在自己的坐标系里，接力时要把点映射回上一姿态的坐标系。
 * rotatePart/rotPoint 都是绕世界原点转，所以映射是两次旋转的串联：
 *   q_候选 --(轴c, −deg_c)--> q_零件原始 --(轴p, +deg_p)--> q_上一姿态
 */
import { buildStdOps } from './setup-ops'
import { planMoves } from './gcode'
import { voxelCheck } from './voxel'
import { rotatePart, rotPoint } from './setup'
import type { OpParams, PartData, PostOptions, Tool } from './types'

export interface Pose { label: string; axis: 'X' | 'Y' | null; deg: number }

export const POSES: Pose[] = [
  { label: '① +Z 原始', axis: null, deg: 0 },
  { label: '② −Y 面朝上', axis: 'X', deg: 90 },
  { label: '③ +Y 面朝上', axis: 'X', deg: -90 },
  { label: '④ +X 面朝上', axis: 'Y', deg: -90 },
  { label: '⑤ −X 面朝上', axis: 'Y', deg: 90 },
  { label: '⑥ 底面朝上', axis: 'X', deg: 180 }
]

export interface DirResult {
  pose: Pose
  cutLength: number
  dropped: number
  gouge: number
  realVolume: number
  skinVolume: number
  cumulative: number      // 做完这一装夹后的真残料
}

interface Acc { grid: any; solid: Uint8Array; pose: Pose }

function seedFrom(acc: Acc | null, pose: Pose) {
  if (!acc) return {}
  const { grid, solid, pose: pa } = acc
  return {
    initFrom: (x: number, y: number, z: number) => {
      // 候选姿态 → 零件原始坐标系
      let q: [number, number, number] = [x, y, z]
      if (pose.axis) q = rotPoint(q, pose.axis, -pose.deg)
      // 零件原始坐标系 → 上一姿态坐标系
      if (pa.axis) q = rotPoint(q, pa.axis, pa.deg)
      const i = Math.floor((q[0] - grid.min[0]) / grid.cell)
      const j = Math.floor((q[1] - grid.min[1]) / grid.cell)
      const k = Math.floor((q[2] - grid.min[2]) / grid.cell)
      if (i < 0 || j < 0 || k < 0 || i >= grid.nx || j >= grid.ny || k >= grid.nz) return false
      return solid[k * grid.nx * grid.ny + j * grid.nx + i] === 1
    }
  }
}

export interface AnalyzeOpts {
  cell?: number        // 分析用体素（默认 1.0；只是挑方向，不用于验收）
  maxDirs?: number     // 最多几个装夹
  minGain?: number     // 再翻一次至少多吃掉这个比例才值得，默认 5%
  onLog?: (s: string) => void
}

/** 贪心挑装夹方向；返回按顺序执行的装夹序列 */
export async function analyzeDirections(
  part: PartData, tool: Tool, params: OpParams, post: PostOptions,
  machine: any, opts: AnalyzeOpts = {}
): Promise<DirResult[]> {
  const cell = opts.cell ?? 1.0
  const maxDirs = opts.maxDirs ?? 3
  const minGain = opts.minGain ?? 0.05
  const log = opts.onLog ?? (() => {})

  const run = (pose: Pose, acc: Acc | null) => {
    const p = pose.axis ? rotatePart(part, pose.axis, pose.deg) : part
    const r = buildStdOps(p, tool, params)
    const moves = planMoves({ stock: r.stock, machine, tool, params, segments: r.segments, post }, false)
    const b = { min: [r.stock.ox, r.stock.oy, r.stock.oz], max: [r.stock.ox + r.stock.lenX, r.stock.oy + r.stock.lenY, r.stock.oz + r.stock.lenZ] }
    const v = voxelCheck(p.mesh, moves, b as any, { diameter: tool.diameter, length: tool.length }, cell, seedFrom(acc, pose))
    const S: any = v.stats
    return { pose, p, cutLength: r.cutLength, dropped: r.dropped, gouge: S.gougeVolume, real: S.realVolume ?? 0, skin: S.skinVolume ?? 0, v }
  }

  const first = run(POSES[0], null)
  const out: DirResult[] = [{
    pose: first.pose, cutLength: first.cutLength, dropped: first.dropped, gouge: first.gouge,
    realVolume: first.real, skinVolume: first.skin, cumulative: first.real
  }]
  log(`${first.pose.label}：真残料 ${first.real.toFixed(0)} mm³`)
  let acc: Acc = { grid: (first.v as any).grid, solid: (first.v as any).finalSolid, pose: first.pose }
  let best = first

  const used = new Set([0])
  while (out.length < maxDirs) {
    let cand: any = null
    for (let i = 1; i < POSES.length; i++) {
      if (used.has(i)) continue
      const r = run(POSES[i], acc)
      log(`  试 ${POSES[i].label}：剩 ${r.real.toFixed(0)} mm³（${r.dropped} 段被挡）`)
      if (!cand || r.real < cand.real) cand = { ...r, i }
    }
    if (!cand) break
    const gain = (best.real - cand.real) / Math.max(1, best.real)
    if (gain < minGain) { log(`最优方向 ${cand.pose.label} 只多降 ${(gain * 100).toFixed(1)}%，停`); break }
    used.add(cand.i)
    out.push({
      pose: cand.pose, cutLength: cand.cutLength, dropped: cand.dropped, gouge: cand.gouge,
      realVolume: cand.real, skinVolume: cand.skin, cumulative: cand.real
    })
    log(`采用 ${cand.pose.label}：真残料 ${best.real.toFixed(0)} → ${cand.real.toFixed(0)} mm³（多降 ${(gain * 100).toFixed(0)}%）`)
    acc = { grid: (cand.v as any).grid, solid: (cand.v as any).finalSolid, pose: cand.pose }
    best = cand
  }
  return out
}
