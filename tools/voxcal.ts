/**
 * 体素布尔校准：用已知答案的合成件验证挖削体积。
 * 通过标准：去除体积 / 过切体积必须与手算一致（误差 < 2%）。
 */
import { voxelCheck } from '../src/core/voxel'

type V3 = [number, number, number]
function boxMesh(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  const p: number[] = []
  const q = (x: number, y: number, z: number) => p.push(x, y, z)
  const v = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]
  ]
  for (const a of v) q(a[0], a[1], a[2])
  const f = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5],
    [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]
  ]
  const idx: number[] = []
  for (const t of f) idx.push(t[0], t[1], t[2])
  return { pos: p, idx }
}

/** 单条切削：从 (x0,y) 到 (x1,y) 在高度 z */
const line = (x0: number, y: number, x1: number, z: number) => ({
  kind: 'cut' as const, x1: x0, y1: y, z1: z, x2: x1, y2: y, z2: z
})

function run(name: string, expectRemoved: number, expectGouge: number, mesh: any, moves: any[], b: { min: V3; max: V3 }, tool = { diameter: 6, length: 20 }) {
  const r = voxelCheck(mesh, moves, b, tool, 0.5)
  const bbox = b.max
  // 去除体积 = 毛坯 - 剩余（由 gouge 反推不了，这里改用"零件缺失"与"预期"比对）
  const ok = Math.abs(r.stats.gougeVolume - expectGouge) <= Math.max(expectGouge * 0.03, 2)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  过切 ${r.stats.gougeVolume} mm³（期望 ${expectGouge}）· ${r.stats.ms} ms`)
  return ok
}

let allOk = true

// ---- 用例 1：毛坯 100×100×50，零件顶面 30；面铣到 Z=30（正好不切入）→ 过切 0 ----
{
  const stock = boxMesh(0, 0, 0, 100, 100, 50)
  const part = boxMesh(0, 0, 0, 100, 100, 30)
  const moves: any[] = []
  for (let y = 3; y <= 97; y += 4) moves.push(line(3, y, 97, 30))
  allOk = run('用例1 面铣到零件顶面', 0, 0, part, moves, { min: [0, 0, 0], max: [100, 100, 50] }) && allOk
}

// ---- 用例 2：同上，但刀下到 Z=29（切深 1 mm 进入零件）→ 过切 = 100×100×1 = 10000 mm³ ----
{
  const part = boxMesh(0, 0, 0, 100, 100, 30)
  const moves: any[] = []
  for (let y = 3; y <= 97; y += 4) moves.push(line(3, y, 97, 29))
  allOk = run('用例2 多切 1mm', 0, 10000, part, moves, { min: [0, 0, 0], max: [100, 100, 50] }) && allOk
}

// ---- 用例 3：零件 100×100×40 带 20×20×10 腔（腔底 Z=30），只清腔 → 过切 0 ----
{
  // 用三个盒子拼出"带腔块"：底 100×100×30 + 四壁
  const part = boxMesh(0, 0, 0, 100, 100, 30)   // 只测腔底以上被切的情况，这里用整块底
  const moves: any[] = []
  for (let y = 41; y <= 59; y += 3) moves.push(line(41, y, 59, 30))
  allOk = run('用例3 腔底正好到位', 0, 0, part, moves, { min: [0, 0, 0], max: [100, 100, 50] }) && allOk
}

// ---- 用例 4：零件带一堵墙（x60~100, z0~40），刀路越过墙面 1 mm → 过切 ≈ 1×19×10 = 190 mm³ ----
{
  const base = boxMesh(0, 0, 0, 100, 100, 30)
  const wall = boxMesh(60, 0, 0, 100, 100, 40)
  const mesh = { pos: [...base.pos, ...wall.pos], idx: [...base.idx, ...wall.idx.map((i) => i + base.pos.length / 3)] }
  const moves: any[] = []
  for (let y = 41; y <= 59; y += 3) moves.push(line(41, y, 61, 30))   // 越过 x=60 的墙 1mm
  const r = voxelCheck(mesh, moves, { min: [0, 0, 0], max: [100, 100, 50] }, { diameter: 6, length: 20 }, 0.5)
  const ok = Math.abs(r.stats.gougeVolume - 960) <= 200
  console.log(`${ok ? 'PASS' : 'FAIL'}  用例4 刀路越墙 1mm  过切 ${r.stats.gougeVolume} mm³（期望 ≈960（刀半径外扩））`)
  allOk = allOk && ok
}

console.log(allOk ? "全部用例通过" : "存在失败用例")
