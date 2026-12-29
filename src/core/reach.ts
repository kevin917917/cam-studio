/**
 * 自上而下可达性闸门：只保留"正上方到毛坯顶都没有零件材料"的切削段。
 *
 * 为什么必须有：所有三轴刀路都是从上往下吃料。任何一段刀路如果落在"上方还有料"的
 * 柱子里，刀杆会先把上方那一层切穿——体素把它算成过切，实测这个零件的 4.9~16 cm³
 * 过切全部来自这里（侧窗、悬伸下方）。
 *
 * 用法：对每个工序的 segments 跑一遍，被挡掉的部分单独计数，别静默丢弃。
 */
import type { PartData, Segment } from './types'

export interface TopGrid {
  top: Float32Array
  nx: number
  ny: number
  ox: number
  oy: number
  cell: number
}

/** 每列（默认 1mm 栅格）零件的最高点 */
export function makeTopGrid(part: PartData, cell = 1): TopGrid {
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

export interface ReachResult {
  segments: Segment[]
  kept: number
  dropped: number
  droppedLength: number
}

/**
 * 逐段采样（约 1 mm 一步），把每段拆成"可达"的子段。
 * tol：允许刀底低于柱顶的最小余量（默认 0.5mm，吸收栅格与网格的离散差）。
 */
export function filterReachable(segments: Segment[], g: TopGrid, tol = 0.5, step = 1, toolR = 0): ReachResult {
  const out: Segment[] = []
  let kept = 0, dropped = 0, droppedLength = 0
  // 刀是圆的：刀心旁边 toolR 范围内只要还有高于刀底的材料，刀侧刃就会削到它
  // 留 0.25mm 余量：栅格量化会把"正好贴着壁走"误判成切削，那一段其实是安全的
  const rEff = Math.max(0, toolR - 0.25)
  const pad = Math.ceil(rEff / g.cell)
  const free = (x: number, y: number, z: number) => {
    const i0 = Math.floor((x - g.ox) / g.cell), j0 = Math.floor((y - g.oy) / g.cell)
    if (i0 < 0 || j0 < 0 || i0 >= g.nx || j0 >= g.ny) {
      // 影子外：只看是否越界，越界视为自由（毛坯边界由上游负责）
      if (toolR === 0) return true
    }
    for (let dj = -pad; dj <= pad; dj++) for (let di = -pad; di <= pad; di++) {
      if ((di * di + dj * dj) * g.cell * g.cell >= rEff * rEff && toolR > 0) continue
      const i = i0 + di, j = j0 + dj
      if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue
      if (g.top[j * g.nx + i] > z + tol) return false
    }
    return true
  }
  for (const s of segments) {
    if (s.kind === 'rapid') { out.push(s); continue }   // link 也要过闸门：它同样在切削深度上横移
    const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1)
    const n = Math.max(1, Math.ceil(L / step))
    let runStart = -1
    for (let k = 0; k <= n; k++) {
      const u = k / n
      const x = s.x1 + (s.x2 - s.x1) * u
      const y = s.y1 + (s.y2 - s.y1) * u
      const z = s.z1 + (s.z2 - s.z1) * u
      const ok = free(x, y, z)
      if (ok && runStart < 0) runStart = u
      if ((!ok || k === n) && runStart >= 0) {
        const uEnd = ok && k === n ? 1 : u - 1 / n
        if (uEnd > runStart + 1e-9) {
          out.push({
            x1: s.x1 + (s.x2 - s.x1) * runStart, y1: s.y1 + (s.y2 - s.y1) * runStart, z1: s.z1 + (s.z2 - s.z1) * runStart,
            x2: s.x1 + (s.x2 - s.x1) * uEnd, y2: s.y1 + (s.y2 - s.y1) * uEnd, z2: s.z1 + (s.z2 - s.z1) * uEnd,
            kind: 'cut'
          })
          kept++
        }
        runStart = -1
      }
      if (!ok) { dropped++; droppedLength += L / n }
    }
  }
  return { segments: out, kept, dropped, droppedLength }
}
