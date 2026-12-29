/** 授权状态：宿主（exe 壳）优先，浏览器环境退回 localStorage，仅用于开发调试 */
export interface LicState {
  state: 'TRIAL' | 'EXPIRED' | 'ACTIVATED'
  daysLeft: number
  machine: string
  activated: boolean
  expired: boolean
  trialDays: number
  price: string
  inShell: boolean
}

const TRIAL_DAYS = 400
const KEY = 'camstudio.lic'

function hostObjs(): any {
  const w = window as any
  return w.chrome && w.chrome.webview && w.chrome.webview.hostObjects ? w.chrome.webview.hostObjects : null
}

function parse(s: string): Record<string, string> {
  const o: Record<string, string> = {}
  s.split(';').forEach((kv) => {
    const i = kv.indexOf('=')
    if (i > 0) o[kv.slice(0, i)] = kv.slice(i + 1)
  })
  return o
}

/** 浏览器兜底：同一套 400 天语义，方便 npm run dev 调试 */
function localRaw(): string | null {
  try {
    const s = localStorage.getItem(KEY)
    if (!s) return null
    const o = JSON.parse(s)
    return `v1;${o.first};${o.activated ? 1 : 0};${o.activatedAt || 0};${o.code || ''}`
  } catch {
    return null
  }
}
function localWrite(activated: boolean, code = '') {
  let first = Date.now()
  try {
    const s = localStorage.getItem(KEY)
    if (s) first = JSON.parse(s).first ?? first
  } catch {}
  localStorage.setItem(KEY, JSON.stringify({ first, activated, activatedAt: activated ? Date.now() : 0, code }))
}

function localMachine(): string {
  let m = localStorage.getItem('camstudio.machine')
  if (!m) {
    m = 'DEV0-' + Math.abs(hash(navigator.userAgent)).toString(16).toUpperCase().slice(0, 4)
    localStorage.setItem('camstudio.machine', m)
  }
  return m
}
function hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return h
}
/** 浏览器兜底的密码（与壳内算法无关，仅调试用） */
function localCode(machine: string): string {
  const h = Math.abs(hash('ZIYUAN|' + machine)).toString(16).toUpperCase().padStart(16, '0').slice(0, 16)
  return `${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}`
}

export async function getState(): Promise<LicState> {
  const h = hostObjs()
  if (h && h.license) {
    const o = parse(await h.license.GetState())
    return {
      state: (o.state as any) || 'TRIAL',
      daysLeft: +(o.daysLeft ?? 0),
      machine: o.machine || '',
      activated: o.activated === '1',
      expired: o.expired === '1',
      trialDays: +(o.trialDays ?? TRIAL_DAYS),
      price: o.price || '9.90',
      inShell: true
    }
  }
  const raw = localRaw()
  if (!raw) localWrite(false)
  const p = (localRaw() || '').split(';')
  const first = +p[1]
  const activated = p[2] === '1'
  const days = (Date.now() - first) / 86400000
  const left = Math.max(0, Math.ceil(TRIAL_DAYS - days))
  const expired = !activated && days >= TRIAL_DAYS
  return {
    state: activated ? 'ACTIVATED' : expired ? 'EXPIRED' : 'TRIAL',
    daysLeft: left,
    machine: localMachine(),
    activated,
    expired,
    trialDays: TRIAL_DAYS,
    price: '9.90',
    inShell: false
  }
}

export async function signPayment(machine: string): Promise<string> {
  const h = hostObjs()
  if (h && h.license) return await h.license.SignPayment()
  return localCode(machine)
}

export async function activate(code: string, machine: string): Promise<{ ok: boolean; msg: string }> {
  const h = hostObjs()
  if (h && h.license) {
    const r: string = await h.license.Activate(code)
    return { ok: r.startsWith('OK'), msg: r.split('|')[1] || '' }
  }
  const norm = code.replace(/[-\s]/g, '').toUpperCase()
  if (norm === localCode(machine).replace(/-/g, '')) {
    localWrite(true, code)
    return { ok: true, msg: '已永久激活（调试模式）' }
  }
  return { ok: false, msg: '密码不正确' }
}
