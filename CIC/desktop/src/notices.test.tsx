import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { NoticeProvider, useNotice } from './notices'
import { ReasonDialog } from './ui/ReasonDialog'

function Form() {
  const note = useNotice()
  return <ReasonDialog open title="Remove?" intro="" confirm="Remove" busy={false} onCancel={vi.fn()} onConfirm={() => note.error(new Error('It is in use. Nothing was removed.'))} />
}

it('an error pops up over the open form, which keeps what was typed when the pop-up is closed', async () => {
  render(<NoticeProvider><Form /></NoticeProvider>)
  await userEvent.type(screen.getByLabelText(/Reason/), 'typed twice')
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
  expect(await screen.findByRole('alertdialog', { name: 'This could not be done' })).toHaveTextContent('It is in use. Nothing was removed.')
  expect(screen.getByRole('button', { name: 'OK' })).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(screen.getByLabelText(/Reason/)).toHaveValue('typed twice')
})
