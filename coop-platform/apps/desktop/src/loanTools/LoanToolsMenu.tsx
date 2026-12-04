import { Button, Divider, ListItemText, Menu, MenuItem, Tooltip, Typography } from '@mui/material'
import { useEffect, useRef, useState } from 'react'
import { FiChevronDown } from 'react-icons/fi'
import { RADIUS } from '../theme'
import { LOAN_TOOLS, type LoanToolId } from './tools'

export const LOAN_MENU_KEYS = 'Alt+L'

/**
 * The "Loan" menu: the loan tools of the old system's loan menu, each with its key. In the title bar beside the Member Profile menu it works on the loan
 * open on Accounts > Loans (its items wait, greyed, until one is open); in a loan's own window it sits in the header. Alt+L opens it, like a menu-bar
 * mnemonic (Alt+M is the Member Profile menu's).
 */
export function LoanToolsMenu({ loan, onRun, variant = 'bar' }: { loan: string | null; onRun: (id: LoanToolId) => void; variant?: 'bar' | 'button' }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const close = () => setAnchor(null)

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyL' && !document.querySelector('.MuiDialog-root')) {
        e.preventDefault()
        setAnchor(button.current)
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  const bar = variant === 'bar'
  return (
    <>
      <Tooltip title={`Loan menu (${LOAN_MENU_KEYS})`}>
        <Button ref={button} size="small" variant={bar ? 'text' : 'outlined'} onClick={(e) => setAnchor(e.currentTarget)} endIcon={<FiChevronDown />}
          aria-haspopup="menu" aria-expanded={!!anchor} aria-keyshortcuts={LOAN_MENU_KEYS}
          sx={bar ? { color: 'inherit', fontWeight: 400, px: 0.75, minWidth: 0, borderRadius: `${RADIUS}px`, '& .MuiButton-endIcon': { ml: 0.25 }, '&:hover': { bgcolor: 'action.hover' } } : undefined}>
          {bar ? <><u>L</u>oan</> : 'Loan tools'}
        </Button>
      </Tooltip>
      <Menu anchorEl={anchor} open={!!anchor} onClose={close} slotProps={{ paper: { sx: { borderRadius: `${RADIUS}px`, minWidth: 330, mt: 0.5 } } }}>
        <Typography variant="overline" component="p" color="text.secondary" sx={{ px: 2, pt: 0.5 }}>{loan ?? 'No loan open'}</Typography>
        {!loan && <Typography variant="body2" color="text.secondary" sx={{ px: 2, pb: 0.75, maxWidth: 330 }}>Open a loan on Accounts &gt; Loans to use these.</Typography>}
        <Divider />
        {LOAN_TOOLS.map((t, i) => [
          i === 2 || i === 5 || i === 8 ? <Divider key={`d${i}`} /> : null,
          <MenuItem key={t.id} disabled={!loan} onClick={() => { close(); onRun(t.id) }}>
            <ListItemText>{t.label}</ListItemText>
            <Typography variant="body2" component="span" color="text.secondary" sx={{ ml: 4, ...{ fontVariantNumeric: 'tabular-nums' } }}>{t.keys}</Typography>
          </MenuItem>,
        ])}
      </Menu>
    </>
  )
}
