/**
 * OCL（WASM，与打包进 exe 的同一份 browser.js）精度验收
 * 基准 = 解析解，不是"另一个实现"，避免自我循环验证。
 *
 * 约定：OCL 返回的是刀尖（tip）高度。
 *   平底刀 R 贴斜面 α：刀底平面必须让开上坡侧 → 抬升 R·tanα
 *   球刀 R 贴斜面 α：球心在法向 R 处 → 抬升 R·(1/cosα − 1)
 *   球刀贴平面：0；球刀贴球面 Rs：7·(z_s/Rs) − R，其中 7 = Rs + R
 */
const path = require('path')
const OCL = path.join('D:/hermes-output/CAM-Studio/node_modules/@opencamlib/opencamlib/browser.js')

global.window = global
global.self = global
const ocl = require(OCL)

const P = (x, y, z) => new ocl.Point(x, y, z)
const surfOf = (tris) => {
  const s = new ocl.STLSurf()
  s.triangles = []                                  // 包未初始化该字段，必须自己给
  for (const t of tris) s.triangles.push([t[0], t[1], t[2]])   // 数值三元组，不能用 addTriangle
  return s
}

async function drop(surf, cutter, p1, p2, sampling = 0.25) {
  const pdc = new ocl.PathDropCutter()
  pdc.setSTL(surf)
  pdc.setCutter(cutter)
  const p = new ocl.Path()
  p.append(new ocl.Line(P(p1[0], p1[1], 200), P(p2[0], p2[1], 200)))
  pdc.setPath(p)
  pdc.setSampling(sampling)
  pdc.run()
  return await pdc.getPoints()          // 异步：返回 Promise<[[x,y,z],...]>
}

let fail = 0
function check(name, pts, expectFn, tol = 0.01) {
  let maxErr = 0
  let worst = null
  for (const [x, y, z] of pts) {
    const e = Math.abs(z - expectFn(x, y))
    if (e > maxErr) { maxErr = e; worst = [x, y, z] }
  }
  const ok = pts.length > 0 && maxErr <= tol
  if (!ok) fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${pts.length} 点  最大偏差 ${maxErr.toFixed(4)} mm${ok ? '' : ' 最差 ' + JSON.stringify(worst)}`)
}

const R = 2
const planeZ = (deg) => { const k = Math.tan(deg * Math.PI / 180); return (x) => k * x }
const incline = (deg) => {
  const k = Math.tan(deg * Math.PI / 180)
  return surfOf([
    [[-100, -100, -100 * k], [100, -100, 100 * k], [100, 100, 100 * k]],
    [[-100, -100, -100 * k], [100, 100, 100 * k], [-100, 100, -100 * k]]
  ])
}
const flat = () => surfOf([
  [[-100, -100, 0], [100, -100, 0], [100, 100, 0]],
  [[-100, -100, 0], [100, 100, 0], [-100, 100, 0]]
])

;(async () => {
  check('平面 z=0 / 平底刀 D4', await drop(flat(), new ocl.CylCutter(4, 20), [-8, 0], [8, 0]), () => 0)
  check('平面 z=0 / 球刀 D4', await drop(flat(), new ocl.BallCutter(4, 20), [-8, 0], [8, 0]), () => 0)
  check('45° 斜面 / 平底刀 D4', await drop(incline(45), new ocl.CylCutter(4, 20), [2, 0], [8, 0]), (x) => planeZ(45)(x) + R * Math.tan(Math.PI / 4))
  check('45° 斜面 / 球刀 D4', await drop(incline(45), new ocl.BallCutter(4, 20), [2, 0], [8, 0]), (x) => planeZ(45)(x) + R * (1 / Math.cos(Math.PI / 4) - 1))
  check('30° 斜面 / 球刀 D4', await drop(incline(30), new ocl.BallCutter(4, 20), [2, 0], [8, 0]), (x) => planeZ(30)(x) + R * (1 / Math.cos(Math.PI / 6) - 1))
  check('15° 斜面 / 球刀 D4', await drop(incline(15), new ocl.BallCutter(4, 20), [2, 0], [8, 0]), (x) => planeZ(15)(x) + R * (1 / Math.cos(15 * Math.PI / 180) - 1))

  // 球面 R5 / 球刀 R2：刀尖 = (Rs+R)·(z_s/Rs) − R
  const tris = []
  const N = 48, Rs = 5
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const t1 = i / N * Math.PI, t2 = (i + 1) / N * Math.PI
    const p1 = j / N * 2 * Math.PI, p2 = (j + 1) / N * 2 * Math.PI
    const v = (t, p) => [Rs * Math.sin(t) * Math.cos(p), Rs * Math.sin(t) * Math.sin(p), Rs * Math.cos(t)]
    tris.push([v(t1, p1), v(t2, p1), v(t2, p2)])
    tris.push([v(t1, p1), v(t2, p2), v(t1, p2)])
  }
  // 球面接触点不在刀轴正下方：contact_x = x·Rs/(Rs+R)
  check('球面 R5 / 球刀 D4', await drop(surfOf(tris), new ocl.BallCutter(4, 20), [-3, 0], [3, 0], 0.2),
    (x) => {
      const cx = x * Rs / (Rs + R)
      return (Rs + R) * Math.sqrt(Math.max(0, Rs * Rs - cx * cx)) / Rs - R
    }, 0.01)

  // 等高：闭合楔形体上，球刀刀尖 z=5 的等高线必须经过 x = 5 − R(1/cos45° − 1)
  const k45 = Math.tan(Math.PI / 4)
  const prism = surfOf([
    // 顶面 z=x
    [[-10, -10, -10], [10, -10, 10], [10, 10, 10]], [[-10, -10, -10], [10, 10, 10], [-10, 10, -10]],
    // 底面
    [[-10, -10, -10], [-10, 10, -10], [10, 10, -10]], [[-10, -10, -10], [10, 10, -10], [10, -10, -10]],
    // 侧壁
    [[-10, -10, -10], [10, -10, 10], [10, -10, -10]], [[-10, 10, -10], [10, 10, -10], [10, 10, 10]],
    [[-10, -10, -10], [-10, -10, -10], [-10, 10, -10]], [[-10, -10, -10], [-10, 10, -10], [-10, 10, -10]]
  ])
  const wl = new ocl.Waterline()
  wl.setSTL(prism)
  wl.setCutter(new ocl.BallCutter(4, 20))
  wl.setSampling(0.2)
  wl.setZ(5)
  wl.run()
  const loops = await wl.getLoops()
  const expectX = 5 - R * (1 / Math.cos(Math.PI / 4) - 1)
  let best = 1e9
  let cnt = 0
  for (const loop of loops) for (const [x, y, z] of loop) { if (Math.abs(y) < 8) { best = Math.min(best, Math.abs(x - expectX)); cnt++ } }
  const wlOk = loops.length >= 1 && best <= 0.01
  if (!wlOk) fail++
  console.log(`${wlOk ? 'PASS' : 'FAIL'}  等高 z=5 / 球刀 D4  ${loops.length} 环，|y|<8 内 ${cnt} 点；等高线须过 x=${expectX.toFixed(3)}，实测最近 ${best.toFixed(4)} mm`)

  console.log(fail ? `\n${fail} 项失败` : '\n全部解析解验收通过')
})()
