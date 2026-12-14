import { IconButton, Tooltip } from '@mui/material'
import { useState } from 'react'
import { FiCheck, FiCopy } from 'react-icons/fi'
import { copyText } from './copyText'

/** A small Copy button for a message; text() is read when it is pressed, so it copies what is on screen then. Shows a tick for a moment after. */
export function CopyMessageButton({ text, label = 'Copy message' }: { text: () => string; label?: string }) {
  const [done, setDone] = useState<null | boolean>(null)
  const copy = async () => {
    const ok = await copyText(text())
    setDone(ok)
    window.setTimeout(() => setDone(null), 1800)
  }
  const tip = done === true ? 'Copied. Paste it in a message to your administrator.' : done === false ? 'Could not copy. Select the text and copy it instead.' : `${label}, to send to an administrator`
  return (
    <Tooltip title={tip}>
      <IconButton size="small" color="inherit" aria-label={done === true ? 'Copied' : label} onClick={() => void copy()}>
        {done === true ? <FiCheck /> : <FiCopy />}
      </IconButton>
    </Tooltip>
  )
}
