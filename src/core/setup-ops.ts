/**
 * 一个装夹姿态下的标准工序包：面铣 → 清料 → 轮廓精修 → 外轮廓铣穿，
 * 每道工序各自过"自上而下可达性"闸门。给多装夹（翻面）复用。
 */
import { buildOp, buildClearOp, rectLoop } from './toolpath'
import { buildProfileOp, buildThroughOp } from './offset'
import { makeTopGrid, filterReachable } from './reach'
import type { OpParams, PartData, Segment, Stock, Tool } from './types'

export interface StdOp {
  type: 'face' | 'pocket' | 'profile' | 'through'
  segments: Segment[]
  cutLength: number
  levels: number
  dropped: number
}

export interface StdResult {
  ops: StdOp[]
  segments: Segment[]
  stock: Stock
  cutLength: number
  dropped: number
}

/** 按零件包围盒生成毛坯（四周 allow、顶部 top） */
export function stockFor(p: PartData, allow = 5, top = 2): Stock {
  return {
    shape: 'box',
    lenX: p.aabb.max[0] - p.aabb.min[0] + 2 * allow,
    lenY: p.aabb.max[1] - p.aabb.min[1] + 2 * allow,
    lenZ: p.aabb.max[2] - p.aabb.min[2] + top,
    ox: p.aabb.min[0] - allow,
    oy: p.aabb.min[1] - allow,
    oz: p.aabb.min[2],
    allowance: allow,
    topAllowance: top,
    material: '铝合金6061',
    state: '粗毛坯(需表面处理)'
  }
}

/** 在一个装夹姿态下生成全套工序（每道各自过闸门） */
export function buildStdOps(p: PartData, tool: Tool, params: OpParams, stock?: Stock): StdResult {
  const st = stock ?? stockFor(p)
  const zTop = st.oz + st.lenZ
  const rect = rectLoop(st.ox, st.oy, st.ox + st.lenX, st.oy + st.lenY)
  const zb = p.aabb.min[2] + 2
  const grid = makeTopGrid(p, 0.5)
  const gate = (segs: Segment[]) => filterReachable(segs, grid, 0.5, 1, tool.diameter / 2)

  const raw: { type: StdOp['type']; segments: Segment[]; levels: number }[] = [
    { type: 'face', ...buildOp('face', p, { zTop, zBottom: p.aabb.max[2], fixed: [rect] }, tool, params, 1) },
    { type: 'pocket', ...buildClearOp(p, rect, zTop, zb, tool, params) },
    { type: 'profile', ...buildProfileOp(p, p.aabb.max[2], zb, tool, params) },
    { type: 'through', ...buildThroughOp(p, zTop, st.oz, tool, params) }
  ]

  let dropped = 0
  const ops: StdOp[] = raw.map((r) => {
    const g = gate(r.segments)
    dropped += g.dropped
    return {
      type: r.type,
      segments: g.segments,
      cutLength: g.segments.reduce((a, s2) => a + (s2.kind === 'cut' ? Math.hypot(s2.x2 - s2.x1, s2.y2 - s2.y1, s2.z2 - s2.z1) : 0), 0),
      levels: r.levels,
      dropped: g.dropped
    }
  })

  return {
    ops,
    segments: ops.flatMap((o) => o.segments),
    stock: st,
    cutLength: ops.reduce((a, o) => a + o.cutLength, 0),
    dropped
  }
}
