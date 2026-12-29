/**
 * 体素布尔：把毛坯和零件都装进同一个 0.5 mm 栅格，刀具扫掠体逐层挖掉，
 * 再逐格比对「零件该有材料 vs 实际还剩材料」，得到的是真三维过切体积，不是 2.5D 投影。
 */
export interface VBounds { min: [number, number, number]; max: [number, number, number] }
export interface VMove { kind: 'rapid' | 'cut'; x1: number; y1: number; z1: number; x2: number; y2: number; z2: number }

export interface LeftoverRegion {
  id: number
  volume: number            // mm³（合计）
  skin: number              // 其中"余量皮"（离零件表面 ≤ 阈值）
  real: number              // 其中"真残料"（> 阈值，真够不着）
  bbox: [number, number, number, number, number, number]
  reason: 'blocked' | 'narrow' | 'residual'
}

export interface VoxelStats {
  nx: number; ny: number; nz: number; cell: number
  gougeVoxels: number
  gougeVolume: number       // mm³
  gougeFaces: number        // 红色网格三角面
  leftoverVoxels: number
  leftoverVolume: number    // mm³（合计）
  leftoverInShadow: number  // 落在零件"影子"（该列有零件料）里的残余 → 真未加工
  leftoverOutside: number   // 影子外的余料环 → 铣穿后属可弃料
  skinVolume: number        // 余量皮（离零件表面 ≤ skinMm，属精加工余量，忽略）
  realVolume: number        // 真残料（> skinMm）
  skinMm: number
  regions: LeftoverRegion[]
  ms: number
}

export interface VoxelMesh { pos: Float32Array; idx: Uint32Array }

const idx3 = (i: number, j: number, k: number, nx: number, ny: number) => (k * ny + j) * nx + i

export function voxelCheck(
  mesh: { pos: number[]; idx: number[] },
  moves: VMove[],
  b: VBounds,
  tool: { diameter: number; length: number },
  cell = 0.5,
  opts: { initialSolid?: Uint8Array; initFrom?: (x: number, y: number, z: number) => boolean; skinMm?: number } = {}
): {
  stats: VoxelStats
  badMesh: VoxelMesh
  leftMesh: VoxelMesh
  finalSolid: Uint8Array
  partField: Uint8Array
  grid: { nx: number; ny: number; nz: number; min: [number, number, number]; cell: number }
} {
  const t0 = Date.now()
  // 约定：每格代表它的中心点（min + (k+0.5)*cell），避免"表面正好落在格边界"时的归属歧义
  const nx = Math.max(2, Math.ceil((b.max[0] - b.min[0]) / cell))
  const ny = Math.max(2, Math.ceil((b.max[1] - b.min[1]) / cell))
  const nz = Math.max(2, Math.ceil((b.max[2] - b.min[2]) / cell))
  const cAt = (i: number, axis: 0 | 1 | 2) => b.min[axis] + (i + 0.5) * cell
  /** 第一个中心 ≥ v 的格号 */
  const firstAtOrAbove = (v: number, axis: 0 | 1 | 2) => Math.ceil((v - b.min[axis]) / cell - 0.5)
  /** 第一个中心 > v 的格号 */
  const firstAbove = (v: number, axis: 0 | 1 | 2) => Math.floor((v - b.min[axis]) / cell - 0.5) + 1
  /** 最后一个中心 < v 的格号 */
  const lastBelow = (v: number, axis: 0 | 1 | 2) => Math.ceil((v - b.min[axis]) / cell - 0.5) - 1
  const N = nx * ny * nz
  const solid = new Uint8Array(N)          // 毛坯：初始全实心
  if (opts.initialSolid && opts.initialSolid.length === N) {
    // 接力：第二装夹从上一装夹的剩余实体开始
    solid.set(opts.initialSolid)
  } else if (opts.initFrom) {
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (opts.initFrom(cAt(i, 0), cAt(j, 1), cAt(k, 2))) solid[idx3(i, j, k, nx, ny)] = 1
    }
  } else {
    solid.fill(1)
  }
  const part = new Uint8Array(N)           // 设计零件

  // ---- 1) 零件体素化：按 XY 列做射线奇偶填充 ----
  const P = mesh.pos, IX = mesh.idx
  const colTris: number[][] = new Array(nx * ny)
  for (let i = 0; i < colTris.length; i++) colTris[i] = []
  for (let t = 0; t + 2 < IX.length; t += 3) {
    const a = IX[t] * 3, c = IX[t + 1] * 3, d = IX[t + 2] * 3
    const x0 = Math.min(P[a], P[c], P[d]), x1 = Math.max(P[a], P[c], P[d])
    const y0 = Math.min(P[a + 1], P[c + 1], P[d + 1]), y1 = Math.max(P[a + 1], P[c + 1], P[d + 1])
    const i0 = Math.max(0, Math.floor((x0 - b.min[0]) / cell)), i1 = Math.min(nx - 1, Math.ceil((x1 - b.min[0]) / cell))
    const j0 = Math.max(0, Math.floor((y0 - b.min[1]) / cell)), j1 = Math.min(ny - 1, Math.ceil((y1 - b.min[1]) / cell))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) colTris[j * nx + i].push(t)
  }
  const zs: number[] = []
  for (let j = 0; j < ny; j++) {
    const py = cAt(j, 1)
    for (let i = 0; i < nx; i++) {
      const px = cAt(i, 0)
      zs.length = 0
      for (const t of colTris[j * nx + i]) {
        const a = IX[t] * 3, c = IX[t + 1] * 3, d = IX[t + 2] * 3
        const det = (P[c + 1] - P[d + 1]) * (P[a] - P[d]) + (P[d] - P[c]) * (P[a + 1] - P[d + 1])
        if (Math.abs(det) < 1e-12) continue
        const w0 = ((P[c + 1] - P[d + 1]) * (px - P[d]) + (P[d] - P[c]) * (py - P[d + 1])) / det
        const w1 = ((P[d + 1] - P[a + 1]) * (px - P[d]) + (P[a] - P[d]) * (py - P[d + 1])) / det
        const w2 = 1 - w0 - w1
        if (w0 < 0 || w1 < 0 || w2 < 0) continue
        zs.push(w0 * P[a + 2] + w1 * P[c + 2] + w2 * P[d + 2])
      }
      if (zs.length < 2) continue
      zs.sort((m, n) => m - n)
      for (let q = 0; q + 1 < zs.length; q += 2) {
        const k0 = Math.max(0, firstAbove(zs[q], 2))
        const k1 = Math.min(nz - 1, lastBelow(zs[q + 1], 2))
        for (let k = k0; k <= k1; k++) part[idx3(i, j, k, nx, ny)] = 1
      }
    }
  }

  // 接力种子与零件求并：半成品毛坯一定包含设计零件的实体。
  // 否则上一装夹把表面切到设计面时，边界那圈格子会变成"过切"——那是口径错，不是真过切。
  if (opts.initialSolid || opts.initFrom) {
    for (let q = 0; q < N; q++) if (part[q]) solid[q] = 1
  }

  // ---- 2) 刀具扫掠：按层累积 2D 覆盖掩膜，再一次性挖到刃长高度 ----
  const r = tool.diameter / 2
  const flute = tool.length > 0 ? tool.length : 20
  const masks = new Map<number, Uint8Array>()
  const stamp = (mask: Uint8Array, cx: number, cy: number) => {
    const i0 = Math.max(0, Math.floor((cx - r - b.min[0]) / cell)), i1 = Math.min(nx - 1, Math.ceil((cx + r - b.min[0]) / cell))
    const j0 = Math.max(0, Math.floor((cy - r - b.min[1]) / cell)), j1 = Math.min(ny - 1, Math.ceil((cy + r - b.min[1]) / cell))
    const r2 = r * r
    for (let j = j0; j <= j1; j++) {
      const py = cAt(j, 1)
      for (let i = i0; i <= i1; i++) {
        const px = cAt(i, 0)
        if ((px - cx) ** 2 + (py - cy) ** 2 >= r2) continue
        mask[j * nx + i] = 1
      }
    }
  }
  for (const m of moves) {
    if (m.kind !== 'cut') continue
    const len = Math.hypot(m.x2 - m.x1, m.y2 - m.y1) || 1e-3
    const n = Math.max(1, Math.ceil(len / cell))
    for (let s = 0; s <= n; s++) {
      const t = s / n
      const cx = m.x1 + (m.x2 - m.x1) * t
      const cy = m.y1 + (m.y2 - m.y1) * t
      const cz = m.z1 + (m.z2 - m.z1) * t
      const kk = firstAtOrAbove(cz, 2)
      let mask = masks.get(kk)
      if (!mask) { mask = new Uint8Array(nx * ny); masks.set(kk, mask) }
      stamp(mask, cx, cy)
    }
  }
  const fluteCells = Math.max(1, Math.round(flute / cell))
  for (const [kk, mask] of masks) {
    const kTop = Math.min(nz - 1, kk + fluteCells)
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        if (!mask[j * nx + i]) continue
        for (let k = Math.max(0, kk); k <= kTop; k++) solid[idx3(i, j, k, nx, ny)] = 0
      }
    }
  }

  // ---- 3) 比对：过切（零件有料被切走）/ 未加工（不是零件却还剩料） ----
  const bad: number[] = []
  const left = new Uint8Array(N)
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const q = idx3(i, j, k, nx, ny)
        if (part[q] && !solid[q]) bad.push(q)
        else if (!part[q] && solid[q]) left[q] = 1
      }
    }
  }

  // ---- 3a) 余量皮 / 真残料：先做一次"到零件表面"的距离变换（BFS，最多 8 格） ----
  // 行业口径（FreeCAD Rest Machining / BREP_cam rest_rough）：薄于阈值的残料直接忽略，
  // 否则墙边那层 0.5mm 的皮会把"未加工"撑到几十立方厘米。
  const skinMm = opts.skinMm ?? 1
  const skinCells = Math.max(1, Math.round(skinMm / cell))
  const dist = new Uint8Array(N).fill(255)
  {
    const queue = new Int32Array(N)
    let qh = 0, qt = 0
    for (let q = 0; q < N; q++) if (part[q]) { dist[q] = 0; queue[qt++] = q }
    const nxny = nx * ny
    while (qh < qt) {
      const q = queue[qh++]
      const d = dist[q]
      if (d >= skinCells + 1) continue
      const i = q % nx, j = Math.floor(q / nx) % ny, k = Math.floor(q / nxny)
      const nb = [i > 0 ? q - 1 : -1, i + 1 < nx ? q + 1 : -1, j > 0 ? q - nx : -1, j + 1 < ny ? q + nx : -1, k > 0 ? q - nxny : -1, k + 1 < nz ? q + nxny : -1]
      for (const n2 of nb) {
        if (n2 >= 0 && dist[n2] === 255) { dist[n2] = d + 1; queue[qt++] = n2 }
      }
    }
  }
  let skinVol = 0, realVol = 0

  // 影子栅格：零件 XY 投影（与体素框无关，框被裁小也不会把"影子内"算成外面）
  const sCell = 1
  const sNx = Math.max(1, Math.ceil((b.max[0] - b.min[0]) / sCell))
  const sNy = Math.max(1, Math.ceil((b.max[1] - b.min[1]) / sCell))
  const shadow = new Uint8Array(sNx * sNy)
  for (let t = 0; t < mesh.idx.length; t += 3) {
    const a = mesh.idx[t] * 3, c1 = mesh.idx[t + 1] * 3, c2 = mesh.idx[t + 2] * 3
    const x0 = Math.min(mesh.pos[a], mesh.pos[c1], mesh.pos[c2]), x1 = Math.max(mesh.pos[a], mesh.pos[c1], mesh.pos[c2])
    const y0 = Math.min(mesh.pos[a + 1], mesh.pos[c1 + 1], mesh.pos[c2 + 1]), y1 = Math.max(mesh.pos[a + 1], mesh.pos[c1 + 1], mesh.pos[c2 + 1])
    const i0 = Math.max(0, Math.floor((x0 - b.min[0]) / sCell)), i1 = Math.min(sNx - 1, Math.floor((x1 - b.min[0]) / sCell))
    const j0 = Math.max(0, Math.floor((y0 - b.min[1]) / sCell)), j1 = Math.min(sNy - 1, Math.floor((y1 - b.min[1]) / sCell))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) shadow[j * sNx + i] = 1
  }
  const inShadowXY = (x: number, y: number) => {
    const i = Math.floor((x - b.min[0]) / sCell), j = Math.floor((y - b.min[1]) / sCell)
    return i >= 0 && j >= 0 && i < sNx && j < sNy && shadow[j * sNx + i] === 1
  }

  // ---- 3b) 未加工区连块 + 判定原因 ----
  const topPart = new Int16Array(nx * ny).fill(-1)
  for (let k = nz - 1; k >= 0; k--) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const c = j * nx + i
        if (topPart[c] < 0 && part[idx3(i, j, k, nx, ny)]) topPart[c] = k
      }
    }
  }
  const seen = new Uint8Array(N)
  const regions: LeftoverRegion[] = []
  let inShadow = 0, outside = 0
  const R2 = tool.diameter * tool.diameter
  const stack: number[] = []
  for (let q0 = 0; q0 < N; q0++) {
    if (!left[q0] || seen[q0]) continue
    stack.length = 0
    stack.push(q0)
    seen[q0] = 1
    let cnt = 0
    let rSkin = 0, rReal = 0
    let mnI = nx, mxI = 0, mnJ = ny, mxJ = 0, mnK = nz, mxK = 0
    let blocked = false
    while (stack.length) {
      const q = stack.pop() as number
      const i = q % nx, j = Math.floor(q / nx) % ny, k = Math.floor(q / (nx * ny))
      cnt++
      // 余量皮/真残料只在零件"影子内"统计：影子外的料是可弃余料，不该混进来
      if (inShadowXY(cAt(i, 0), cAt(j, 1))) {
        inShadow += cell ** 3
        if (dist[q] !== 255 && dist[q] <= skinCells) { skinVol += cell ** 3; rSkin += cell ** 3 }
        else { realVol += cell ** 3; rReal += cell ** 3 }
      } else outside += cell ** 3
      if (i < mnI) mnI = i
      if (i > mxI) mxI = i
      if (j < mnJ) mnJ = j
      if (j > mxJ) mxJ = j
      if (k < mnK) mnK = k
      if (k > mxK) mxK = k
      if (!blocked && topPart[j * nx + i] > k) blocked = true
      if (i > 0 && left[q - 1] && !seen[q - 1]) { seen[q - 1] = 1; stack.push(q - 1) }
      if (i + 1 < nx && left[q + 1] && !seen[q + 1]) { seen[q + 1] = 1; stack.push(q + 1) }
      if (j > 0 && left[q - nx] && !seen[q - nx]) { seen[q - nx] = 1; stack.push(q - nx) }
      if (j + 1 < ny && left[q + nx] && !seen[q + nx]) { seen[q + nx] = 1; stack.push(q + nx) }
      if (k > 0 && left[q - nx * ny] && !seen[q - nx * ny]) { seen[q - nx * ny] = 1; stack.push(q - nx * ny) }
      if (k + 1 < nz && left[q + nx * ny] && !seen[q + nx * ny]) { seen[q + nx * ny] = 1; stack.push(q + nx * ny) }
    }
    const vol = cnt * cell ** 3
    if (vol < 5) continue
    const span = Math.max((mxI - mnI + 1) * cell, (mxJ - mnJ + 1) * cell)
    const reason: LeftoverRegion['reason'] = blocked ? 'blocked' : (span * span < R2 ? 'narrow' : 'residual')
    regions.push({
      id: regions.length + 1,
      volume: +vol.toFixed(1),
      skin: +rSkin.toFixed(1),
      real: +rReal.toFixed(1),
      bbox: [
        +(b.min[0] + mnI * cell).toFixed(1), +(b.min[1] + mnJ * cell).toFixed(1), +(b.min[2] + mnK * cell).toFixed(1),
        +(b.min[0] + (mxI + 1) * cell).toFixed(1), +(b.min[1] + (mxJ + 1) * cell).toFixed(1), +(b.min[2] + (mxK + 1) * cell).toFixed(1)
      ],
      reason
    })
  }
  regions.sort((x, y2) => y2.volume - x.volume)

  // ---- 4) 过切体素 → 红方块（只画坏格子，量很小） ----
  const pos = new Float32Array(bad.length * 24), index = new Uint32Array(bad.length * 36)
  let pn = 0, inx = 0
  const cube = (x: number, y: number, z: number) => {
    const s = cell, v = pn / 3
    const p = [
      [x, y, z], [x + s, y, z], [x + s, y + s, z], [x, y + s, z],
      [x, y, z + s], [x + s, y, z + s], [x + s, y + s, z + s], [x, y + s, z + s]
    ]
    for (const q of p) { pos[pn++] = q[0]; pos[pn++] = q[1]; pos[pn++] = q[2] }
    const idx36 = [
      v, v + 2, v + 1, v, v + 3, v + 2,
      v + 4, v + 5, v + 6, v + 4, v + 6, v + 7,
      v, v + 1, v + 5, v, v + 5, v + 4,
      v + 1, v + 2, v + 6, v + 1, v + 6, v + 5,
      v + 2, v + 3, v + 7, v + 2, v + 7, v + 6,
      v + 3, v, v + 4, v + 3, v + 4, v + 7
    ]
    for (const t of idx36) index[inx++] = t
  }
  for (const q of bad) {
    const i = q % nx
    const j = Math.floor(q / nx) % ny
    const k = Math.floor(q / (nx * ny))
    cube(cAt(i, 0) - cell / 2, cAt(j, 1) - cell / 2, cAt(k, 2) - cell / 2)
  }

  // 未加工体素 → 另一套网格（界面里染蓝）
  let nl = 0
  for (let q = 0; q < N; q++) if (left[q]) nl++
  const lpos = new Float32Array(nl * 24), lidx = new Uint32Array(nl * 36)
  let lpn = 0, linx = 0
  for (let q = 0; q < N; q++) {
    if (!left[q]) continue
    const i = q % nx
    const j = Math.floor(q / nx) % ny
    const k = Math.floor(q / (nx * ny))
    const s0 = lpn / 3
    const x = cAt(i, 0) - cell / 2, y = cAt(j, 1) - cell / 2, z = cAt(k, 2) - cell / 2
    const p8 = [
      [x, y, z], [x + cell, y, z], [x + cell, y + cell, z], [x, y + cell, z],
      [x, y, z + cell], [x + cell, y, z + cell], [x + cell, y + cell, z + cell], [x, y + cell, z + cell]
    ]
    for (const v of p8) { lpos[lpn++] = v[0]; lpos[lpn++] = v[1]; lpos[lpn++] = v[2] }
    const li36 = [
      s0, s0 + 2, s0 + 1, s0, s0 + 3, s0 + 2,
      s0 + 4, s0 + 5, s0 + 6, s0 + 4, s0 + 6, s0 + 7,
      s0, s0 + 1, s0 + 5, s0, s0 + 5, s0 + 4,
      s0 + 1, s0 + 2, s0 + 6, s0 + 1, s0 + 6, s0 + 5,
      s0 + 2, s0 + 3, s0 + 7, s0 + 2, s0 + 7, s0 + 6,
      s0 + 3, s0, s0 + 4, s0 + 3, s0 + 4, s0 + 7
    ]
    for (const t of li36) lidx[linx++] = t
  }

  return {
    stats: {
      nx, ny, nz, cell,
      gougeVoxels: bad.length,
      gougeVolume: +(bad.length * cell ** 3).toFixed(1),
      gougeFaces: inx / 3,
      leftoverVoxels: regions.reduce((a, r) => a + Math.round(r.volume / cell ** 3), 0),
      leftoverVolume: +regions.reduce((a, r) => a + r.volume, 0).toFixed(1),
      leftoverInShadow: +inShadow.toFixed(1),
      skinVolume: +skinVol.toFixed(1),
      realVolume: +realVol.toFixed(1),
      skinMm,
      leftoverOutside: +outside.toFixed(1),
      regions,
      ms: Date.now() - t0
    },
    badMesh: { pos: pos.subarray(0, pn), idx: index.subarray(0, inx) },
    leftMesh: { pos: lpos.subarray(0, lpn), idx: lidx.subarray(0, linx) },
    finalSolid: solid,
    partField: part,
    grid: { nx, ny, nz, min: [b.min[0], b.min[1], b.min[2]], cell }
  }
}
