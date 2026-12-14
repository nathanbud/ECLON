import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppThemeProvider } from '../theme'
import { dismissDownload, downloadsNow, saveDownload } from './download'
import { DownloadProgress } from './DownloadProgress'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => 'C:\\Users\\x\\Desktop\\Coop_System\\Excel\\par.xlsx') }))

const show = () => render(<AppThemeProvider><DownloadProgress /></AppThemeProvider>)

describe('the download pop-up', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  })
  afterEach(() => { for (const d of downloadsNow()) dismissDownload(d.id); vi.restoreAllMocks() })

  it('shows the server preparing the file with a running bar, then the file saved', async () => {
    show()
    let release!: (r: Response) => void
    let saving!: Promise<unknown>
    act(() => { saving = saveDownload('aging.xlsx', () => new Promise<Response>((r) => { release = r })) })
    expect(screen.getByRole('status', { name: 'aging.xlsx: The server is preparing the file…' })).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Progress of aging.xlsx' })).not.toHaveAttribute('aria-valuenow')
    await act(async () => { release(new Response('x'.repeat(10))); await saving })
    expect(screen.getByRole('status', { name: 'aging.xlsx: Saved to your downloads' })).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Progress of aging.xlsx' })).toHaveAttribute('aria-valuenow', '100')
    // in a browser there is no folder to open
    expect(screen.queryByRole('button', { name: 'Show in folder' })).toBeNull()
  })

  it('closes with its close button', async () => {
    show()
    await act(async () => { await saveDownload('a.csv', 'x') })
    await userEvent.click(screen.getByRole('button', { name: 'Close the note about a.csv' }))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('in the desktop app says which kind folder the file went to, with Open and Show in folder', async () => {
    Object.assign(window, { __TAURI_INTERNALS__: {} })
    try {
      show()
      await act(async () => { await saveDownload('par.xlsx', 'x') })
      expect(screen.getByRole('status', { name: 'par.xlsx: Saved in Desktop › Coop_System › Excel' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Show in folder' })).toBeInTheDocument()
    } finally {
      delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
    }
  })
})
