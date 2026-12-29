/**
 * OCL（OpenCAMLib WASM）接入层：三轴 3D 曲面刀路。
 *
 * 为什么用 OCL：drop-cutter / waterline 是 3D 刀路的工业级基础算法，
 * FreeCAD 的 Waterline 工序直接调它。自研等距偏置+曲面投影既慢又难验。
 *
 * 本模块不静态 import OCL——把 ocl 对象当参数注入：
 *   - 应用里：const ocl = await import('@opencamlib/opencamlib')（Vite 走 browser 字段）
 *   - Node 探针里：require(browser.js) 并伪造 window
 * 这样同一份逻辑在两边都能跑、都能被验收。
 *
 * 重要的包内坑（实测）：
 *   1) STLSurf.triangles 未初始化，addTriangle 会静默丢弃 → 必须自己赋 [] 并直接塞数值三元组
 *   2) emscripten 版全部是异步链（Promise），getPoints()/getLoops() 要 await
 *   3) 返回的 z 是**刀尖**高度（不是球心）：球刀贴斜面抬升 R(1/cosα−1)，平底刀抬升 R·tanα
 */

export interface OclModule {
  STLSurf: any
  Point: any
  Line: any
  Path: any
  PathDropCutter: any
  Waterline: any
  CylCutter: any
  BallCutter: any
  BullCutter: any
}

export interface TriMesh { pos: ArrayLike<number>; idx: ArrayLike<number> }
export interface Box3 { min: [number, number, number]; max: [number, number, number] }

export type Pt3 = [number, number, number]

export interface Finish3dParams {
  /** 行切方向（度，0 = 沿 X） */
  angleDeg: number
  /** 行距 mm */
  stepover: number
  /** 采样步长 mm（越小越贴形，也越慢） */
  sampling: number
  tool: 'cyl' | 'ball' | 'bull'
  diameter: number
  /** 刃长 / 有效长度 */
  length: number
  /** bull 刀的圆角半径 */
  cornerR?: number
  /** 起始高度（快速面下刀点），一般给毛坯顶 + 2 */
  zTop: number
  /** 只加工这个 Z 以上的区域（用于分层精加工，可省略） */
  zMin?: number
  /** 边界内缩，避免刀贴毛坯外沿 */
  margin?: number
}

export interface Finish3dResult {
  points: Pt3[]
  lines: Pt3[][]      // 每行切段一个数组（行与行之间要抬刀）
  spans: number
  ms: number
}

/** 把三角网格转成 OCL 的 STLSurf（见文件头坑 1） */
export function toSurf(ocl: OclModule, mesh: TriMesh): any {
  const { pos, idx } = mesh
  const surf = new ocl.STLSurf()
  surf.triangles = []
  const tris = surf.triangles as number[][][]
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3
    const p1 = [pos[a], pos[a + 1], pos[a + 2]]
    const p2 = [pos[b], pos[b + 1], pos[b + 2]]
    const p3 = [pos[c], pos[c + 1], pos[c + 2]]
    // 退化三角形会让 OCL 的 kd-tree 建不起来，直接跳过
    if (degenerate(p1, p2, p3)) continue
    tris.push([p1, p2, p3])
  }
  return surf
}

function degenerate(a: number[], b: number[], c: number[]): boolean {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
  const cx = uy * vz - uz * vy
  const cy = uz * vx - ux * vz
  const cz = ux * vy - uy * vx
  return Math.hypot(cx, cy, cz) < 1e-9
}

export function makeCutter(ocl: OclModule, p: Finish3dParams): any {
  if (p.tool === 'ball') return new ocl.BallCutter(p.diameter, p.length)
  if (p.tool === 'bull') return new ocl.BullCutter(p.diameter, p.length, p.cornerR ?? p.diameter / 8)
  return new ocl.CylCutter(p.diameter, p.length)
}

/** 行切线：在 box 的 XY 投影里按方向生成等距直线段 */
export function rasterSegments(box: Box3, angleDeg: number, stepover: number, margin = 0): { a: Pt3; b: Pt3 }[] {
  const th = (angleDeg * Math.PI) / 180
  const cos = Math.cos(th), sin = Math.sin(th)
  // 转到行切坐标系：u 沿行进方向，v 垂直
  const cx = (box.min[0] + box.max[0]) / 2
  const cy = (box.min[1] + box.max[1]) / 2
  const hx = (box.max[0] - box.min[0]) / 2 - margin
  const hy = (box.max[1] - box.min[1]) / 2 - margin
  if (hx <= 0 || hy <= 0) return []
  // 外接半径：保证旋转后仍覆盖整个矩形
  const R = Math.hypot(hx, hy)
  const n = Math.max(1, Math.floor((2 * R) / stepover))
  const out: { a: Pt3; b: Pt3 }[] = []
  const z = box.max[2]
  for (let i = 0; i <= n; i++) {
    const v = -R + i * stepover
    if (v > R) break
    // 直线 v = 常数，在旋转坐标里；裁到矩形
    const seg = clipLineToRect(cx, cy, cos, sin, v, hx, hy)
    if (!seg) continue
    const [u0, u1] = seg
    out.push({
      a: [cx + cos * u0 - sin * v, cy + sin * u0 + cos * v, z],
      b: [cx + cos * u1 - sin * v, cy + sin * u1 + cos * v, z]
    })
  }
  return out
}

/** 直线 (u 变化, v 固定) 与轴对齐矩形的交，返回 u 区间 */
function clipLineToRect(cx: number, cy: number, cos: number, sin: number, v: number, hx: number, hy: number): [number, number] | null {
  // 参数化：P(u) = (cos·u − sin·v, sin·u + cos·v)，需落在 |x−cx|≤hx, |y−cy|≤hy
  let lo = -1e9, hi = 1e9
  const clip = (num: (u: number) => number, half: number) => {
    // |num(u)| ≤ half → a·u ≤ b
    const a = num(1) - num(0)
    const b0 = num(0)
    if (Math.abs(a) < 1e-12) { if (Math.abs(b0) > half) { lo = 1e9; hi = -1e9 } return }
    const u1 = (-half - b0) / a
    const u2 = (half - b0) / a
    lo = Math.max(lo, Math.min(u1, u2))
    hi = Math.min(hi, Math.max(u1, u2))
  }
  clip((u) => cos * u - sin * v, hx)
  clip((u) => sin * u + cos * v, hy)
  if (hi - lo < 1e-9) return null
  return [lo, hi]
}

/**
 * 3D 平行精加工：行切 + 沿 Z 投影（drop-cutter）。
 * 返回 CL 点（刀尖位置）；每段结束回到 zTop（由调用方插快速）。
 */
export async function parallelFinish(ocl: OclModule, surf: any, segs: { a: Pt3; b: Pt3 }[], p: Finish3dParams): Promise<Finish3dResult> {
  const t0 = Date.now()
  const cutter = makeCutter(ocl, p)
  const points: Pt3[] = []
  const lines: Pt3[][] = []

  for (const s of segs) {
    const pdc = new ocl.PathDropCutter()
    pdc.setSTL(surf)
    pdc.setCutter(cutter)
    const path = new ocl.Path()
    path.append(new ocl.Line(
      new ocl.Point(s.a[0], s.a[1], p.zTop),
      new ocl.Point(s.b[0], s.b[1], p.zTop)
    ))
    pdc.setPath(path)
    pdc.setSampling(p.sampling)
    pdc.run()
    const pts: Pt3[] = await pdc.getPoints()
    const line: Pt3[] = []
    for (const q of pts) {
      if (p.zMin !== undefined && q[2] < p.zMin) continue
      line.push([q[0], q[1], q[2]])
      points.push([q[0], q[1], q[2]])
    }
    if (line.length > 1) lines.push(line)
  }

  return { points, lines, spans: segs.length, ms: Date.now() - t0 }
}

/** 等高（waterline）：给一层 Z，返回闭合轮廓点 */
export async function waterline(ocl: OclModule, surf: any, z: number, p: Finish3dParams): Promise<{ loops: Pt3[][]; ms: number }> {
  const t0 = Date.now()
  const wl = new ocl.Waterline()
  wl.setSTL(surf)
  wl.setCutter(makeCutter(ocl, p))
  wl.setSampling(p.sampling)
  wl.setZ(z)
  wl.run()
  const loops: Pt3[][] = await wl.getLoops()
  return { loops, ms: Date.now() - t0 }
}

/**
 * CL 点 → Segment[]（现有 planMoves / 仿真 / NC 共用同一份数据）。
 * 行内点连成 cut 段，行与行之间插 rapid 段（planMoves 会自动抬到安全面再定位）。
 */
export function clToSegments(lines: Pt3[][], feed: number): { segments: any[]; cutLength: number } {
  const segments: any[] = []
  let cutLength = 0
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i]
      segments.push({ x1: a[0], y1: a[1], z1: a[2], x2: b[0], y2: b[1], z2: b[2], kind: 'cut', feed })
      cutLength += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    }
    const last = line[line.length - 1]
    segments.push({ x1: last[0], y1: last[1], z1: last[2], x2: last[0], y2: last[1], z2: last[2], kind: 'rapid' })
  }
  return { segments, cutLength }
}

/**
 * 近垂直面的"墙顶"栅格：OCL 的 push-cutter 在竖直面上会打 facetPush() tval 越界警告，
 * 那些位置的结果不可信。只标"刀点低于墙顶"的位置——刀在墙上方走过是正常的，
 * 盲目标"附近有竖直面"会把整个外圈都染黄（实测 45% 都报警）。
 */
export function wallTopGrid(mesh: TriMesh, box: Box3, cell = 1): { top: Float32Array; nx: number; ny: number; ox: number; oy: number; cell: number } {
  const nx = Math.max(1, Math.ceil((box.max[0] - box.min[0]) / cell))
  const ny = Math.max(1, Math.ceil((box.max[1] - box.min[1]) / cell))
  const top = new Float32Array(nx * ny).fill(-1e9)
  const { pos, idx } = mesh
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2]
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2]
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx
    const len = Math.hypot(cx, cy, cz)
    if (len < 1e-9) continue
    if (Math.abs(cz / len) >= 0.25) continue          // 不够竖直，跳过
    const x0 = Math.min(pos[a], pos[b], pos[c]), x1 = Math.max(pos[a], pos[b], pos[c])
    const y0 = Math.min(pos[a + 1], pos[b + 1], pos[c + 1]), y1 = Math.max(pos[a + 1], pos[b + 1], pos[c + 1])
    const zmax = Math.max(pos[a + 2], pos[b + 2], pos[c + 2])
    const i0 = Math.max(0, Math.floor((x0 - box.min[0]) / cell)), i1 = Math.min(nx - 1, Math.floor((x1 - box.min[0]) / cell))
    const j0 = Math.max(0, Math.floor((y0 - box.min[1]) / cell)), j1 = Math.min(ny - 1, Math.floor((y1 - box.min[1]) / cell))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const q = j * nx + i
      if (zmax > top[q]) top[q] = zmax
    }
  }
  return { top, nx, ny, ox: box.min[0], oy: box.min[1], cell }
}

/** 刀点低于附近竖直墙顶（多于 tol）→ OCL 在该处不可信 */
export function countUntrusted(lines: Pt3[][], g: ReturnType<typeof wallTopGrid>, toolR: number, tol = 1): number {
  const pad = Math.ceil(toolR / g.cell)
  let n = 0
  for (const line of lines) for (const [x, y, z] of line) {
    const i = Math.floor((x - g.ox) / g.cell), j = Math.floor((y - g.oy) / g.cell)
    let hit = false
    for (let dj = -pad; dj <= pad && !hit; dj++) for (let di = -pad; di <= pad && !hit; di++) {
      const ii = i + di, jj = j + dj
      if (ii >= 0 && jj >= 0 && ii < g.nx && jj < g.ny && z < g.top[jj * g.nx + ii] - tol) hit = true
    }
    if (hit) n++
  }
  return n
}
