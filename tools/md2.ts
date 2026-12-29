/**
 * 多方向分析探针：真实 STEP → 自动挑装夹方向 → 报每步剩余。
 * 用法：node .tmp/md2.cjs <零件.STEP> [cell]
 */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { importCad } from '../src/core/importer'
import { analyzeDirections } from '../src/core/multidir'
import type { OpParams, PartData, PostOptions, Tool } from '../src/core/types'

;(globalThis as any).__OCCT_WASM_URL__ = 'D:/hermes-output/CAM-Studio/node_modules/occt-import-js/dist/occt-import-js.wasm'

function meshVolume(m: { pos: number[]; idx: number[] }) {
  let v = 0
  const P = m.pos, I = m.idx
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3
    v += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6
  }
  return Math.abs(v)
}

async function main() {
  const file = process.argv[2] ?? 'C:/Users/kevin/Desktop/机加工/03640601.STEP'
  const cell = Number(process.argv[3] ?? 1.0)
  const res = await importCad(new Uint8Array(readFileSync(file)), 'step', basename(file))
  const part = res.parts[0] as PartData
  part.volume = meshVolume(part.mesh)
  console.log(`${basename(file)}  体积 ${part.volume.toFixed(0)} mm³  体素 ${cell} mm\n`)

  const params: OpParams = { faceZ: 0, stepdown: 2, stepover: 2, finishing: 0.3, angle: 0, safeZ: 40, feed: 1200, plunge: 200, spindle: 6000, comp: 'offset' }
  const post: PostOptions = { origin: 'corner-top', toolComp: true, coolant: false, ramp: false, rapidRate: 15000, toolChangeSec: 15, clampSec: 3 }
  const tool = { id: 'T1', name: 'D6', type: 'flat', diameter: 6, flutes: 3, length: 20, holderD: 12 } as unknown as Tool
  const machine = { control: 'FANUC', config: '3轴', wcs: 'G54', travelX: 600, travelY: 500, travelZ: 400, maxSpindle: 10000, maxFeed: 8000, power: 7.5 }

  const t0 = Date.now()
  const plan = await analyzeDirections(part, tool, params, post, machine, { cell, onLog: (s) => console.log(s) })
  console.log(`\n装夹方案（${plan.length} 个方向，${Date.now() - t0} ms）：`)
  for (const d of plan) {
    console.log(`  ${d.pose.label.padEnd(12)} 切削 ${d.cutLength.toFixed(0).padStart(7)} mm · 闸门挡 ${String(d.dropped).padStart(6)} 段 · 过切 ${String(d.gouge).padStart(6)} · 真残料 ${String(d.cumulative).padStart(8)} mm³`)
  }
  const last = plan[plan.length - 1]
  console.log(`\n最终真残料 ${last.cumulative} mm³（零件 ${part.volume.toFixed(0)} mm³）`)
}
main().catch((e) => { console.error(e); process.exit(1) })
