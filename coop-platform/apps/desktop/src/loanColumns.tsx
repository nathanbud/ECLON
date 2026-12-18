import { Box, Typography } from '@mui/material'
import type { LoanApplicationItem } from './api'
import { memberNo } from './clients'
import { LoanStepStatus } from './LoanStepStatus'
import { releaseWords } from './loanSteps'
import type { GridColumn } from './ui/gridRules'

/** The columns of the old system's list of loan applications (pics/design/loanapplication.png); Terms can be shown from Columns. */
export const LOAN_COLUMNS: GridColumn<LoanApplicationItem>[] = [
  { key: 'doc', label: 'Doc No.', value: (r) => r.documentNo, width: 110 },
  { key: 'date', label: 'Date', type: 'date', value: (r) => r.date, width: 110 },
  { key: 'member', label: 'Member ID', value: (r) => memberNo({ branchCode: r.branchCode, clientId: r.clientId }), width: 130 },
  { key: 'name', label: 'Name', value: (r) => r.clientName ?? `Member ${r.clientId}`, width: 220 },
  { key: 'type', label: 'Loan type', value: (r) => r.typeName ?? `Type ${r.typeCode}`, width: 180 },
  { key: 'amount', label: 'Amount', type: 'money', value: (r) => r.amount, width: 130 },
  { key: 'terms', label: 'Terms (months)', type: 'number', value: (r) => r.terms, width: 110, hidden: true },
  { key: 'status', label: 'Status', value: (r) => releaseWords(r) ?? r.statusName, width: 170,
    render: (r) => <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><LoanStepStatus application={r} /><Typography variant="body2" noWrap>{r.statusName}</Typography></Box> },
  { key: 'encoded', label: 'Encoded by', value: (r) => r.encodedByName ?? '', width: 140 },
  { key: 'approved', label: 'Approved by', value: (r) => r.approvedByName ?? '', width: 140 },
  { key: 'ctl', label: 'Control No.', value: (r) => (r.voucherControlNo == null ? '' : String(r.voucherControlNo).padStart(8, '0')), width: 110 },
  { key: 'dept', label: 'Department', value: (r) => r.department ?? '', width: 150 },
]
