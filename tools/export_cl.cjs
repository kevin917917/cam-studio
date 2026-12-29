global.window = global; global.self = global
const ocl = require('D:/hermes-output/CAM-Studio/node_modules/@opencamlib/opencamlib/browser.js')
const fs = require('fs')
const d = JSON.parse(fs.readFileSync('public/data/xr_box.json', 'utf-8'))
const s = new ocl.STLSurf(); s.triangles = []
const { pos, idx } = d.mesh
for (let t = 0; t < idx.length; t += 3) {
  const g = (i) => [pos[idx[t+i]*3], pos[idx[t+i]*3+1], pos[idx[t+i]*3+2]]
  s.triangles.push([g(0), g(1), g(2)])
}
;(async () => {
  const out = []
  // 等高：三层
  for (const z of [5, 20.5, 38]) {
    const wl = new ocl.Waterline(); wl.setSTL(s); wl.setCutter(new ocl.BallCutter(6, 20)); wl.setSampling(0.5); wl.setZ(z); wl.run()
    const loops = await wl.getLoops()
    for (const l of loops) for (const p of l) out.push({ kind: 'waterline', z, p })
  }
  // 平行精加工：行距 8 抽样（只为验证点，不为出程序）
  for (let y = -33; y <= 33; y += 8) {
    const pdc = new ocl.PathDropCutter()
    pdc.setSTL(s); pdc.setCutter(new ocl.BallCutter(6, 20))
    const path = new ocl.Path(); path.append(new ocl.Line(new ocl.Point(-63, y, 60), new ocl.Point(63, y, 60)))
    pdc.setPath(path); pdc.setSampling(2.0); pdc.run()
    for (const p of await pdc.getPoints()) out.push({ kind: 'parallel', z: null, p })
  }
  fs.writeFileSync('.tmp/clpoints.json', JSON.stringify(out))
  console.log('导出点', out.length, '（等高', out.filter(o=>o.kind==='waterline').length, '/ 平行', out.filter(o=>o.kind==='parallel').length, '）')
})()
