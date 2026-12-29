import type { PartData } from './types'

/** STEP / IGES 直接解析（occt-import-js = OpenCASCADE 的 WASM 构建，LGPL-2.1） */
let occtPromise: Promise<any> | null = null

async function getOcct() {
  if (!occtPromise) {
    occtPromise = (async () => {
      const mod = await import('occt-import-js')
      const factory: any = (mod as any).default || mod
      const locate = (globalThis as any).__OCCT_WASM_URL__ || '/occt/occt-import-js.wasm'
      return await factory({ locateFile: () => locate })
    })()
  }
  return occtPromise
}

export interface SolidInfo {
  name: string
  triangles: number
}

export interface ImportResult {
  /** 全部实体（装配体时 >1），parts[0] 是体积最大的那个 */
  parts: PartData[]
  solids: SolidInfo[]
  /** 被选中的下标 */
  index: number
  ms: number
  warnings: string[]
}

interface RawMesh {
  name?: string
  attributes: { position: { array: ArrayLike<number> } }
  index?: { array: ArrayLike<number> }
  brep_faces?: { first: number; last: number }[]
}

/** 把一个 occt 网格转成 PartData：焊接顶点 + 由 brep_faces 还原平面清单 */
function buildPart(raw: RawMesh, fallbackName: string): PartData {
  const p = Array.from(raw.attributes.position.array) as number[]
  const srcIdx = raw.index ? Array.from(raw.index.array) : []
  const vmap = new Map<string, number>()
  const pos: number[] = []
  const idx: number[] = []
  const remap = new Array<number>(p.length / 3)

  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let v = 0; v < p.length / 3; v++) {
    const x = Math.round(p[v * 3] * 1000) / 1000
    const y = Math.round(p[v * 3 + 1] * 1000) / 1000
    const z = Math.round(p[v * 3 + 2] * 1000) / 1000
    const k = x + '_' + y + '_' + z
    let id = vmap.get(k)
    if (id === undefined) {
      id = pos.length / 3
      vmap.set(k, id)
      pos.push(x, y, z)
      if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x
      if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y
      if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z
    }
    remap[v] = id
  }

  const triCount = srcIdx.length ? srcIdx.length / 3 : p.length / 9
  const tri = (t: number) =>
    srcIdx.length
      ? [remap[srcIdx[t * 3]], remap[srcIdx[t * 3 + 1]], remap[srcIdx[t * 3 + 2]]]
      : [remap[t * 3], remap[t * 3 + 1], remap[t * 3 + 2]]

  for (let t = 0; t < triCount; t++) {
    const [a, b, c] = tri(t)
    if (a === b || b === c || a === c) continue
    idx.push(a, b, c)
  }

  // ---- 由 brep_faces 还原每个 B-rep 面的法向与面积 ----
  const planesTop: { area: number; n: number[]; z: number }[] = []
  let planeCount = 0
  let curved = 0
  const faces = raw.brep_faces || []
  for (const f of faces) {
    let area = 0
    let nx = 0, ny = 0, nz = 0
    let zs = 0
    let ok = true
    let firstN: number[] | null = null
    for (let t = f.first; t <= f.last; t++) {
      const [a, b, c] = tri(t)
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2]
      const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2]
      const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2]
      const ux = bx - ax, uy = by - ay, uz = bz - az
      const vx = cx - ax, vy = cy - ay, vz = cz - az
      const crx = uy * vz - uz * vy, cry = uz * vx - ux * vz, crz = ux * vy - uy * vx
      const len = Math.hypot(crx, cry, crz)
      if (len < 1e-9) continue
      area += len / 2
      const un = [crx / len, cry / len, crz / len]
      if (!firstN) firstN = un
      else if (Math.abs(un[0] * firstN[0] + un[1] * firstN[1] + un[2] * firstN[2]) < 0.9995) ok = false
      nx += un[0]; ny += un[1]; nz += un[2]
      zs += (az + bz + cz) / 3
    }
    if (area <= 0) continue
    const nl = Math.hypot(nx, ny, nz) || 1
    const n = [nx / nl, ny / nl, nz / nl]
    if (ok) {
      planeCount++
      if (Math.abs(n[2]) > 0.9) planesTop.push({ area: +area.toFixed(2), n: n.map((v) => +v.toFixed(4)), z: +(zs / (f.last - f.first + 1)).toFixed(3) })
    } else curved++
  }
  planesTop.sort((a, b) => b.area - a.area)

  return {
    name: raw.name || fallbackName,
    aabb: { min: min.map((v) => +v.toFixed(3)), max: max.map((v) => +v.toFixed(3)) },
    volume: 0,
    stats: {
      // 面类型只用 brep_faces 归组（occt 给的原始分组，和 FreeCAD 对得上）；
      // 曾经用三角面拟合圆锥/球，判不准，删了。
      faces: faces.length || (curved + planeCount),
      planes: planeCount,
      cylinders: curved,
      triangles: idx.length / 3
    },
    mesh: { pos, idx },
    planesTop: planesTop.slice(0, 12),
    cylRadii: []
  }
}

/** 走装配树的节点名；没有树就退回网格自带名字 */
function walkTree(root: any, out: { meshIndex: number; name: string }[]) {
  if (!root) return
  const own: number[] = root.meshes || []
  for (const mi of own) out.push({ meshIndex: mi, name: root.name || '' })
  for (const c of root.children || []) walkTree(c, out)
}

export async function importCad(bytes: Uint8Array, ext: string, name: string): Promise<ImportResult> {
  const t0 = performance.now()
  const occt = await getOcct()
  const e = ext.toLowerCase()
  const res = e === 'igs' || e === 'iges'
    ? occt.ReadIgesFile(bytes, null)
    : occt.ReadStepFile(bytes, null)
  if (!res || !res.success || !res.meshes || !res.meshes.length) {
    throw new Error('OpenCASCADE 无法解析该文件（可能是加密或损坏的格式）')
  }

  // 装配体：树上有几个节点就有几个实体；单实体文件只有一个
  const named: { meshIndex: number; name: string }[] = []
  walkTree(res.root, named)
  const parts: PartData[] = []
  const solids: SolidInfo[] = []
  const seen = new Set<number>()
  for (let i = 0; i < res.meshes.length; i++) {
    const raw = res.meshes[i] as RawMesh
    const nm = (named.find((x) => x.meshIndex === i) || {}).name || raw.name || `${name}#${i + 1}`
    const part = buildPart(raw, name)
    part.name = nm || part.name
    parts.push(part)
    solids.push({ name: part.name, triangles: part.stats.triangles })
    seen.add(i)
  }

  // 默认选体积（包围盒体积）最大的实体
  const boxVol = (p: PartData) =>
    (p.aabb.max[0] - p.aabb.min[0]) * (p.aabb.max[1] - p.aabb.min[1]) * (p.aabb.max[2] - p.aabb.min[2])
  let index = 0
  parts.forEach((p, i) => { if (boxVol(p) > boxVol(parts[index])) index = i })

  return { parts, solids, index, ms: Math.round(performance.now() - t0), warnings: res.warnings || [] }
}

/**
 * 兜底：没有 B-rep 平面清单时（如只有网格），用截面面积突变推腔底。
 */
export function detectFloorFromMesh(part: PartData, materialArea: (z: number) => number): number {
  const top = part.aabb.max[2], bot = part.aabb.min[2]
  const h = top - bot
  if (h <= 0.01) return bot
  let bestPrev = materialArea(top - h * 0.02)
  let bestZ = bot
  for (let i = 2; i <= 40; i++) {
    const z = top - (h * i) / 41
    const a = materialArea(z)
    if (a > bestPrev * 1.6 && a > 10) { bestZ = z; break }
    if (a > bestPrev) bestPrev = a
  }
  return +bestZ.toFixed(2)
}
