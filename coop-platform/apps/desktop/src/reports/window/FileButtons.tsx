import { Button } from '@mui/material'
import { useMutation } from '@tanstack/react-query'
import { FiFileText, FiGrid } from 'react-icons/fi'
import { notifyError } from '../../ui/notices'

export type FileKind = 'xlsx' | 'pdf'

/**
 * Excel and PDF of a report, made by the server for the window's choices: each button says when its file is being made; a failure shows as a notice and the
 * saved file's name as a done notice. {@code save} resolves to the file name.
 */
export default function FileButtons({ save }: { save: (kind: FileKind) => Promise<string> }) {
  const file = useMutation({ onError: notifyError, meta: { done: (name: unknown) => `Saved ${String(name)}` }, mutationFn: save })
  const busy = (k: FileKind) => file.isPending && file.variables === k
  return (
    <>
      <Button size="small" startIcon={<FiGrid />} disabled={file.isPending} onClick={() => file.mutate('xlsx')}>{busy('xlsx') ? 'Making Excel…' : 'Excel'}</Button>
      <Button size="small" startIcon={<FiFileText />} disabled={file.isPending} onClick={() => file.mutate('pdf')}>{busy('pdf') ? 'Making PDF…' : 'PDF'}</Button>
    </>
  )
}
