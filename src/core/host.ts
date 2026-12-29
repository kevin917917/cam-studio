/** 宿主（exe 壳）文件对话框桥；浏览器环境退回 <input type=file> 与 Blob 下载 */
export type PickResult =
  | { kind: 'cad'; ext: string; name: string; bytes: Uint8Array }
  | { kind: 'json'; name: string; text: string }
  | { kind: 'cancel' }
  | { kind: 'error'; msg: string }

function appHost(): any {
  const w = window as any
  return w.chrome && w.chrome.webview && w.chrome.webview.hostObjects ? w.chrome.webview.hostObjects.app : null
}

export function inShell(): boolean {
  return !!appHost()
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export async function pickPart(): Promise<PickResult> {
  const h = appHost()
  if (h) {
    const r: string = await h.PickModelFile()
    if (r === 'CANCEL') return { kind: 'cancel' }
    if (r.startsWith('ERR|')) return { kind: 'error', msg: r.slice(4) }
    if (r.startsWith('OK|')) {
      const [ext, name, b64] = r.slice(3).split('|')
      const bytes = b64ToBytes(b64)
      if (ext === 'json') {
        return { kind: 'json', name, text: new TextDecoder('utf-8').decode(bytes) }
      }
      return { kind: 'cad', ext, name, bytes }
    }
    return { kind: 'cancel' }
  }
  return await new Promise<PickResult>((res) => {
    const inp = document.createElement('input')
    inp.type = 'file'
    inp.accept = '.step,.stp,.igs,.iges,.json'
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]
      if (!f) return res({ kind: 'cancel' })
      const ext = (f.name.split('.').pop() || '').toLowerCase()
      const buf = new Uint8Array(await f.arrayBuffer())
      if (ext === 'json') return res({ kind: 'json', name: f.name, text: new TextDecoder('utf-8').decode(buf) })
      res({ kind: 'cad', ext, name: f.name, bytes: buf })
    }
    inp.click()
  })
}

export async function saveText(defaultName: string, content: string): Promise<string | null> {
  const h = appHost()
  if (h) {
    const r: string = await h.SaveText(defaultName, content)
    if (r.startsWith('OK|')) return r.slice(3)
    return null
  }
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = defaultName
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
  return defaultName
}
