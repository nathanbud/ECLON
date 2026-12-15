import { fileName } from './http'

const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/**
 * Saves a file from the server. In the desktop app it goes to Desktop\CIC_System (a folder per kind, never overwriting); in a browser it is an ordinary download.
 * Resolves to where it went (the full path in the desktop app, the name in a browser).
 */
export async function saveDownload(fetcher: () => Promise<Response>, fallback: string): Promise<string> {
  const res = await fetcher()
  const name = fileName(res, fallback)
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (inTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<string>('save_to_cic_folder', bytes, { headers: { 'x-file-name': encodeURIComponent(name) } })
  }
  const url = URL.createObjectURL(new Blob([bytes]))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return name
}
