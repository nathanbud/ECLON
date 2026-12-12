import { Alert as MuiAlert, IconButton, type AlertProps } from '@mui/material'
import { forwardRef, useRef } from 'react'
import { FiX } from 'react-icons/fi'
import { CopyMessageButton } from './copyMessage'
import { messageForAdmin } from './copyText'

/**
 * The app's Alert: MUI's, plus a Copy button on every error and warning, so the person can send the exact words to an administrator.
 * A close button (onClose) and a screen's own action stay beside it. Screens import Alert from here, never from @mui/material (ui/Alert.test.tsx).
 */
export const Alert = forwardRef<HTMLDivElement, AlertProps>(function Alert({ action, onClose, ...props }, ref) {
  const own = useRef<HTMLDivElement | null>(null)
  const copyable = props.severity === 'error' || props.severity === 'warning'
  if (!copyable) return <MuiAlert ref={ref} action={action} onClose={onClose} {...props} />
  const setRef = (el: HTMLDivElement | null) => {
    own.current = el
    if (typeof ref === 'function') ref(el)
    else if (ref) ref.current = el
  }
  // the words as shown, read when Copy is pressed (lists and line breaks kept); the buttons are outside the message part
  const text = () => {
    const message = own.current?.querySelector<HTMLElement>('.MuiAlert-message')
    return messageForAdmin(message?.innerText || message?.textContent || '')
  }
  return (
    <MuiAlert
      ref={setRef} {...props}
      action={<>
        <CopyMessageButton text={text} />
        {action ?? (onClose && <IconButton size="small" color="inherit" aria-label="Close" onClick={(e) => onClose(e)}><FiX /></IconButton>)}
      </>}
    />
  )
})
