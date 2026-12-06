import { Button, Divider, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip } from '@mui/material'
import { useEffect, useRef, useState } from 'react'
import { FiCheck, FiChevronDown, FiSearch } from 'react-icons/fi'

export type BackOfficeWindow = 'journal' | 'disbursement'

/**
 * The "Back Office" menu in the title bar, like the Member Profile, Loan Module and Users menus: Find (the entries of the chosen type), and which of
 * the two windows is open. Alt+B opens it.
 */
export function BackOfficeMenu({ canFind, onFind, window: open, onWindow }: {
  canFind: boolean; onFind: () => void; window: BackOfficeWindow; onWindow: (w: BackOfficeWindow) => void
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const close = () => setAnchor(null)

  // Alt+B opens the menu, like a menu-bar mnemonic (Alt+M is the Member Profile's, Alt+L the Loan Module's, Alt+U the Users').
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        setAnchor(button.current)
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  const item = (w: BackOfficeWindow, label: string) => (
    <MenuItem key={w} selected={open === w} onClick={() => { close(); onWindow(w) }}>
      <ListItemIcon sx={{ minWidth: 32, fontSize: 15 }}>{open === w ? <FiCheck /> : null}</ListItemIcon>
      <ListItemText>{label}</ListItemText>
    </MenuItem>
  )
  return (
    <>
      <Tooltip title="Back Office menu (Alt+B)">
        <Button
          ref={button} size="small" onClick={(e) => setAnchor(e.currentTarget)} endIcon={<FiChevronDown />}
          aria-haspopup="menu" aria-expanded={!!anchor} aria-keyshortcuts="Alt+B"
          sx={{ color: 'inherit', fontWeight: 400, px: 0.75, py: 0.25, minWidth: 0, '& .MuiButton-endIcon': { ml: 0.25 }, '&:hover': { bgcolor: 'action.hover' } }}
        >
          <u>B</u>ack Office
        </Button>
      </Tooltip>
      <Menu anchorEl={anchor} open={!!anchor} onClose={close} slotProps={{ paper: { sx: { minWidth: 270, mt: 0.5 } } }}>
        <MenuItem disabled={!canFind} onClick={() => { close(); onFind() }}>
          <ListItemIcon sx={{ minWidth: 32, fontSize: 15 }}><FiSearch /></ListItemIcon>
          <ListItemText secondary={canFind ? null : 'Choose a type made here first'}>Find…</ListItemText>
        </MenuItem>
        <Divider />
        {item('journal', 'General Journal Transactions')}
        {item('disbursement', 'Disbursement Transactions')}
      </Menu>
    </>
  )
}
