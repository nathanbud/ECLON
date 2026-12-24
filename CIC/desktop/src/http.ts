/**
 * Talking to the CIC server: HTTP Basic on every request (the server keeps no session), errors as the server words them.
 * In the browser the server is where the page came from (Caddy, or Vite while developing). In the desktop app its address is chosen on the sign-in screen and kept on this computer.
 */
const SERVER_KEY = 'cic.server'
const AUTH_KEY = 'cic.auth'

/** Only the desktop app chooses its server; the page's Content Security Policy allows no other in a browser. */
export const choosesServer = () => '__TAURI_INTERNALS__' in window
export const defaultServer = () => (import.meta.env.DEV || !choosesServer() ? '' : 'http://localhost:8095')
export const getServer = () => localStorage.getItem(SERVER_KEY) ?? defaultServer()
export const setServer = (url: string) => {
  const v = url.trim().replace(/\/+$/, '')
  if (v) localStorage.setItem(SERVER_KEY, v)
  else localStorage.removeItem(SERVER_KEY)
}

let auth: string | null = sessionStorage.getItem(AUTH_KEY)
export const signIn = (user: string, password: string) => {
  // UTF-8 safe Base64 of user:password
  auth = 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode(`${user}:${password}`)))
  sessionStorage.setItem(AUTH_KEY, auth)
}
export const signOut = () => {
  auth = null
  sessionStorage.removeItem(AUTH_KEY)
}
export const signedIn = () => auth !== null

/** A refusal or failure from the server, in its words; {@code code} for those the app acts on (SIGN_IN_FAILED, ACCOUNT_DISABLED ...). */
export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly body?: unknown
  constructor(status: number, message: string, code?: string, body?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.body = body
  }
}

let onUnauthorized: ((e: ApiError) => void) | null = null
export const whenSignedOut = (f: (e: ApiError) => void) => { onUnauthorized = f }

export async function http(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (auth) headers.set('Authorization', auth)
  let res: Response
  try {
    res = await fetch(getServer() + path, { ...init, headers })
  } catch {
    throw new ApiError(0, `The CIC server at ${getServer() || window.location.origin} could not be reached. Check that it is running${choosesServer() ? ', or change the server address on the sign-in screen' : ''}.`)
  }
  if (!res.ok) {
    let body: { message?: string; code?: string } | undefined
    try { body = await res.json() } catch { /* not JSON */ }
    const e = new ApiError(res.status, body?.message ?? `The server answered ${res.status}.`, body?.code, body)
    if (res.status === 401 && onUnauthorized && path !== '/api/me') onUnauthorized(e)
    throw e
  }
  return res
}

export const getJson = async <T,>(path: string): Promise<T> => (await http(path)).json() as Promise<T>

export const send = async <T,>(method: string, path: string, body?: unknown): Promise<T> =>
  (await http(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })).json() as Promise<T>

/** The file name the server gave (Content-Disposition), or the fallback. */
export const fileName = (res: Response, fallback: string) => /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallback
