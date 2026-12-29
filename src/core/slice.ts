import type { Loop, PartData } from './types'

/**
 * 用三角网格切片求 Z=z 处的闭合轮廓环。
 *
 * 关键做法：交点按「网格边的编号」缓存，同一条边的交点只算一次，
 * 相邻两个三角形共用同一个点对象 → 串环时端点一定精确相等，
 * 不会因为浮点误差把环切碎（早期版本按坐标四舍五入配对，在腔底面附近会散成碎片）。
 */
export function sliceZ(part: PartData, z: number): Loop[] {
  const { pos, idx } = part.mesh
  const N = pos.length / 3
  const emap = new Map<number, number>()
  const pts: number[][] = []

  const edgePoint = (i: number, j: number): number => {
    const k = i < j ? i * N + j : j * N + i
    const hit = emap.get(k)
    if (hit !== undefined) return hit
    const z1 = pos[i * 3 + 2], z2 = pos[j * 3 + 2]
    const s = (z - z1) / (z2 - z1)
    pts.push([
      pos[i * 3] + s * (pos[j * 3] - pos[i * 3]),
      pos[i * 3 + 1] + s * (pos[j * 3 + 1] - pos[i * 3 + 1])
    ])
    emap.set(k, pts.length - 1)
    return pts.length - 1
  }

  const segs: number[][] = []
  for (let t = 0; t < idx.length; t += 3) {
    const v0 = idx[t], v1 = idx[t + 1], v2 = idx[t + 2]
    const cross: number[] = []
    const check = (a: number, b: number) => {
      const za = pos[a * 3 + 2], zb = pos[b * 3 + 2]
      if ((za < z && zb > z) || (zb < z && za > z)) cross.push(edgePoint(a, b))
    }
    check(v0, v1); check(v1, v2); check(v2, v0)
    if (cross.length === 2) segs.push([cross[0], cross[1]])
  }
  if (!segs.length) return []

  const adj = new Map<number, number[]>()
  segs.forEach((s, i) => {
    for (const p of s) {
      const arr = adj.get(p)
      if (arr) arr.push(i)
      else adj.set(p, [i])
    }
  })

  const used = new Uint8Array(segs.length)
  const loops: Loop[] = []
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue
    used[i] = 1
    const ids = [segs[i][0], segs[i][1]]
    let guard = 0
    while (guard++ < segs.length + 5) {
      const cur = ids[ids.length - 1]
      if (cur === ids[0]) break
      const cand = (adj.get(cur) || []).find((j) => !used[j])
      if (cand === undefined) break
      used[cand] = 1
      const s = segs[cand]
      ids.push(s[0] === cur ? s[1] : s[0])
    }
    if (ids.length < 4) continue
    const loop = ids.map((p) => [pts[p][0], pts[p][1]])
    // 去掉重复的收尾点
    if (loop.length > 1) {
      const f = loop[0], l = loop[loop.length - 1]
      if (Math.abs(f[0] - l[0]) < 1e-9 && Math.abs(f[1] - l[1]) < 1e-9) loop.pop()
    }
    if (loop.length >= 3 && Math.abs(area(loop)) > 0.5) loops.push(loop)
  }
  return loops
}

export function area(loop: Loop): number {
  let a = 0
  for (let i = 0; i < loop.length; i++) {
    const [x1, y1] = loop[i]
    const [x2, y2] = loop[(i + 1) % loop.length]
    a += x1 * y2 - x2 * y1
  }
  return a / 2
}

export function pointInLoop(pt: number[], loop: Loop): boolean {
  let inside = false
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i], [xj, yj] = loop[j]
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** 每个环的嵌套深度：0=外轮廓，1=岛/孔，2=岛中岛。用奇偶判定，不依赖环的走向 */
export function nestingDepth(loops: Loop[]): number[] {
  const abs = loops.map((l) => Math.abs(area(l)))
  return loops.map((l, i) => {
    const p = l[0]
    let d = 0
    loops.forEach((o, j) => {
      if (i !== j && abs[j] > abs[i] && pointInLoop(p, o)) d++
    })
    return d
  })
}

/** 截面真实材料面积 = 偶数层环面积 − 奇数层环面积（不依赖走向） */
export function materialArea(loops: Loop[]): number {
  const abs = loops.map((l) => Math.abs(area(l)))
  const depth = nestingDepth(loops)
  let s = 0
  depth.forEach((d, i) => { s += d % 2 === 0 ? abs[i] : -abs[i] })
  return s
}
