import type { Loop, Segment, Tool, OpParams, PartData } from './types'
import { sliceZ, area, materialArea, nestingDepth, pointInLoop } from './slice'
import { freeRegion, offsetLoop } from './offset'

/** 扫描线栅格：奇偶规则自动绕岛（岛 = 内环，交点成对出现时自然跳开） */
export function rasterLoops(loops: Loop[], angleDeg: number, stepover: number, toolR: number, z: number): { segs: Segment[]; covered: number; spans: number } {
  const a = (angleDeg * Math.PI) / 180
  const ca = Math.cos(-a), sa = Math.sin(-a)
  const rot = (p: number[]) => [p[0] * ca - p[1] * sa, p[0] * sa + p[1] * ca]
  const loopsR = loops.map((l) => l.map(rot))

  let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity
  for (const l of loopsR) for (const p of l) {
    xmin = Math.min(xmin, p[0]); xmax = Math.max(xmax, p[0])
    ymin = Math.min(ymin, p[1]); ymax = Math.max(ymax, p[1])
  }
  if (!isFinite(xmin)) return { segs: [], covered: 0, spans: 0 }

  const segs: Segment[] = []
  const bx = Math.cos(a), bz = Math.sin(a)   // 反向旋转
  let coveredArea = 0
  let spans = 0
  let flip = false
  let prevEnd: number[] | null = null
  let prevEndR: number[] | null = null
  // 奇偶判定：点是否在可走区域内（用于判断连接段会不会横穿岛）
  const insideR = (x: number, y: number) => {
    let c = 0
    for (const l of loopsR) {
      let hit = false
      for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
        const [xi, yi] = l[i], [xj, yj] = l[j]
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
      }
      if (hit) c ^= 1
    }
    return c === 1
  }

  for (let y = ymin + toolR; y <= ymax - toolR + 1e-9; y += stepover) {
    const xs: number[] = []
    for (const l of loopsR) {
      for (let i = 0; i < l.length; i++) {
        const [x1, y1] = l[i]
        const [x2, y2] = l[(i + 1) % l.length]
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
          xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1))
        }
      }
    }
    if (xs.length < 2) continue
    xs.sort((p, q) => p - q)
    const row: number[][] = []
    for (let i = 0; i + 1 < xs.length; i += 2) {
      let xa = xs[i] + toolR, xb = xs[i + 1] - toolR
      if (xb - xa > 0.05) {
        if (flip) [xa, xb] = [xb, xa]
        row.push([xa, xb])
      }
    }
    if (!row.length) continue
    if (flip) row.reverse()
    for (const [xa, xb] of row) {
      spans++
      coveredArea += Math.abs(xb - xa) * stepover
      const p1 = [xa * bx - y * bz, xa * bz + y * bx]
      const p2 = [xb * bx - y * bz, xb * bz + y * bx]
      if (prevEnd && prevEndR) {
        const gap = Math.hypot(p1[0] - prevEnd[0], p1[1] - prevEnd[1])
        // 短连接也要确认中点还在可走区域里，否则抬刀走快速（避免横穿薄壁）
        // 整条连接段都要落在可走区域里：只测中点会漏掉擦过墙角的短连接
        let cross = false
        const segLen = Math.hypot(xa - prevEndR[0], y - prevEndR[1])
        const steps = Math.max(1, Math.ceil(segLen / Math.max(1, toolR * 0.5)))
        for (let t = 0; t <= steps; t++) {
          const u = t / steps
          if (!insideR(prevEndR[0] + (xa - prevEndR[0]) * u, prevEndR[1] + (y - prevEndR[1]) * u)) { cross = true; break }
        }
        const kind: Segment['kind'] = gap < toolR * 6 && !cross ? 'link' : 'rapid'
        segs.push({ x1: prevEnd[0], y1: prevEnd[1], z1: z, x2: p1[0], y2: p1[1], z2: z, kind })
      }
      prevEndR = [xb, y]
      segs.push({ x1: p1[0], y1: p1[1], z1: z, x2: p2[0], y2: p2[1], z2: z, kind: 'cut' })
      prevEnd = p2
    }
    flip = !flip
  }
  const denom = materialArea(loops)
  return { segs, covered: denom > 0 ? Math.min(1, coveredArea / denom) : 0, spans }
}

export interface LayerOp {
  z: number
  loops: Loop[]
  islands: number
}

/** 把一个高度区间切成 N 层，逐层给截面 */
export function buildLayers(part: PartData, zTop: number, zBottom: number, stepdown: number): LayerOp[] {
  const out: LayerOp[] = []
  const n = Math.max(1, Math.ceil((zTop - zBottom) / stepdown))
  for (let k = 1; k <= n; k++) {
    const z = Math.max(zBottom, zTop - k * stepdown)
    const loops = sliceZ(part, z - 1e-4)
    // 岛 = 嵌套深度为奇数的环（孔、腔、凸台）
    const islands = nestingDepth(loops).filter((d) => d % 2 === 1).length
    out.push({ z, loops, islands })
    if (z <= zBottom + 1e-9) break
  }
  return out
}

export function rectLoop(x0: number, y0: number, x1: number, y1: number): Loop {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
}

/**
 * 2.5D 清料：待去除区 = 毛坯截面 − 零件截面。
 * 逐层取「毛坯矩形 + 零件该层所有轮廓」，用奇偶规则一次得到真实余料带，
 * 岛（内腔/孔）自动被排除，不需要单独做偏置运算。
 */
export function offsetSingle(l: Loop, d: number): Loop[] { return offsetLoop(l, d) }

export function buildClearOp(
  part: PartData,
  stockLoop: Loop,
  zTop: number,
  zBottom: number,
  tool: Tool,
  p: OpParams
): { segments: Segment[]; levels: number; covered: number; cutLength: number; islands: number; skipped: number } {
  const segments: Segment[] = []
  const n = Math.max(1, Math.ceil((zTop - zBottom) / p.stepdown))
  let cutLength = 0, levels = 0, covSum = 0, islands = 0, skipped = 0
  for (let k = 1; k <= n; k++) {
    const z = Math.max(zBottom, zTop - k * p.stepdown)
    const solid = sliceZ(part, z - 1e-4).filter((l) => Math.abs(area(l)) > 4)   // 掉碎环
    if (!solid.length) continue
    levels++
    islands = Math.max(islands, solid.length - 1)
    // 先把「毛坯 − 材料」布尔差出来再整体内缩 r：扫描线只负责走位，不再拿半径去截跨度
    const free = solid.length ? freeRegion(stockLoop, solid, tool.diameter / 2) : offsetSingle(stockLoop, -tool.diameter / 2)
    const r = rasterLoops(free, p.angle, p.stepover, 0, z)
    covSum += r.covered
    // 安全网：跨段中点必须落在可走区域内（奇偶判定），否则丢掉这一段
    const inFree = (x: number, y: number) => {
      let c = 0
      for (const l of free) if (pointInLoop([x, y], l)) c ^= 1
      return c === 1
    }
    for (const s of r.segs) {
      if (s.kind === 'cut' && !inFree((s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2)) { skipped++; continue }
      segments.push(s)
      if (s.kind === 'cut') cutLength += Math.hypot(s.x2 - s.x1, s.y2 - s.y1)
    }
  }
  return { segments, levels, covered: levels ? covSum / levels : 0, cutLength, islands, skipped }
}

/** 生成一道工序（面铣 / 型腔），按层推进、逐层抬刀 */
export function buildOp(
  kind: 'face' | 'pocket',
  part: PartData,
  region: { zTop: number; zBottom: number; fixed?: Loop[] },
  tool: Tool,
  p: OpParams,
  id: number
): { segments: Segment[]; levels: number; covered: number; cutLength: number; islands: number } {
  const layers = kind === 'face'
    ? Array.from({ length: Math.max(1, Math.ceil((region.zTop - region.zBottom) / p.stepdown)) }, (_, k) => ({
        z: Math.max(region.zBottom, region.zTop - (k + 1) * p.stepdown),
        loops: region.fixed || [rectLoop(0, 0, 1, 1)],
        islands: 0,
      }))
    : buildLayers(part, region.zTop, region.zBottom, p.stepdown)

  const segments: Segment[] = []
  let covered = 0, cutLength = 0, islands = 0, levels = 0
  for (const L of layers) {
    if (!L.loops.length) continue
    levels++
    islands = Math.max(islands, L.islands)
    const r = rasterLoops(L.loops, p.angle, p.stepover, tool.diameter / 2, L.z)
    covered += r.covered
    for (const s of r.segs) {
      segments.push(s)
      if (s.kind === 'cut') cutLength += Math.hypot(s.x2 - s.x1, s.y2 - s.y1)
    }
  }
  return { segments, levels, covered: levels ? covered / levels : 0, cutLength, islands }
}
