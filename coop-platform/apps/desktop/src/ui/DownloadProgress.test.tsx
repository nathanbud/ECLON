import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppThemeProvider } from '../theme'
import { dismissDownload, downloadsNow, saveDownload } from './download'
import { DownloadProgress } from './DownloadProgress'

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
})
