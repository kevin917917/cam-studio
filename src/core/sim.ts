import type { Segment } from './types'

/** Z 高度场（扫描线 Z-buffer）毛坯仿真：工程上比三角布尔差便宜一个量级 */
export class ZMap {
  nx: number; ny: number
  x0: number; y0: number; dx: number; dy: number
  h: Float32Array
  constructor(xmin: number, ymin: number, xmax: number, ymax: number, top: number, res = 190) {
    this.nx = res
    this.ny = Math.max(2, Math.round((res * (ymax - ymin)) / (xmax - xmin)))
    this.x0 = xmin; this.y0 = ymin
    this.dx = (xmax - xmin) / (this.nx - 1)
    this.dy = (ymax - ymin) / (this.ny - 1)
    this.h = new Float32Array(this.nx * this.ny).fill(top)
  }
  /** 刀具扫掠体（平底刀 = 圆柱）切过的地方把高度降到刀底 z */
  carve(segments: Segment[], toolR: number) {
    for (const s of segments) this.carveOne(s, toolR)
  }
  /** 单段切削（动画逐段推进时用） */
  carveOne(s: Segment, toolR: number) {
    if (s.kind !== 'cut') return
    const step = Math.max(toolR * 0.6, this.dx)
    const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1)
    const n = Math.max(1, Math.ceil(len / step))
    for (let i = 0; i <= n; i++) {
      const t = i / n
      this.stamp(s.x1 + (s.x2 - s.x1) * t, s.y1 + (s.y2 - s.y1) * t, toolR, Math.min(s.z1, s.z2))
    }
  }
  /** 索引是固定的，只需生成一次 */
  makeIndex(): Uint32Array {
    const idx = new Uint32Array((this.nx - 1) * (this.ny - 1) * 6)
    let p = 0
    for (let j = 0; j < this.ny - 1; j++) {
      for (let i = 0; i < this.nx - 1; i++) {
        const a = j * this.nx + i, b = a + 1, c = a + this.nx, d = c + 1
        idx[p++] = a; idx[p++] = c; idx[p++] = b
        idx[p++] = b; idx[p++] = c; idx[p++] = d
      }
    }
    return idx
  }
  /** 把高度场写进已有的数组（动画里复用，避免每帧分配） */
  writeGeometry(pos: Float32Array): number {
    let zmin = Infinity
    let k3 = 0
    for (let j = 0; j < this.ny; j++) {
      const py = this.y0 + j * this.dy
      for (let i = 0; i < this.nx; i++) {
        const k = j * this.nx + i
        pos[k3] = this.x0 + i * this.dx
        pos[k3 + 1] = py
        pos[k3 + 2] = this.h[k]
        k3 += 3
        if (this.h[k] < zmin) zmin = this.h[k]
      }
    }
    return zmin
  }
  at(i: number, j: number): number { return this.h[j * this.nx + i] }
  private stamp(x: number, y: number, r: number, z: number) {
    const i0 = Math.max(0, Math.floor((x - r - this.x0) / this.dx))
    const i1 = Math.min(this.nx - 1, Math.ceil((x + r - this.x0) / this.dx))
    const j0 = Math.max(0, Math.floor((y - r - this.y0) / this.dy))
    const j1 = Math.min(this.ny - 1, Math.ceil((y + r - this.y0) / this.dy))
    const r2 = r * r
    for (let j = j0; j <= j1; j++) {
      const py = this.y0 + j * this.dy
      for (let i = i0; i <= i1; i++) {
        const px = this.x0 + i * this.dx
        if ((px - x) ** 2 + (py - y) ** 2 > r2) continue
        const k = j * this.nx + i
        if (this.h[k] > z) this.h[k] = z
      }
    }
  }
  geometry(): { pos: Float32Array; idx: Uint32Array; zmin: number } {
    const pos = new Float32Array(this.nx * this.ny * 3)
    let zmin = Infinity
    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        const k = j * this.nx + i
        pos[k * 3] = this.x0 + i * this.dx
        pos[k * 3 + 1] = this.y0 + j * this.dy
        pos[k * 3 + 2] = this.h[k]
        if (this.h[k] < zmin) zmin = this.h[k]
      }
    }
    const idx = this.makeIndex()
    return { pos, idx, zmin }
  }
}

/** 设计模型的高度场：每个 XY 格子上零件表面的最高 Z（无材料 = NaN） */
export function rasterizeTop(
  mesh: { pos: number[]; idx: number[] },
  g: { nx: number; ny: number; x0: number; y0: number; dx: number; dy: number }
): Float32Array {
  const { nx, ny, x0, y0, dx, dy } = g
  const h = new Float32Array(nx * ny).fill(-Infinity)
  const p = mesh.pos, ix = mesh.idx
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3
    const ax = p[a], ay = p[a + 1], az = p[a + 2]
    const bx = p[b], by = p[b + 1], bz = p[b + 2]
    const cx = p[c], cy = p[c + 1], cz = p[c + 2]
    const minX = Math.min(ax, bx, cx), maxX = Math.max(ax, bx, cx)
    const minY = Math.min(ay, by, cy), maxY = Math.max(ay, by, cy)
    const i0 = Math.max(0, Math.floor((minX - x0) / dx)), i1 = Math.min(nx - 1, Math.ceil((maxX - x0) / dx))
    const j0 = Math.max(0, Math.floor((minY - y0) / dy)), j1 = Math.min(ny - 1, Math.ceil((maxY - y0) / dy))
    if (i1 < i0 || j1 < j0) continue
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (Math.abs(d) < 1e-12) continue

    for (let j = j0; j <= j1; j++) {
      const py = y0 + j * dy
      for (let i = i0; i <= i1; i++) {
        const px = x0 + i * dx
        const w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d
        const w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d
        const w2 = 1 - w0 - w1
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue
        const z = w0 * az + w1 * bz + w2 * cz
        const k = j * nx + i
        if (z > h[k]) h[k] = z
      }
    }
  }
  for (let k = 0; k < h.length; k++) if (h[k] === -Infinity) h[k] = NaN
  return h
}

/**
 * 网格内外判定（+Z 射线奇偶）。三角形先按 XY 分桶，单个查询只看附近几十个三角形。
 * 直接遍历 14k 三角形会把过切分类拖成秒级卡顿。
 */
export function makeInside(mesh: { pos: number[]; idx: number[] }, cell = 4) {
  const P = mesh.pos, IX = mesh.idx
  const tri = IX.length / 3
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (let t = 0; t < tri; t++) {
    for (let k = 0; k < 3; k++) {
      const i = IX[t * 3 + k] * 3
      if (P[i] < minX) minX = P[i]
      if (P[i] > maxX) maxX = P[i]
      if (P[i + 1] < minY) minY = P[i + 1]
      if (P[i + 1] > maxY) maxY = P[i + 1]
    }
  }
  const nx = Math.max(1, Math.ceil((maxX - minX) / cell))
  const ny = Math.max(1, Math.ceil((maxY - minY) / cell))
  const buckets: number[][] = Array.from({ length: nx * ny }, () => [])
  for (let t = 0; t < tri; t++) {
    const a = IX[t * 3] * 3, b = IX[t * 3 + 1] * 3, d = IX[t * 3 + 2] * 3
    const i0 = Math.max(0, Math.floor((Math.min(P[a], P[b], P[d]) - minX) / cell))
    const i1 = Math.min(nx - 1, Math.floor((Math.max(P[a], P[b], P[d]) - minX) / cell))
    const j0 = Math.max(0, Math.floor((Math.min(P[a + 1], P[b + 1], P[d + 1]) - minY) / cell))
    const j1 = Math.min(ny - 1, Math.floor((Math.max(P[a + 1], P[b + 1], P[d + 1]) - minY) / cell))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) buckets[j * nx + i].push(t)
  }
  return (x: number, y: number, z: number): boolean => {
    const bi = Math.floor((x - minX) / cell), bj = Math.floor((y - minY) / cell)
    if (bi < 0 || bj < 0 || bi >= nx || bj >= ny) return false
    const list = buckets[bj * nx + bi]
    let c = 0
    for (const t of list) {
      const a = IX[t * 3] * 3, b = IX[t * 3 + 1] * 3, d = IX[t * 3 + 2] * 3
      const ax = P[a], ay = P[a + 1], az = P[a + 2]
      const bx = P[b], by = P[b + 1], bz = P[b + 2]
      const cx = P[d], cy = P[d + 1], cz = P[d + 2]
      const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
      if (Math.abs(det) < 1e-12) continue
      const w0 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det
      const w1 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det
      if (w0 < 0 || w1 < 0 || w0 + w1 > 1) continue
      if (w0 * az + w1 * bz + (1 - w0 - w1) * cz > z) c++
    }
    return c % 2 === 1
  }
}

export interface ResultMesh {
  pos: Float32Array
  idx: Uint32Array
  col: Float32Array
  gougeCells: number
  gougeArea: number
  maxDepth: number
  gougeMask: Uint8Array
  undercutCells: number
  voidMask: Uint8Array
}

/**
 * 结果模型：顶面 + 相邻高度差处的竖直侧壁。
 * 给了设计高度场就逐格比对，低于设计面的格子染红并统计（2.5D 过切判据）。
 */
export function resultGeometry(zm: ZMap, design: Float32Array | null, tol = 0.05,
  columnSolid?: (x: number, y: number, zLo: number, zHi: number) => boolean): ResultMesh {
  const { nx, ny, x0, y0, dx, dy } = zm
  const P: number[] = [], I: number[] = [], C: number[] = []
  const TOP = [0.56, 0.66, 0.75]
  const WALL = [0.40, 0.49, 0.60]
  const BAD = [0.86, 0.20, 0.16]
  const isBad = new Uint8Array(nx * ny)
  const voidMask = new Uint8Array(nx * ny)
  let gougeCells = 0, undercutCells = 0, maxDepth = 0
  if (design) {
    const raw = new Uint8Array(nx * ny)
    const flat = (i: number, j: number) => {
      const k = j * nx + i
      const d0 = design[k]
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const ii = i + di, jj = j + dj
          if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue
          const d = design[jj * nx + ii]
          if (!isFinite(d) || Math.abs(d - d0) > 0.2) return false
        }
      }
      return true
    }
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        const d = design[k]
        if (!isFinite(d)) continue
        const dz = d - zm.h[k]
        if (dz > tol) { if (dz > maxDepth) maxDepth = dz; if (flat(i, j)) raw[k] = 1 }
      }
    }
    // 腐蚀一格：刀盘边缘压到薄壁的近侧格是网格离散假阳性，四面都有才算真过切
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i
        if (!(raw[k] && raw[k - 1] && raw[k + 1] && raw[k - nx] && raw[k + nx])) continue
        // 切削面到设计面之间若中间是空的，就是倒扣/侧槽——高度场表达不了，不能算过切
        if (columnSolid) {
          const x = x0 + i * dx, y = y0 + j * dy
          const lo = zm.h[k], hi = design[k]
          let solid = true
          for (let t = 1; t <= 4; t++) {
            if (!columnSolid(x, y, lo + ((hi - lo) * t) / 5)) { solid = false; break }
          }
          if (!solid) { voidMask[k] = 1; undercutCells++; continue }
        }
        isBad[k] = 1; gougeCells++
      }
    }
  }
  const VOID = [0.95, 0.74, 0.20]
  const vert = (i: number, j: number, z: number, bad: number) => {
    P.push(x0 + i * dx, y0 + j * dy, z)
    const c = bad === 2 ? BAD : bad === 1 ? VOID : TOP
    C.push(c[0], c[1], c[2])
    return P.length / 3 - 1
  }
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const k = j * nx + i
      const b = (isBad[k] | isBad[k + 1] | isBad[k + nx] | isBad[k + nx + 1]) ? 2
        : (voidMask[k] | voidMask[k + 1] | voidMask[k + nx] | voidMask[k + nx + 1]) ? 1 : 0
      const a0 = vert(i, j, zm.h[k], b)
      const a1 = vert(i + 1, j, zm.h[k + 1], b)
      const a2 = vert(i, j + 1, zm.h[k + nx], b)
      const a3 = vert(i + 1, j + 1, zm.h[k + nx + 1], b)
      I.push(a0, a2, a1, a1, a2, a3)
    }
  }
  const wall = (x1: number, y1: number, za: number, x2: number, y2: number, zb: number, bad: number) => {
    const s = P.length / 3
    P.push(x1, y1, za, x2, y2, zb, x2, y2, Math.min(za, zb), x1, y1, Math.min(za, zb))
    const c = bad === 2 ? BAD : WALL
    for (let q = 0; q < 4; q++) C.push(c[0], c[1], c[2])
    I.push(s, s + 1, s + 2, s, s + 2, s + 3)
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      const h0 = zm.h[k]
      if (i + 1 < nx && Math.abs(zm.h[k + 1] - h0) > tol) {
        const x = x0 + (i + 0.5) * dx, y = y0 + j * dy
        wall(x, y, h0, x, y, zm.h[k + 1], isBad[k] | isBad[k + 1])
      }
      if (j + 1 < ny && Math.abs(zm.h[k + nx] - h0) > tol) {
        const x = x0 + i * dx, y = y0 + (j + 0.5) * dy
        wall(x, y, h0, x, y, zm.h[k + nx], isBad[k] | isBad[k + nx])
      }
    }
  }
  return {
    pos: new Float32Array(P), idx: new Uint32Array(I), col: new Float32Array(C),
    gougeCells, gougeArea: +(gougeCells * dx * dy).toFixed(2), maxDepth: +maxDepth.toFixed(3),
    gougeMask: isBad, undercutCells, voidMask
  }
}
