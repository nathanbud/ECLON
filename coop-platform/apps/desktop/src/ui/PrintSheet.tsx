import { Box, Button, GlobalStyles, Typography } from '@mui/material'
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FiPrinter } from 'react-icons/fi'
import { printNow } from '../ServiceInvoice'

/**
 * A page to print (a letter, a schedule, a report), shown on screen as a white sheet for the person to read first. Printing prints only a copy of it
 * placed straight under the page body, so a long one runs over several sheets instead of being cut at the dialog's edge. Pure white is allowed here:
 * it is paper (DESIGN.md).
 */
export function PrintSheet({ children, label }: { children: ReactNode; label: string }) {
  return (
    <>
      <GlobalStyles styles={{
        '#print-sheet-copy': { display: 'none' },
        '@media print': {
          'body > *:not(#print-sheet-copy)': { display: 'none !important' },
          '#print-sheet-copy': { display: 'block', color: '#000', background: '#fff', fontSize: '11pt', padding: '12mm 14mm' },
          '#print-sheet-copy table': { width: '100%', borderCollapse: 'collapse' },
          '#print-sheet-copy tr': { breakInside: 'avoid' },
        },
      }} />
      <Box role="document" aria-label={label}
        sx={{ bgcolor: '#fff', color: '#000', border: 1, borderColor: 'divider', borderRadius: 1, p: 3, maxHeight: '56vh', overflow: 'auto', '& table': { width: '100%', borderCollapse: 'collapse' } }}>
        {children}
      </Box>
      {createPortal(<div id="print-sheet-copy" aria-hidden>{children}</div>, document.body)}
    </>
  )
}

/** The Print button for a PrintSheet; says so beside it when printing straight to the printer did not work. */
export function PrintButton({ disabled, children = 'Print' }: { disabled?: boolean; children?: ReactNode }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  return (
    <>
      {note && <Typography variant="body2" role="alert" color="error" sx={{ mr: 1, flex: 1 }}>{note}</Typography>}
      <Button variant="contained" startIcon={<FiPrinter />} disabled={disabled || busy} onClick={() => { setBusy(true); void printNow().then((n) => { setNote(n); setBusy(false) }) }}>
        {busy ? 'Printing…' : children}
      </Button>
    </>
  )
}

/** Plain cells for a printed table: thin black rules, no theme colours. */
export const sheetCell = { borderBottom: '1px solid #999', padding: '3px 6px', textAlign: 'left' as const, fontSize: '10pt' }
export const sheetNum = { ...sheetCell, textAlign: 'right' as const, fontVariantNumeric: 'tabular-nums' }
