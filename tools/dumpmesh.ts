/** 把 STEP 的三角网格导出成 bcam5 能吃的扁平 JSON：{pos:[x,y,z,...], idx:[...]} */
import { readFileSync, writeFileSync } from 'node:fs'
import { importCad } from '../src/core/importer'
;(globalThis as any).__OCCT_WASM_URL__ = 'D:/hermes-output/CAM-Studio/node_modules/occt-import-js/dist/occt-import-js.wasm'
async function main() {
  const [inp, outp] = process.argv.slice(2)
  const res = await importCad(new Uint8Array(readFileSync(inp)), inp.toLowerCase().endsWith('.stp') || inp.toLowerCase().endsWith('.step') ? 'step' : 'iges', 'p')
  const p: any = res.parts[0]
  writeFileSync(outp, JSON.stringify({ pos: p.mesh.pos, idx: p.mesh.idx }))
  console.log(`${outp}: ${p.mesh.pos.length / 3} 顶点 / ${p.mesh.idx.length / 3} 三角面`)
}
main()
