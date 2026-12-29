/**
 * CL → 五轴 NC，并自检（读回 NC 反算 A/C，和 CL 的刀轴比）。
 * 用法: node .tmp/post5.cjs <in.cl> <out.nc>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { emit5AxisNC, parseNC, axisToAC, type ClPoint, type Machine5 } from '../src/core/post5'

const MACHINE: Machine5 = {
  axes: 'AC', aSign: 1, cSign: 1, aZero: 0, cZero: 0,
  rtcp: true, programNo: 'O0105', toolNo: 1
}
const FEED = 800
const SAFE_Z = 150

function main() {
  const [inp, outp] = process.argv.slice(2)
  const cl: ClPoint[] = []
  for (const line of readFileSync(inp, 'utf-8').split('\n').slice(1)) {
    const t = line.trim()
    if (!t) continue
    const tag = 'RFU'.includes(t[0]) ? t[0] : ''
    const body = tag ? t.slice(1) : t
    const v = body.split(/\s+/).filter(Boolean).map(Number)
    if (v.length < 6 || v.some((x) => !isFinite(x))) continue
    cl.push({ x: v[0], y: v[1], z: v[2], i: v[3], j: v[4], k: v[5], rapid: tag === 'R' || tag === 'U', unproven: tag === 'U' })
  }
  console.log(`读入 CL ${cl.length} 点`)

  const nc = emit5AxisNC(cl, MACHINE, { partName: '03640601', feed: FEED, safeZ: SAFE_Z })
  writeFileSync(outp, nc, 'utf-8')

  // 自检 1：行数对得上
  const back = parseNC(nc)
  const okCount = back.length === cl.length

  // 自检 2：读回的 A/C 和从刀轴反算的一致
  let maxA = 0, maxC = 0
  for (let i2 = 0; i2 < Math.min(back.length, cl.length); i2++) {
    const want = axisToAC(cl[i2].i, cl[i2].j, cl[i2].k, MACHINE)
    const da = Math.abs(back[i2].a - want.a)
    const dc = Math.abs(((back[i2].c - want.c + 540) % 360) - 180)
    maxA = Math.max(maxA, da); maxC = Math.max(maxC, dc)
    if (Math.abs(back[i2].x - cl[i2].x) > 1e-6 || Math.abs(back[i2].z - cl[i2].z) > 1e-6) {
      console.log(`  FAIL 点 ${i2} 坐标不一致`); process.exit(1)
    }
  }

  // 自检 3：结构 —— G43.4 有、G49 有、没把 I/J/K 和 G43.4 混用
  const hasTcp = nc.includes('G43.4')
  const hasG49 = /\nN\d+ G49/.test(nc)
  const mixed = nc.split('\n').some((l) => l.includes('G43.4') && /\b[IJK]-?\d/.test(l))
  const ends = nc.trim().endsWith('%') && nc.includes('M30')

  console.log(`\n自检：`)
  console.log(`  ${okCount ? 'PASS' : 'FAIL'}  行数 CL ${cl.length} / NC ${back.length}`)
  console.log(`  ${maxA < 0.01 ? 'PASS' : 'FAIL'}  A 反算最大偏差 ${maxA.toFixed(4)}°`)
  console.log(`  ${maxC < 0.01 ? 'PASS' : 'FAIL'}  C 反算最大偏差 ${maxC.toFixed(4)}°`)
  console.log(`  ${hasTcp ? 'PASS' : 'FAIL'}  有 G43.4 TCP`)
  console.log(`  ${hasG49 ? 'PASS' : 'FAIL'}  有 G49 取消`)
  console.log(`  ${!mixed ? 'PASS' : 'FAIL'}  G43.4 未与 I/J/K 混用`)
  console.log(`  ${ends ? 'PASS' : 'FAIL'}  M30 结尾 + % 收尾`)
  console.log(`\nNC 已写 ${outp}（${nc.split('\n').length} 行，${Buffer.byteLength(nc)} B）`)
}
main()
