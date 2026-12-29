/** 材料库：vc / fz 反算转速进给，kc 做功率校核，vcDrill/fDrill 供钻孔攻丝 */
export interface Material {
  id: string
  name: string
  vc: number        // 铣削切削线速度 m/min
  fz: number        // 每齿进给 mm/z
  kc: number        // 单位切削力 N/mm²（功率校核用）
  vcDrill: number   // 钻孔线速度 m/min
  fDrill: number    // 钻孔每转进给 mm/rev
  note?: string
}

const KEY = 'camstudio.materials'

export const DEFAULT_MATERIALS: Material[] = [
  { id: 'al6061', name: '铝合金6061', vc: 300, fz: 0.05, kc: 700, vcDrill: 120, fDrill: 0.09, note: '通用铝件，高速轻切，注意粘刀' },
  { id: 'steel45', name: '45钢', vc: 90, fz: 0.04, kc: 2000, vcDrill: 30, fDrill: 0.07, note: '调质钢，需冷却液' },
  { id: 's304', name: '304不锈钢', vc: 60, fz: 0.03, kc: 2400, vcDrill: 20, fDrill: 0.05, note: '易加工硬化，忌空走摩擦' },
  { id: 'abs', name: 'ABS', vc: 400, fz: 0.08, kc: 100, vcDrill: 150, fDrill: 0.12, note: '塑料，注意排屑与热变形' }
]

export function loadMaterials(): Material[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const arr = JSON.parse(raw) as Material[]
      if (Array.isArray(arr) && arr.length) {
        // 老版本存的数据没有 kc/vcDrill/fDrill，按基准补齐
        return arr.map((m) => ({
          kc: 2000, vcDrill: Math.round(m.vc * 0.4), fDrill: 0.06, ...m
        }))
      }
    }
  } catch { /* 忽略损坏数据 */ }
  return DEFAULT_MATERIALS.map((m) => ({ ...m }))
}

export function saveMaterials(list: Material[]) {
  localStorage.setItem(KEY, JSON.stringify(list))
}

export function findMaterial(list: Material[], name: string): Material | undefined {
  return list.find((m) => m.name === name)
}

/** 主轴转速 n = 1000·vc / (π·D) */
export function spindleFor(m: Material, dia: number): number {
  if (dia <= 0) return 0
  return Math.round((1000 * m.vc) / (Math.PI * dia))
}

/** 进给 F = fz · 齿数 · n */
export function feedFor(m: Material, flutes: number, n: number): number {
  return Math.round(m.fz * Math.max(1, flutes) * n)
}

export interface Coolant {
  id: string
  name: string
  factor: number   // vc 系数：油冷可加快、干切要降速
  note?: string
}

export const DEFAULT_COOLANTS: Coolant[] = [
  { id: 'dry', name: '干切', factor: 0.85, note: '无冷却，降速防烧刀' },
  { id: 'flood', name: '乳化液', factor: 1.0, note: '通用，基准系数 1.0' },
  { id: 'oil', name: '切削油', factor: 1.15, note: '润滑好，可提速' },
  { id: 'air', name: '压缩空气', factor: 0.95, note: '铝件常用，吹屑为主' }
]

/** 切削几何：ap 轴向切深、ae 径向切宽（mm） */
export interface CutGeom {
  ap: number
  ae: number
}

export interface CuttingCalc {
  n: number
  f: number
  nRaw: number
  fRaw: number
  vcEff: number
  P: number          // 切削功率 kW
  Pmax: number       // 可用功率 kW（0 = 未校核）
  torque: number     // 主轴扭矩 N·m
  kc: number
  clampedN: boolean
  clampedF: boolean
  clampedP: boolean
  formula: string
}

/** 有效 vc = 材料基准 vc × 刀具系数 × 冷却液系数 */
export function effectiveVc(m: Material, toolFactor = 1, coolantFactor = 1): number {
  return +(m.vc * toolFactor * coolantFactor).toFixed(1)
}

/** 切削功率 P = ae·ap·F·kc / 6×10⁷ (kW)；扭矩 M = 9550·P/n */
export function cuttingPower(ae: number, ap: number, f: number, kc: number): number {
  if (ae <= 0 || ap <= 0 || f <= 0 || kc <= 0) return 0
  return +((ae * ap * f * kc) / 6e7).toFixed(3)
}

export function torqueOf(P: number, n: number): number {
  return n > 0 ? +((9550 * P) / n).toFixed(2) : 0
}

/**
 * 计算链条：vcEff → n（受刀具/机床上限）→ F = fz·z·n×倍率（受机床进给上限）→ 功率校核
 * 功率超限时按 P 反推进给，而不是砍转速（转速由 vc 决定，砍了线速度就废了）。
 */
export function calcCutting(
  m: Material, dia: number, flutes: number,
  maxSpindle: number, maxFeed: number,
  toolFactor = 1, coolantFactor = 1, toolMaxRpm = 0,
  geom?: CutGeom, pAvail = 0, feedScale = 100
): CuttingCalc {
  const kc = m.kc > 0 ? m.kc : 2000
  const vcEff = effectiveVc(m, toolFactor, coolantFactor)
  const nRaw = dia > 0 ? Math.round((1000 * vcEff) / (Math.PI * dia)) : 0
  let n = nRaw
  let clampedN = false
  const nLimit = Math.min(
    maxSpindle > 0 ? maxSpindle : Infinity,
    toolMaxRpm > 0 ? toolMaxRpm : Infinity
  )
  if (isFinite(nLimit) && n > nLimit) { n = nLimit; clampedN = true }
  n = Math.round(n)   // 刀具上限可能是小数，转速取整

  const scale = feedScale > 0 ? feedScale / 100 : 1
  const fRaw = Math.round(m.fz * Math.max(1, flutes) * n * scale)
  let f = fRaw
  let clampedF = false
  if (maxFeed > 0 && f > maxFeed) { f = maxFeed; clampedF = true }

  // 功率校核：超出可用功率就把进给压到刚好用满
  let P = 0
  let clampedP = false
  const ap = geom ? geom.ap : 0
  const ae = geom ? geom.ae : 0
  if (ap > 0 && ae > 0) {
    P = cuttingPower(ae, ap, f, kc)
    if (pAvail > 0 && P > pAvail) {
      const fMax = Math.floor((pAvail * 6e7) / (ae * ap * kc))
      if (fMax > 0) { f = Math.min(f, fMax); clampedP = true; P = cuttingPower(ae, ap, f, kc) }
    }
  }
  const torque = torqueOf(P, n)

  let formula =
    `vc = ${m.vc}×${toolFactor}×${coolantFactor} = ${vcEff} m/min；` +
    `n = 1000×${vcEff}/(π×${dia}) = ${nRaw} rpm；` +
    `F = ${m.fz}×${flutes}×${n}${scale !== 1 ? `×${feedScale}%` : ''} = ${fRaw} mm/min`
  if (ap > 0 && ae > 0) {
    formula += `；P = ${ae}×${ap}×${f}×${kc}/6×10⁷ = ${P} kW` +
      (pAvail > 0 ? `（可用 ${pAvail} kW${clampedP ? '，按功率反推进给' : '，余量充足'}）` : '')
  }
  return { n, f, nRaw, fRaw, vcEff, P, Pmax: pAvail, torque, kc, clampedN, clampedF, clampedP, formula }
}

export interface MatrixCell {
  n: number
  f: number
  vcEff: number
  P: number
  clamped: boolean
  clampedP: boolean
}

export interface MatrixRow {
  material: string
  cells: MatrixCell[]
}

/** 材料 × 冷却液 → 转速/进给/功率 联动表（固定当前刀具与切深） */
export function buildMatrix(
  mats: Material[], coolants: Coolant[],
  dia: number, flutes: number,
  maxSpindle: number, maxFeed: number,
  toolFactor = 1, toolMaxRpm = 0,
  geom?: CutGeom, pAvail = 0, feedScale = 100
): MatrixRow[] {
  return mats.map((m) => ({
    material: m.name,
    cells: coolants.map((c) => {
      const r = calcCutting(m, dia, flutes, maxSpindle, maxFeed, toolFactor, c.factor, toolMaxRpm, geom, pAvail, feedScale)
      return { n: r.n, f: r.f, vcEff: r.vcEff, P: r.P, clamped: r.clampedN || r.clampedF, clampedP: r.clampedP }
    })
  }))
}

// ---------------- 钻孔 / 攻丝 ----------------

export interface HoleCalc {
  n: number
  f: number
  vcEff: number
  nRaw: number
  clampedN: boolean
  formula: string
}

/** 钻孔：n = 1000·vcDrill/(π·D)，F = f_rev × n */
export function drillCalc(
  m: Material, dia: number, maxSpindle: number,
  toolFactor = 1, coolantFactor = 1, toolMaxRpm = 0
): HoleCalc {
  const vcEff = +((m.vcDrill > 0 ? m.vcDrill : m.vc * 0.4) * toolFactor * coolantFactor).toFixed(1)
  const nRaw = dia > 0 ? Math.round((1000 * vcEff) / (Math.PI * dia)) : 0
  let n = nRaw
  let clampedN = false
  const lim = Math.min(maxSpindle > 0 ? maxSpindle : Infinity, toolMaxRpm > 0 ? toolMaxRpm : Infinity)
  if (isFinite(lim) && n > lim) { n = lim; clampedN = true }
  n = Math.round(n)
  const frev = m.fDrill > 0 ? m.fDrill : 0.06
  const f = Math.round(frev * n)
  return {
    n, f, vcEff, nRaw, clampedN,
    formula: `钻孔 D${dia}：vc = ${vcEff} m/min，n = ${nRaw} rpm，f = ${frev} mm/r → F = ${f} mm/min`
  }
}

/** 攻丝：vc 取钻孔的 0.5 倍，F = n × 螺距（刚性攻丝必须一致） */
export function tapCalc(
  m: Material, dia: number, pitch: number, maxSpindle: number,
  toolFactor = 1, coolantFactor = 1, toolMaxRpm = 0
): HoleCalc & { pitch: number } {
  const vcEff = +((m.vcDrill > 0 ? m.vcDrill : m.vc * 0.4) * 0.5 * toolFactor * coolantFactor).toFixed(1)
  const nRaw = dia > 0 ? Math.round((1000 * vcEff) / (Math.PI * dia)) : 0
  let n = nRaw
  let clampedN = false
  const lim = Math.min(maxSpindle > 0 ? maxSpindle : Infinity, toolMaxRpm > 0 ? toolMaxRpm : Infinity)
  if (isFinite(lim) && n > lim) { n = lim; clampedN = true }
  n = Math.round(n)
  const f = Math.round(n * (pitch > 0 ? pitch : 1))
  return {
    n, f, vcEff, nRaw, clampedN, pitch,
    formula: `攻丝 M${dia}×${pitch}：vc = ${vcEff} m/min，n = ${nRaw} rpm，F = n×P = ${n}×${pitch} = ${f} mm/min`
  }
}
