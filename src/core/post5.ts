/**
 * 五轴后处理（FANUC TCP type 1）：把 CL 刀位（刀尖 + 单位刀轴）变成 NC。
 *
 * 规则来自 OpenMill 的 fanuc.rs（MIT/Apache-2.0）：
 *   - 连续五轴用 G43.4 H<n>（TCP type 1），编程点=刀尖，刀轴用 A/C 轴字
 *   - 不要 G43.4 配 I/J/K（那是 G43.5 / TCP type 2，很多机床没有，混用会报警）
 *   - 收尾必须 G49 取消 TCPM
 *   - 3+2 定位不需要 TCP：摆角 + G94 + 普通 G43
 *
 * 机床差异全部走配置：A 正方向、C 零点、轴构型（AC/BC）、有没有 RTCP。
 * 这些没在真机上核对过之前，程序只能空跑，不能切。
 */

export interface Machine5 {
  axes: 'AC' | 'BC'
  aSign: 1 | -1
  cSign: 1 | -1
  aZero: number      // 度
  cZero: number      // 度
  rtcp: boolean
  programNo: string
  toolNo: number
}

export interface ClPoint {
  x: number; y: number; z: number
  i: number; j: number; k: number
  rapid?: boolean      // true = 空移（段间过刀），false/省略 = 切削
  unproven?: boolean   // 空移无法证明安全（刀具几何过不去）
}

/** 单位刀轴 → 两个转角（度）。A 绕 X 轴 = 与 +Z 的夹角；C 绕 Z = 在 XY 平面的方位 */
export function axisToAC(ax: number, ay: number, az: number, m: Machine5): { a: number; c: number } {
  const len = Math.hypot(Math.hypot(ax, ay), az) || 1
  const k = Math.max(-1, Math.min(1, az / len))
  const a = m.aSign * (Math.acos(k) * 180 / Math.PI) + m.aZero
  const c = m.cSign * (Math.atan2(ay, ax) * 180 / Math.PI) + m.cZero
  return { a, c: ((c + 540) % 360) - 180 }
}

export interface NcMeta { partName: string; feed: number; safeZ: number }

export function emit5AxisNC(cl: ClPoint[], m: Machine5, meta: NcMeta): string {
  const L: string[] = []
  let n = 1
  const nl = (s: string) => L.push(`N${n++} ${s}`)
  const ax1 = m.axes === 'AC' ? 'A' : 'B'
  const ax2 = 'C'

  L.push('%')
  L.push(m.programNo)
  L.push(`(零件: ${meta.partName})`)
  L.push('(五轴: 连续 TCP type 1 — G43.4, 刀尖编程)')
  L.push(`(轴构型: ${m.axes} · A符号 ${m.aSign > 0 ? '+' : '−'} · A零点 ${m.aZero}° · C零点 ${m.cZero}°)`)
  L.push('(未在真机核对：符号/零点/RTCP 选项，空跑确认后再切)')
  nl('G17 G21 G40 G49 G80 G90')
  nl(`G43 H${m.toolNo}`)
  if (m.rtcp) nl(`G43.4 H${m.toolNo} (TCP on)`)
  nl('G94')
  nl(`G0 Z${meta.safeZ.toFixed(3)}`)

  for (const p of cl) {
    const { a, c } = axisToAC(p.i, p.j, p.k, m)
    if (p.unproven) nl('(!! 未证明过刀 — 此处刀具路径可能撞料，人工确认后删掉这行注释再跑)')
    const word = p.rapid ? 'G0' : 'G1'
    const feed = p.rapid ? '' : ` F${meta.feed}`
    nl(`${word} X${p.x.toFixed(3)} Y${p.y.toFixed(3)} Z${p.z.toFixed(3)} ${ax1}${a.toFixed(3)} ${ax2}${c.toFixed(3)}${feed}`)
  }

  nl('G49')
  nl('G0 Z' + (meta.safeZ + 50).toFixed(3))
  nl('M30')
  L.push('%')
  return L.join('\n') + '\n'
}

/** 读回 NC，把每行的 X/Y/Z/A/C 抽出来（自检用） */
export function parseNC(text: string): { x: number; y: number; z: number; a: number; c: number }[] {
  const out: { x: number; y: number; z: number; a: number; c: number }[] = []
  for (const line of text.split('\n')) {
    if (!/G[01]\s/.test(line)) continue
    const g = (w: string) => {
      const m2 = line.match(new RegExp(w + '(-?\\d+\\.?\\d*)'))
      return m2 ? parseFloat(m2[1]) : NaN
    }
    const pt = { x: g('X'), y: g('Y'), z: g('Z'), a: g('A'), c: g('C') }
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue   // 比如 "G0 Z150" 这种只有 Z 的抬刀
    out.push(pt)
  }
  return out
}
