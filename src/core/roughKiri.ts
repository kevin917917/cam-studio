/**
 * Kiri:Moto 清料算法（MIT, GridSpace/grid-apps）适配层。
 * 用他们的 OpArea(mode:'clear')：逐层 slice + Clipper 布尔/偏置 + 轮廓平行走刀，
 * 我们只提供每层零件截面（sliceZ）和毛坯范围，输出转成我们的 Segment[]。
 * 没走他们的 worker/widget/slicer —— 那些和他们的网格模型绑死（见 src/kiri-vendor/LICENSE）。
 */
import type { PartData, Segment, Stock } from './types'
import { sliceZ, area } from './slice'

export interface KiriOpts {
  diameter: number
  stepdown: number
  stepover: number
  allowance: number
}

export interface KiriResult {
  segments: Segment[]
  levels: number
  cutLen: number
  ms: number
}

let engineReady: Promise<any> | null = null

async function engine() {
  if (!engineReady) {
    engineReady = (async () => {
      const g = globalThis as any
      if (!g.self) g.self = g                               // clip2.js 挂 self.ClipperLib
      if (!g.THREE) g.THREE = await import('three')          // 他们的 geo 模块用全局 THREE
      await import('../kiri-vendor/src/add/array.js')        // Array.peek/clone 等扩展
      await import('../kiri-vendor/src/ext/clip2.js')        // self.ClipperLib
      const { newPolygon } = await import('../kiri-vendor/src/geo/polygon.js')
      const { OpArea } = await import('../kiri-vendor/src/kiri/mode/cam/work/op-area.js')
      return { newPolygon, OpArea }
    })()
  }
  return engineReady
}

/** Kiri 的多边形序列化：扁平 [open, x1,y1,z1, x2,y2,z2, ...] */
function toPoly(newPolygon: any, pts: number[][], z: number) {
  return newPolygon().fromArray([0, ...pts.flatMap((p) => [p[0], p[1], z])])
}

export async function roughKiri(part: PartData, stock: Stock, o: KiriOpts): Promise<KiriResult> {
  const t0 = performance.now()
  const { newPolygon, OpArea } = await engine()

  const zTop = stock.oz + stock.lenZ
  const zBot = stock.oz + Math.min(o.allowance, 0.5)
  const levels: number[] = []
  for (let z = zTop - o.stepdown; z > zBot; z -= o.stepdown) levels.push(z)
  levels.push(zBot)
  // 我们的约定：切这一层时按 z-1e-4 取截面，不然正好压在顶面上会拿到空环
  const loopsAt = new Map<number, number[][][]>()
  for (const z of levels) {
    loopsAt.set(z, sliceZ(part, z - 1e-4)
      .filter((l) => Math.abs(area(l)) > 4)
      .map((l) => l.map((p) => [+p[0].toFixed(3), +p[1].toFixed(3)])))
  }
  const near = (z: number) => {
    let best = levels[0], bd = Infinity
    for (const l of levels) { const d = Math.abs(l - z); if (d < bd) { bd = d; best = l } }
    return best
  }

  const tools = [{ id: 1001, number: 1, name: `D${o.diameter}`, type: 'flatmill',
    shaft_diam: o.diameter, shaft_len: 40, flute_diam: o.diameter, flute_len: 20, taper_tip: 0, metric: true }]
  const settings = { process: { camRoundCorners: true }, controller: { units: 'mm', devel: 0, edgeangle: 5 }, tools }
  const stockRect = [[stock.ox, stock.oy], [stock.ox + stock.lenX, stock.oy],
    [stock.ox + stock.lenX, stock.oy + stock.lenY], [stock.ox, stock.oy + stock.lenY]]

  const slices: any[] = []
  const state = {
    settings, tool: 1001,
    shadow: { base: [], holes: [] },
    workarea: { top_z: zTop, bottom_z: zBot },
    shadowAt: async (z: number) => (loopsAt.get(near(z)) ?? []).map((l) => toPoly(newPolygon, l, z)),
    setToolDiam: () => {}, tabs: [],
    widget: { id: 'w1', getGeoVertices: () => [] },
    addSlices: (s: any[]) => slices.push(...s),
    axisIndex: 0, color: null, cutTabs: false,
  }
  const op = {
    id: 'opKiri', mode: 'clear', tool: 1001,
    over: o.stepover / o.diameter, expand: 0, smooth: 0, outline: false,
    flats: levels.slice(),
    leave_xy: 0, leave_z: 0, direction: 'climb',
    areas: { w1: [[0, ...stockRect.flatMap((p) => [p[0], p[1], zTop])]] },
    surfaces: {}, shadow: false,
  }

  await new OpArea(state, op).slice(() => {})

  const segments: Segment[] = []
  let cutLen = 0
  for (const s of slices) {
    const z = s.z
    for (const l of (s.camLines || [])) {
      const pts: any[] = l.points || []
      // 抽稀：体素判定按 0.5 mm 采样，1.5 mm 一个点足够，否则 Clipper 的密点会拖慢后面所有环节
      let prev = pts[0]
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i]
        const d = Math.hypot(p.x - prev.x, p.y - prev.y)
        if (d < 1.5 && i < pts.length - 1) continue
        segments.push({ x1: prev.x, y1: prev.y, z1: z, x2: p.x, y2: p.y, z2: z, kind: 'cut' })
        cutLen += d
        prev = p
      }
    }
  }
  return { segments, levels: new Set(segments.map((s) => s.z1)).size, cutLen, ms: Math.round(performance.now() - t0) }
}
