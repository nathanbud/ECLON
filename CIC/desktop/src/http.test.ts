import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, http, signIn, signOut } from './http'

describe('http', () => {
  afterEach(() => { signOut(); vi.restoreAllMocks() })

  it('sends HTTP Basic for any language and keeps the server\'s words on a refusal', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ message: 'Nothing was changed.', code: 'X' }), { status: 409 }))
    signIn('peña', 'pässword-123')
    const e = await http('/api/x').catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ApiError)
    expect((e as ApiError).message).toBe('Nothing was changed.')
    expect((e as ApiError).code).toBe('X')
    const auth = new Headers(fetch.mock.calls[0][1]?.headers).get('Authorization')!
    const decoded = new TextDecoder().decode(Uint8Array.from(atob(auth.slice(6)), (c) => c.charCodeAt(0)))
    expect(decoded).toBe('peña:pässword-123')
  })

  it('says the server could not be reached', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('failed'))
    await expect(http('/api/x')).rejects.toThrow(/could not be reached/)
  })
})
