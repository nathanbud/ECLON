import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dismissDownload, downloadsNow, nameFromResponse, saveDownload, sizeText, subscribeDownloads, type DownloadPhase } from './download'

describe('saveDownload (in a browser)', () => {
  let clicked: string[]
  beforeEach(() => {
    clicked = []
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this.download) })
  })
  afterEach(() => { for (const d of downloadsNow()) dismissDownload(d.id); vi.restoreAllMocks() })

  it('goes through preparing, receiving with its size, saving and done, then hands the file to the browser', async () => {
    const phases: DownloadPhase[] = []
    const off = subscribeDownloads(() => { const d = downloadsNow()[0]; if (d && phases[phases.length - 1] !== d.phase) phases.push(d.phase) })
    const body = 'a'.repeat(3000)
    let release!: (r: Response) => void
    const pending = new Promise<Response>((r) => { release = r })
    const saving = saveDownload('report.xlsx', () => pending)
    expect(downloadsNow()[0]).toMatchObject({ name: 'report.xlsx', phase: 'preparing' })
    release(new Response(body, { headers: { 'Content-Length': '3000' } }))
    expect(await saving).toEqual({ name: 'report.xlsx', path: null })
    off()
    expect(phases).toEqual(['preparing', 'receiving', 'saving', 'done'])
    expect(downloadsNow()[0]).toMatchObject({ loaded: 3000, total: 3000, path: null })
    expect(clicked).toEqual(['report.xlsx'])
  })

  it('takes the server\'s file name when asked', async () => {
    const res = new Response('x', { headers: { 'Content-Disposition': 'attachment; filename="CIC_PREVIEW_20261210.txt"' } })
    expect((await saveDownload('cic.txt', res, { serverName: true })).name).toBe('CIC_PREVIEW_20261210.txt')
  })

  it('refuses with the server\'s words and takes the pop-up away', async () => {
    const res = new Response(JSON.stringify({ message: 'Only administrators can download this.' }), { status: 403, headers: { 'Content-Type': 'application/json' } })
    await expect(saveDownload('x.pdf', () => Promise.resolve(res))).rejects.toThrow(/Only administrators/)
    expect(downloadsNow()).toEqual([])
    expect(clicked).toEqual([])
  })

  it('saves text made in the window at once', async () => {
    await saveDownload('a.csv', 'x,y', { type: 'text/csv' })
    expect(downloadsNow()[0].phase).toBe('done')
  })
})

describe('download helpers', () => {
  it('reads file names, plain and encoded', () => {
    expect(nameFromResponse(new Response('', { headers: { 'Content-Disposition': "attachment; filename*=UTF-8''Pe%C3%B1a.xlsx" } }))).toBe('Peña.xlsx')
    expect(nameFromResponse(new Response('', { headers: { 'Content-Disposition': 'attachment; filename=r.csv' } }))).toBe('r.csv')
    expect(nameFromResponse(new Response(''))).toBeNull()
  })

  it('says sizes as people read them', () => {
    expect(sizeText(512)).toBe('512 B')
    expect(sizeText(2048)).toBe('2 KB')
    expect(sizeText(2.5 * 1024 * 1024)).toBe('2.5 MB')
  })
})
