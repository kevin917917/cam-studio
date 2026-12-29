import type { Fixture, PartData, Segment, Stock, Tool } from './types'
import { sliceZ, pointInLoop } from './slice'

export interface CollisionIssue {
  kind: 'holder-part' | 'holder-fixture'
  count: number
  worstZ: number          // 发生干涉的刀路 Z
  at: [number, number]    // 首个干涉点
}

export interface CollisionReport {
  issues: CollisionIssue[]
  samples: number
  minClearance: number    // 刀柄底部到毛坯顶的最小余量（负值=已经进到毛坯里）
  holderBottomMin: number
}

/**
 * 刀柄碰撞检测（三轴 2.5D 的实用判据）：
 * 刀柄底部 = 刀路 Z + 刃长；只要刀柄底部低于毛坯顶面，就在该 XY 上检查
 * 毛坯顶面以下是否存在零件材料（用截面的奇偶规则），有就是撞。
 * 夹具按「夹持盒 + 安全避让距离」的矩形判。
 */
export function checkHolder(
  part: PartData,
  stock: Stock,
  tool: Tool,
  fixture: Fixture,
  segs: Segment[]
): CollisionReport {
  const stockTop = stock.oz + stock.lenZ
  const holderR = Math.max(tool.holderDia / 2, 0.5)
  const sliceCache = new Map<number, ReturnType<typeof sliceZ>>()
  const loopsAt = (z: number) => {
    const k = Math.round(z * 100) / 100
    let v = sliceCache.get(k)
    if (!v) { v = sliceZ(part, k); sliceCache.set(k, v) }
    return v
  }
  const materialAt = (x: number, y: number, z: number) => {
    const loops = loopsAt(z)
    if (!loops.length) return false
    let c = 0
    for (const l of loops) if (pointInLoop([x, y], l)) c++
    return c % 2 === 1
  }

  const clampX0 = fixture.xMin - fixture.safeDist, clampX1 = fixture.xMax + fixture.safeDist
  const clampY0 = fixture.yMin - fixture.safeDist, clampY1 = fixture.yMax + fixture.safeDist
  const fixtureTop = fixture.height

  const issues: CollisionIssue[] = []
  let holderBottomMin = Infinity
  let samples = 0
  let worstHolder: CollisionIssue | null = null
  let worstFixture: CollisionIssue | null = null

  for (const s of segs) {
    if (s.kind !== 'cut') continue
    const holderBottom = s.z1 + tool.length
    if (holderBottom < holderBottomMin) holderBottomMin = holderBottom
    if (holderBottom >= stockTop && holderBottom >= fixtureTop) continue

    const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1)
    const n = Math.max(1, Math.ceil(len / 2))
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const x = s.x1 + (s.x2 - s.x1) * t
      const y = s.y1 + (s.y2 - s.y1) * t
      samples++

      if (holderBottom < stockTop - 0.01) {
        // 检查刀柄圆周（4 个方向）+ 中心
        const probe: [number, number][] = [[x, y], [x + holderR, y], [x - holderR, y], [x, y + holderR], [x, y - holderR]]
        let hit = false
        for (const [px, py] of probe) {
          const zHi = Math.min(stockTop - 0.2, holderBottom + 20)
          if (materialAt(px, py, Math.max(holderBottom + 0.2, part.aabb.min[2] + 0.2)) ||
              materialAt(px, py, zHi)) { hit = true; break }
        }
        if (hit) {
          if (!worstHolder) worstHolder = { kind: 'holder-part', count: 0, worstZ: s.z1, at: [x, y] }
          worstHolder.count++
          if (s.z1 < worstHolder.worstZ) { worstHolder.worstZ = s.z1; worstHolder.at = [x, y] }
        }
      }

      if (holderBottom < fixtureTop && x >= clampX0 && x <= clampX1 && y >= clampY0 && y <= clampY1) {
        if (!worstFixture) worstFixture = { kind: 'holder-fixture', count: 0, worstZ: s.z1, at: [x, y] }
        worstFixture.count++
        if (s.z1 < worstFixture.worstZ) { worstFixture.worstZ = s.z1; worstFixture.at = [x, y] }
      }
    }
  }

  if (worstHolder) issues.push(worstHolder)
  if (worstFixture) issues.push(worstFixture)
  return {
    issues,
    samples,
    minClearance: holderBottomMin - stockTop,
    holderBottomMin: isFinite(holderBottomMin) ? holderBottomMin : 0
  }
}
