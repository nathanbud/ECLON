import { Button, Divider, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip, Typography } from '@mui/material'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { FiCheck, FiChevronDown, FiChevronUp, FiFilePlus, FiSave, FiSearch } from 'react-icons/fi'

export type BackOfficeWindow = 'journal' | 'disbursement'

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = isMac ? '⌘' : 'Ctrl+'
const ALT = isMac ? '⌥' : 'Alt+'
/** Ctrl on Windows, Cmd on a Mac. */
export const mod = (e: KeyboardEvent) => (isMac ? e.metaKey : e.ctrlKey)

/** The Back Office shortcuts, as the menu and Settings > Documentation show them. */
export const BACK_OFFICE_KEYS = { new: `${MOD}N`, find: `${MOD}F`, save: `${MOD}S`, previous: 'Page Up', next: 'Page Down', journal: `${ALT}1`, disbursement: `${ALT}2`, menu: `${ALT}B` }

const Shortcut = ({ children }: { children: ReactNode }) => (
  <Typography variant="body2" component="span" sx={{ ml: 4, fontVariantNumeric: 'tabular-nums' }} color="text.secondary">{children}</Typography>
)

/**
 * The "Back Office" menu in the title bar, like the Member Profile, Loan Module and Users menus: New entry, Find, Save the entry being made, Previous and Next,
 * and which of the two windows is open, each with its shortcut (the page listens for them). Alt+B opens it.
 */
export function BackOfficeMenu({ canFind, onFind, canSave, onSave, onStep, onNew, window: open, onWindow }: {
  canFind: boolean; onFind: () => void; canSave: boolean; onSave: () => void; onStep: (d: -1 | 1) => void; onNew: () => void
  window: BackOfficeWindow; onWindow: (w: BackOfficeWindow) => void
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

  const row = (label: string, icon: ReactNode, keys: string, run: () => void, disabled = false, selected = false) => (
    <MenuItem key={label} disabled={disabled} selected={selected} onClick={() => { close(); run() }}>
      <ListItemIcon sx={{ minWidth: 32, fontSize: 15 }}>{icon}</ListItemIcon>
      <ListItemText>{label}</ListItemText>
      <Shortcut>{keys}</Shortcut>
    </MenuItem>
  )
  const K = BACK_OFFICE_KEYS
  return (
    <>
      <Tooltip title={`Back Office menu (${K.menu})`}>
        <Button
          ref={button} size="small" onClick={(e) => setAnchor(e.currentTarget)} endIcon={<FiChevronDown />}
          aria-haspopup="menu" aria-expanded={!!anchor} aria-keyshortcuts="Alt+B"
          sx={{ color: 'inherit', fontWeight: 400, px: 0.75, py: 0.25, minWidth: 0, '& .MuiButton-endIcon': { ml: 0.25 }, '&:hover': { bgcolor: 'action.hover' } }}
        >
          <u>B</u>ack Office
        </Button>
      </Tooltip>
      <Menu anchorEl={anchor} open={!!anchor} onClose={close} slotProps={{ paper: { sx: { minWidth: 300, mt: 0.5 } } }}>
        {row('New entry', <FiFilePlus />, K.new, onNew, !canFind)}
        {row('Find…', <FiSearch />, K.find, onFind, !canFind)}
        {row('Save', <FiSave />, K.save, onSave, !canSave)}
        <Divider />
        {row('Previous', <FiChevronUp />, K.previous, () => onStep(-1), !canFind)}
        {row('Next', <FiChevronDown />, K.next, () => onStep(1), !canFind)}
        <Divider />
        {row('General Journal Transactions', open === 'journal' ? <FiCheck /> : null, K.journal, () => onWindow('journal'), false, open === 'journal')}
        {row('Disbursement Transactions', open === 'disbursement' ? <FiCheck /> : null, K.disbursement, () => onWindow('disbursement'), false, open === 'disbursement')}
      </Menu>
    </>
  )
}
