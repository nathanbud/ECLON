import { errorFrom } from '../api/http'

/**
 * Every file the app saves (reports, worksheets, templates, Excel and CSV) goes through {@link saveDownload}: a pop-up (`DownloadProgress`) shows it
 * being prepared by the server, received (with a bar when the size is known) and saved. In the desktop app the file is written to the Coop_System folder
 * on the Desktop, made when first needed, and the pop-up can open it or show it in Explorer; in a browser it goes to the browser's downloads.
 */

export const FOLDER = 'Coop_System'

export type DownloadPhase = 'preparing' | 'receiving' | 'saving' | 'done'

export interface DownloadItem {
  id: number
  name: string
  phase: DownloadPhase
  /** bytes received so far, and the size when the server said it */
  loaded: number
  total: number | null
  /** where it was saved (desktop app); null in a browser */
  path: string | null
}

export interface SavedFile { name: string; path: string | null }

type Source = Response | Blob | Uint8Array | string
type Bytes = Uint8Array<ArrayBuffer>

const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

// ---- the list the pop-up shows ------------------------------------------------------------------------------------------------------------------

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

// ---- helpers ------------------------------------------------------------------------------------------------------------------------------------

/** The file name a server response gives in its Content-Disposition, if any. */
export function nameFromResponse(res: Response): string | null {
  const h = res.headers.get('Content-Disposition') ?? ''
  const star = /filename\*=UTF-8''([^;]+)/i.exec(h)?.[1]
  if (star) { try { return decodeURIComponent(star) } catch { /* fall through */ } }
  return /filename="?([^";]+)"?/i.exec(h)?.[1] ?? null
}

/** 1.2 MB, 640 KB: the size people read. */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** A response's body read chunk by chunk, telling how far it is. */
async function readAll(res: Response, onChunk: (loaded: number) => void): Promise<Bytes> {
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

async function bytesOf(src: Blob | Uint8Array | string): Promise<Bytes> {
  if (typeof src === 'string') return new TextEncoder().encode(src)
  if (src instanceof Uint8Array) return new Uint8Array(src)
  return new Uint8Array(await src.arrayBuffer())
}

/** Writes the file: to Desktop\Coop_System in the desktop app (returns the path), to the browser's downloads elsewhere (returns null). */
async function write(name: string, data: Bytes, type: string): Promise<string | null> {
  if (inTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<string>('save_to_coop_folder', data, { headers: { 'x-file-name': encodeURIComponent(name) } })
  }
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return null
}

/** Opens a saved file with its usual program, or shows it in Explorer (desktop app only). */
export async function openSaved(path: string, reveal: boolean): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('open_saved_file', { path, reveal })
}

export const savesToFolder = inTauri

// ---- the one way to save a file -----------------------------------------------------------------------------------------------------------------

/**
 * Saves a file with the progress pop-up. {@code source} is the file (text, bytes or a Blob) or a server response, or a function that fetches one, so the
 * pop-up shows from the moment the server starts preparing it. A response that is not OK is refused with the server's words, and the pop-up closes.
 * With {@code serverName}, the name the server gives (Content-Disposition) wins over {@code name}. Resolves to the name and where it was saved.
 */
export async function saveDownload(name: string, source: Source | (() => Promise<Source>), opts: { type?: string; serverName?: boolean } = {}): Promise<SavedFile> {
  const id = nextId++
  items = [...items, { id, name, phase: 'preparing', loaded: 0, total: null, path: null }]
  emit()
  try {
    const src = typeof source === 'function' ? await source() : source
    let data: Bytes
    let type = opts.type ?? 'application/octet-stream'
    let finalName = name
    if (src instanceof Response) {
      if (!src.ok) throw new Error(await errorFrom(src))
      if (opts.serverName) finalName = nameFromResponse(src) ?? name
      type = src.headers.get('Content-Type') ?? type
      const len = Number(src.headers.get('Content-Length'))
      update(id, { name: finalName, phase: 'receiving', total: Number.isFinite(len) && len > 0 ? len : null })
      data = await readAll(src, (loaded) => update(id, { loaded }))
    } else {
      data = await bytesOf(src)
    }
    update(id, { phase: 'saving', loaded: data.length, total: data.length })
    const path = await write(finalName, data, type)
    update(id, { phase: 'done', path, name: path ? path.split(/[\\/]/).pop() ?? finalName : finalName })
    return { name: finalName, path }
  } catch (e) {
    // the caller shows the refusal (notifyError); the pop-up steps aside
    dismissDownload(id)
    throw e instanceof Error ? e : new Error(String(e))
  }
}
