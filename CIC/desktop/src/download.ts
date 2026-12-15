import { fileName } from './http'

/**
 * Every file the app saves goes through {@link saveDownload}: a pop-up (`ui/DownloadProgress`) shows it being prepared by the server, received (with a
 * bar when the size is known) and saved. In the desktop app the file goes to Desktop\CIC_System (a folder per kind, never overwriting) and the pop-up
 * can open it or show it in Explorer; in a browser it is an ordinary download.
 */

export const FOLDER = 'CIC_System'

export type DownloadPhase = 'preparing' | 'receiving' | 'saving' | 'done'

export interface DownloadItem {
  id: number
  name: string
  phase: DownloadPhase
  loaded: number
  total: number | null
  /** where it was saved (desktop app); null in a browser */
  path: string | null
}

const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

let items: DownloadItem[] = []
const listeners = new Set<() => void>()
let nextId = 1

function emit() { for (const l of listeners) l() }
function update(id: number, patch: Partial<DownloadItem>) {
  items = items.map((i) => (i.id === id ? { ...i, ...patch } : i))
  emit()
}

export function subscribeDownloads(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } }
export const downloadsNow = () => items
export function dismissDownload(id: number) { items = items.filter((i) => i.id !== id); emit() }

/** 1.2 MB, 640 KB: the size people read. */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

async function readAll(res: Response, onChunk: (loaded: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  if (!res.body) return new Uint8Array(await res.arrayBuffer())
  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    loaded += value.length
    onChunk(loaded)
  }
  const out = new Uint8Array(loaded)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** Opens a saved file with its usual program, or shows it in Explorer (desktop app only). */
export async function openSaved(path: string, reveal: boolean): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('open_saved_file', { path, reveal })
}

/** Saves a file from the server with the progress pop-up. Resolves to where it went (the full path in the desktop app, the name in a browser). */
export async function saveDownload(fetcher: () => Promise<Response>, fallback: string): Promise<string> {
  const id = nextId++
  items = [...items, { id, name: fallback, phase: 'preparing', loaded: 0, total: null, path: null }]
  emit()
  try {
    const res = await fetcher()
    const name = fileName(res, fallback)
    const len = Number(res.headers.get('Content-Length'))
    update(id, { name, phase: 'receiving', total: Number.isFinite(len) && len > 0 ? len : null })
    const bytes = await readAll(res, (loaded) => update(id, { loaded }))
    update(id, { phase: 'saving', loaded: bytes.length, total: bytes.length })
    let path: string | null = null
    if (inTauri()) {
      const { invoke } = await import('@tauri-apps/api/core')
      path = await invoke<string>('save_to_cic_folder', bytes, { headers: { 'x-file-name': encodeURIComponent(name) } })
    } else {
      const url = URL.createObjectURL(new Blob([bytes]))
      const a = document.createElement('a')
      a.href = url
      a.download = name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    }
    update(id, { phase: 'done', path, name: path ? path.split(/[\\/]/).pop() ?? name : name })
    return path ?? name
  } catch (e) {
    // the caller shows the refusal; the pop-up steps aside
    dismissDownload(id)
    throw e instanceof Error ? e : new Error(String(e))
  }
}
