import { Chip, Table, TableBody, TableCell, TableHead, TableRow, Tooltip } from '@mui/material'
import { Fragment, type ReactNode } from 'react'
import type { CdaSection } from './api'
import { money } from './ui/format'
import { DrillCode } from './ui/LedgerDrill'

/**
 * A statement in the CDA layout (MC 2022-24): each part (Assets, Revenue …) with the circular's headings and codes in its order, indented under one another,
 * each heading with the total of what is under it. A code made of several of the cooperative's accounts names them on hover; one made of a single account
 * opens its entries. The cooperative's accounts with no CDA code yet come last in their part, marked, so the totals still agree with the books.
 */
export function CdaStatementTable({ sections, label, onDrill, children }: {
  sections: CdaSection[]
  label: string
  /** Opens the entries behind one of the cooperative's accounts. */
  onDrill?: (account: string) => void
  /** Rows after the parts: the period's surplus, the net surplus. */
  children?: ReactNode
}) {
  return (
    <Table size="small" aria-label={label}>
      <TableHead>
        <TableRow>
          <TableCell sx={{ width: 110 }}>CDA code</TableCell>
          <TableCell>Account title</TableCell>
          <TableCell align="right" sx={{ width: 170 }}>Amount</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {sections.map((s) => (
          <Fragment key={s.code}>
            <TableRow>
              <TableCell sx={{ fontWeight: 700, bgcolor: 'action.hover' }}>{s.code}</TableCell>
              <TableCell sx={{ fontWeight: 700, bgcolor: 'action.hover' }}>{s.title}</TableCell>
              <TableCell align="right" sx={{ fontWeight: 700, bgcolor: 'action.hover' }}>{money(s.total)}</TableCell>
            </TableRow>
            {s.lines.map((l) => (
              <TableRow key={`${l.unmapped ? 'u' : 'c'}-${l.code}`} hover>
                <TableCell sx={{ pl: 1 + l.depth * 1.5, fontVariantNumeric: 'tabular-nums', fontWeight: l.heading ? 600 : undefined }}>
                  {!l.unmapped && l.accounts.length === 1 && onDrill
                    ? <DrillCode code={l.code} onOpen={() => onDrill(l.accounts[0])} />
                    : l.unmapped ? '' : l.code}
                </TableCell>
                <TableCell sx={{ pl: 1 + l.depth * 1.5, fontWeight: l.heading ? 600 : undefined }}>
                  {l.unmapped
                    ? <>{onDrill ? <DrillCode code={l.code} onOpen={() => onDrill(l.code)} /> : l.code} {l.title} <Chip size="small" color="warning" variant="outlined" label="No CDA code yet" sx={{ ml: 0.5 }} /></>
                    : l.accounts.length > 1
                      ? <Tooltip title={`Accounts ${l.accounts.join(', ')}`}><span>{l.title} <Chip size="small" variant="outlined" label={`${l.accounts.length} accounts`} sx={{ ml: 0.5 }} /></span></Tooltip>
                      : l.title}
                </TableCell>
                <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: l.heading ? 600 : undefined }}>{money(l.amount)}</TableCell>
              </TableRow>
            ))}
          </Fragment>
        ))}
        {children}
      </TableBody>
    </Table>
  )
}

