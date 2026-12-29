/**
 * 六面高度场：从 ±X / ±Y / ±Z 六个方向各做一张"深度图"。
 * 每张图记录沿该方向看到的最近表面坐标，切削时把刀具投影成"圆盘(±Z)"或"矩形(±X/±Y)"打到图上。
 * 六个方向合起来能显示侧壁、侧槽和大部分倒扣——2.5D 单方向做不到的部分。
 */
export type Axis = 0 | 1 | 2
export interface Bounds { min: [number, number, number]; max: [number, number, number] }

/** 六面：axis 是深度方向，sign=+1 表示从正侧看过去（取最大值） */
export interface ViewDir { axis: Axis; sign: 1 | -1 }

export const SIX: ViewDir[] = [
  { axis: 2, sign: 1 }, { axis: 2, sign: -1 },
  { axis: 0, sign: 1 }, { axis: 0, sign: -1 },
  { axis: 1, sign: 1 }, { axis: 1, sign: -1 }
]

export const DIR_NAME = (d: ViewDir) => `${'XYZ'[d.axis]}${d.sign > 0 ? '+' : '-'}`

/** 除深度轴外的两个轴：u 取下一个，v 再下一个（保证右手次序一致） */
function uvAxes(axis: Axis): [Axis, Axis] {
  return [((axis + 1) % 3) as Axis, ((axis + 2) % 3) as Axis]
}

export interface Field {
  dir: ViewDir
  ua: Axis; va: Axis
  nu: number; nv: number
  u0: number; v0: number; du: number; dv: number
  d: Float32Array
}

export function makeField(b: Bounds, dir: ViewDir, cell = 0.7): Field {
  const [ua, va] = uvAxes(dir.axis)
  const uSpan = b.max[ua] - b.min[ua]
  const vSpan = b.max[va] - b.min[va]
  const nu = Math.max(2, Math.round(uSpan / cell) + 1)
  const nv = Math.max(2, Math.round(vSpan / cell) + 1)
  const d = new Float32Array(nu * nv)
  d.fill(dir.sign > 0 ? b.max[dir.axis] : b.min[dir.axis])
  return {
    dir, ua, va, nu, nv,
    u0: b.min[ua], v0: b.min[va],
    du: uSpan / (nu - 1), dv: vSpan / (nv - 1),
    d
  }
}

/** 设计模型的深度图（沿该方向看到的最近表面） */
export function rasterDesign(mesh: { pos: number[]; idx: number[] }, f: Field): Float32Array {
  const { ua, va } = f
  const out = new Float32Array(f.nu * f.nv)
  const init = f.dir.sign > 0 ? -Infinity : Infinity
  out.fill(init)
  const P = mesh.pos, IX = mesh.idx
  for (let t = 0; t + 2 < IX.length; t += 3) {
    const a = IX[t] * 3, b = IX[t + 1] * 3, c = IX[t + 2] * 3
    const au = P[a + ua], av = P[a + va], ad = P[a + f.dir.axis]
    const bu = P[b + ua], bv = P[b + va], bd = P[b + f.dir.axis]
    const cu = P[c + ua], cv = P[c + va], cd = P[c + f.dir.axis]
    const minU = Math.min(au, bu, cu), maxU = Math.max(au, bu, cu)
    const minV = Math.min(av, bv, cv), maxV = Math.max(av, bv, cv)
    const i0 = Math.max(0, Math.floor((minU - f.u0) / f.du)), i1 = Math.min(f.nu - 1, Math.ceil((maxU - f.u0) / f.du))
    const j0 = Math.max(0, Math.floor((minV - f.v0) / f.dv)), j1 = Math.min(f.nv - 1, Math.ceil((maxV - f.v0) / f.dv))
    if (i1 < i0 || j1 < j0) continue
    const det = (bv - cv) * (au - cu) + (cu - bu) * (av - cv)
    if (Math.abs(det) < 1e-12) continue
    for (let j = j0; j <= j1; j++) {
      const pv = f.v0 + j * f.dv
      for (let i = i0; i <= i1; i++) {
        const pu = f.u0 + i * f.du
        const w0 = ((bv - cv) * (pu - cu) + (cu - bu) * (pv - cv)) / det
        const w1 = ((cv - av) * (pu - cu) + (au - cu) * (pv - cv)) / det
        const w2 = 1 - w0 - w1
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue
        const dd = w0 * ad + w1 * bd + w2 * cd
        const k = j * f.nu + i
        if (f.dir.sign > 0 ? dd > out[k] : dd < out[k]) out[k] = dd
      }
    }
  }
  return out
}

/** 切削段在世界坐标下的运动（与后处理同一份 planMoves 结果） */
export interface CutMove {
  kind: 'rapid' | 'cut'
  x1: number; y1: number; z1: number
  x2: number; y2: number; z2: number
}

const V3 = (m: CutMove, t: number, i: number) =>
  i === 0 ? m.x1 + (m.x2 - m.x1) * t
  : i === 1 ? m.y1 + (m.y2 - m.y1) * t
  : m.z1 + (m.z2 - m.z1) * t

/**
 * 把刀具扫掠体打到六张图上。
 * ±Z：圆盘投影（半径 r）；±X/±Y：侧视矩形（宽 2r × 高 = 刃长），因为刀是立起来的圆柱。
 */
export function carveField(f: Field, moves: CutMove[], r: number, fluteLen: number, step = 1.6) {
  const { ua, va, dir } = f
  const axis = dir.axis
  for (const m of moves) {
    if (m.kind !== 'cut') continue
    const len = Math.hypot(m.x2 - m.x1, m.y2 - m.y1, m.z2 - m.z1) || 1e-3
    const n = Math.max(1, Math.ceil(len / step))
    for (let k = 0; k <= n; k++) {
      const t = k / n
      const cx = V3(m, t, 0), cy = V3(m, t, 1), cz = V3(m, t, 2)
      const p = [cx, cy, cz]
      const depth = p[axis]
      if (axis === 2) {
        // 顶视：圆盘，刀底直接压到这个 Z
        stampRect(f, p[ua] - r, p[ua] + r, p[va] - r, p[va] + r, depth, true, 0)
      } else {
        // 侧视：刀杆矩形；只有刀身"够得着"当前表面时才切，否则墙后面那层材料不动
        const other = axis === 0 ? 1 : 0            // 另一个水平轴
        const oVal = p[other]
        if (axis === 0) stampRect(f, oVal - r, oVal + r, cz, cz + fluteLen, depth, false, r)
        else stampRect(f, cz, cz + fluteLen, oVal - r, oVal + r, depth, false, r)
      }
    }
  }
}

function stampRect(f: Field, u0: number, u1: number, v0: number, v1: number, depth: number, round: boolean, reach: number) {
  const i0 = Math.max(0, Math.floor((u0 - f.u0) / f.du)), i1 = Math.min(f.nu - 1, Math.ceil((u1 - f.u0) / f.du))
  const j0 = Math.max(0, Math.floor((v0 - f.v0) / f.dv)), j1 = Math.min(f.nv - 1, Math.ceil((v1 - f.v0) / f.dv))
  if (i1 < i0 || j1 < j0) return
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2
  const r2 = ((u1 - u0) / 2) ** 2
  for (let j = j0; j <= j1; j++) {
    const pv = f.v0 + j * f.dv
    for (let i = i0; i <= i1; i++) {
      const pu = f.u0 + i * f.du
      if (round && (pu - cu) ** 2 + (pv - cv) ** 2 > r2) continue
      const k = j * f.nu + i
      // reach = 0 时是顶视（刀底平面）；否则是侧视，刀身半径范围内的材料才被带走
      if (f.dir.sign > 0) {
        if (reach === 0) { if (depth < f.d[k]) f.d[k] = depth }
        else if (f.d[k] <= depth + reach) f.d[k] = Math.min(f.d[k], depth - reach)
      } else {
        if (reach === 0) { if (depth > f.d[k]) f.d[k] = depth }
        else if (f.d[k] >= depth - reach) f.d[k] = Math.max(f.d[k], depth + reach)
      }
    }
  }
}

export interface FieldMesh {
  pos: number[]; idx: number[]; col: number[]
  gougeCells: number
  gougeArea: number
}

/** 一张高度图 → 三角面（沿深度轴抬起来），顺带用设计图判过切 */
export function fieldGeometry(f: Field, design: Float32Array | null, tol = 0.15): FieldMesh {
  const { nu, nv, ua, va, axis, dir } = f
  const pos: number[] = [], idx: number[] = [], col: number[] = []
  const TOP = [0.56, 0.66, 0.75], BAD = [0.86, 0.20, 0.16]
  const bad = new Uint8Array(nu * nv)
  let gougeCells = 0
  if (design) {
    for (let k = 0; k < nu * nv; k++) {
      const dd = design[k]
      if (!isFinite(dd)) continue
      const over = dir.sign > 0 ? dd - f.d[k] : f.d[k] - dd
      if (over > tol) { bad[k] = 1; gougeCells++ }
    }
  }
  const vtx = (i: number, j: number) => {
    const k = j * nu + i
    const p = [0, 0, 0]
    p[ua] = f.u0 + i * f.du
    p[va] = f.v0 + j * f.dv
    p[axis] = f.d[k]
    pos.push(p[0], p[1], p[2])
    const c = bad[k] ? BAD : TOP
    col.push(c[0], c[1], c[2])
    return pos.length / 3 - 1
  }
  for (let j = 0; j < nv - 1; j++) {
    for (let i = 0; i < nu - 1; i++) {
      const a = vtx(i, j), b = vtx(i + 1, j), c = vtx(i, j + 1), d = vtx(i + 1, j + 1)
      if (dir.sign > 0) idx.push(a, c, b, b, c, d)
      else idx.push(a, b, c, b, d, c)
    }
  }
  return { pos, idx, col, gougeCells, gougeArea: +(gougeCells * f.du * f.dv).toFixed(2) }
}
