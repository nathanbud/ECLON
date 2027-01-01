import { Box, Button, Chip, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { AccountWithTitle } from './ui/AccountWithTitle'
import { Alert } from './ui/Alert'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import {
  approveLoanApplication, cancelLoanApplication, disapproveLoanApplication, getDisclosurePdf, getLoanApplication, getLoanRelease, getLoanReleaseVoucherPdf, verifyLoanApplication,
  type LoanApplicationDetail, getLoanAppPermissions, getLoanAppTemplate, getSavedInterest, saveLoanDeductions,
} from './api'
import { announceLoanApplicationSaved, closeThisWindow, FORM_SIZE, resizeThisWindow, SEARCH_SIZE } from './detachedWindow'
import { appear } from './motion'
import { money } from './FoTransactionForm'
import LoanApplicationDialog from './LoanApplicationDialog'
import LoanApplicantCard from './LoanApplicantCard'
import LoanStepper from './LoanStepper'
import { labelOf } from './ui/labels'
import LoanDeductionFields, { deductionInput, type DeductionAmounts, type Payoffs } from './LoanDeductionFields'
import { notifyError } from './ui/notices'
import { Loading } from './ui/Loading'
import { InfoTip } from './appleUi'
import { printPdf } from './ui/printPdf'
import LoanReviewsCard from './LoanReviewsCard'
import LoanSecuritiesCard from './LoanSecuritiesCard'


const STEPS = [{ label: 'Profiling' }, { label: 'Deduction' }, { label: 'Verification' }, { label: 'Approval' }, { label: 'Loan Release' }]
const NEW = 1, VERIFIED = 2, APPROVED = 3, DISAPPROVED = 4, CANCELLED = 5

const cell = { fontVariantNumeric: 'tabular-nums' } as const

function Lines({ d }: { d: LoanApplicationDetail }) {
  return (
    <Table size="small" aria-label="Release voucher preview">
      <TableHead><TableRow><TableCell>Line</TableCell><TableCell>Account</TableCell><TableCell align="right">Debit</TableCell><TableCell align="right">Credit</TableCell></TableRow></TableHead>
      <TableBody>
        {d.lines.map((l, i) => (
          <TableRow key={i}>
            <TableCell>{l.description}</TableCell><TableCell><AccountWithTitle account={l.account} title={l.title} /></TableCell>
            <TableCell align="right" sx={cell}>{l.amount > 0 ? money(l.amount) : ''}</TableCell>
            <TableCell align="right" sx={cell}>{l.amount < 0 ? money(-l.amount) : ''}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function Summary({ d }: { d: LoanApplicationDetail }) {
  const a = d.item
  return (
    <Box sx={{ mb: 1.5 }}>
      <Typography variant="h5" component="p">{a.clientName ?? `Member ${a.clientId}`} · {money(a.amount)}</Typography>
      <Typography color="text.secondary">
        {a.documentNo} · {a.typeName} · {a.terms} months · loan ref {a.refNo} · encoded by {a.encodedByName ?? '—'} on {a.date}
      </Typography>
      {d.coMakerHolds.length > 0 && (
        <Box sx={{ mt: 1 }}>
          <Typography variant="caption" sx={{ fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase' }} color="text.secondary">Co-maker holds</Typography>
          {d.coMakerHolds.map((h) => (
            <Typography key={h.clientId} sx={{ ...cell }}>
              {h.name ?? `Member ${h.clientId}`} · {money(h.amount)} on {h.accountType ?? h.slt} {h.refNo} · {h.released ? 'released' : h.placed ? 'held' : 'held when the release is posted'}
            </Typography>
          ))}
        </Box>
      )}
    </Box>
  )
}

/** One step: a heading that says what this person is deciding, the content, and the actions at the foot. */
function StepPage({ title, hint, children, actions }: { title: string; hint: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Box sx={{ flex: 1, overflow: 'auto', px: 3, py: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, mb: 1.5 }}>
          <Typography component="h2" sx={{ fontSize: 20, fontWeight: 600, letterSpacing: '-0.01em' }}>{title}</Typography>
          <InfoTip label={`About ${title}`}>{hint}</InfoTip>
        </Box>
        {children}
      </Box>
      {actions && <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1, p: 2, flexWrap: 'wrap' }}>{actions}</Box>}
    </Box>
  )
}

/**
 * The loan application as five steps in one window: Profiling (the form), Deduction (the net-proceeds breakdown, entered in
 * Profiling and reviewed here), Verification, Approval and Loan Release. The step in hand comes from the application's status, so opening an application
 * later resumes where it stopped. The server still decides who may do each step; a refusal is shown as it comes.
 */
/**
 * The Deduction step of an application saved by someone who may do Profiling only: the loan type's deduction lines and the pay-offs, for the
 * principal that was profiled. The person who profiled it may do this too when they also hold Deduction.
 */
function DeductionStep({ d, onSaved, onError }: { d: LoanApplicationDetail; onSaved: () => void; onError: (e: unknown) => void }) {
  const it = d.item
  const template = useQuery({ queryKey: ['loan-app-template', it.branchCode, it.clientId, it.typeCode], queryFn: () => getLoanAppTemplate(it.branchCode, it.clientId, it.typeCode) })
  const [ded, setDed] = useState<DeductionAmounts>({})
  const [paid, setPaid] = useState<Payoffs>({})
  // the saved schedule's interest, for a line that takes interest in advance
  const interest = useQuery({
    queryKey: ['loan-app-interest', it.branchCode, it.clientId, it.id], queryFn: () => getSavedInterest(it.branchCode, it.clientId, it.id),
    enabled: !!template.data?.deductions.some((x) => x.advanceInterest), retry: false,
  })
  const save = useMutation({
    meta: { done: 'Deductions saved. The application can now be verified.' },
    mutationFn: () => saveLoanDeductions(it.branchCode, it.clientId, it.id, deductionInput(ded, paid)),
    onSuccess: onSaved, onError,
  })
  if (template.isLoading) return <Loading what="the loan type's setup" />
  if (template.error) return <Alert severity="error">{(template.error as Error).message}</Alert>
  if (!template.data) return null
  return (
    <Box sx={{ display: 'grid', gap: 1.25 }}>
      <Typography sx={cell} color="text.secondary">{it.typeName} · principal <strong>{money(it.amount)}</strong> over {it.terms} months</Typography>
      <LoanDeductionFields t={template.data} amount={it.amount} ded={ded} setDed={setDed} paid={paid} setPaid={setPaid} scheduleInterest={interest.data?.totalInterest} />
      <Box><Button variant="contained" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save deductions'}</Button></Box>
    </Box>
  )
}

export default function LoanApplicationWindow() {
  const qc = useQueryClient()
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const num = (k: string) => (q.has(k) ? Number(q.get(k)) : undefined)
  const opened = num('a')
  const [appId, setAppId] = useState<number | undefined>(opened)
  const [viewStep, setViewStep] = useState<number | null>(null)
  // Until the application is saved, the form is in two parts (the loan, then its deductions); saving is what completes the Deduction step.
  const [profiled, setProfiled] = useState(false)
  // Changing the member remounts the form, which clears it, as picking a different member does.
  const [formKey, setFormKey] = useState(0)
  const [picked, setPicked] = useState<{ branchCode: number; clientId: number } | null>(null)
  const [ending, setEnding] = useState<'cancel' | 'disapprove' | null>(null)
  const [reason, setReason] = useState('')
  const [resolution, setResolution] = useState('')
  const close = () => { void closeThisWindow() }

  // Asked again every 30 seconds (and when the window regains focus) until the loan is released, so a release posted in Front Office shows here
  // without reopening the window. Stops once released, disapproved or cancelled.
  const detail = useQuery({ queryKey: ['loan-application', appId], queryFn: () => getLoanApplication(appId!), enabled: appId != null, retry: false,
    refetchInterval: (q) => { const it = q.state.data?.item; return it && it.status <= APPROVED && it.releaseStatus !== 'POSTED' ? 30_000 : false } })
  const d = detail.data
  const status = d?.item.status
  const vYear = status === APPROVED ? d?.item.voucherYear : null
  const vCtl = status === APPROVED ? d?.item.voucherControlNo : null
  // The voucher's lines need the Cash Voucher look-up right; where it stands comes with the application for everyone (releaseStatus).
  const voucher = useQuery({ queryKey: ['loan-release', vYear, vCtl], queryFn: () => getLoanRelease(vYear!, vCtl!), enabled: vYear != null && vCtl != null, retry: false,
    refetchInterval: (q) => (q.state.data?.voucher.status === 'POSTED' || q.state.error ? false : 30_000) })
  const releaseStatus = voucher.data?.voucher.status ?? d?.item.releaseStatus ?? null
  const released = releaseStatus === 'POSTED'

  const perms = useQuery({ queryKey: ['loan-app-permissions'], queryFn: getLoanAppPermissions, staleTime: 60_000 })
  // saved by someone who may do Profiling only: the Deduction step is still to be done, and verification waits for it
  const waiting = status === NEW && !!d?.item.waitingForDeductions
  const stopped = status === DISAPPROVED ? 'Disapproved' : status === CANCELLED ? 'Cancelled' : undefined
  const current = appId == null ? (profiled ? 1 : 0) : status == null || stopped ? 1 : status === NEW ? (waiting ? 1 : 2) : status === VERIFIED ? 3 : released ? 5 : 4
  const applicant = d ? { branchCode: d.item.branchCode, clientId: d.item.clientId } : picked
  // The member can be changed only while the application is unsaved and the member was not fixed by the address.
  const canChangeMember = appId == null && num('c') == null
  // Small while it is only a member search; large once there is a loan to profile.
  const hasApplicant = applicant != null
  useEffect(() => { void resizeThisWindow(hasApplicant ? FORM_SIZE : SEARCH_SIZE) }, [hasApplicant])
  const viewing = viewStep ?? Math.min(current, 4)

  const refresh = () => {
    for (const k of ['loan-application', 'loan-applications', 'loan-release', 'loan-releases', 'member-loans']) void qc.invalidateQueries({ queryKey: [k] })
    announceLoanApplicationSaved()
  }
  const done = () => { setViewStep(null); setEnding(null); setReason(''); refresh() }
  const fail = (e: unknown) => notifyError((e as Error).message)
  const verify = useMutation({ meta: { done: 'Application verified.' }, mutationFn: () => verifyLoanApplication(appId!), onSuccess: done, onError: fail })
  const approve = useMutation({ meta: { done: 'Application approved.' }, mutationFn: () => approveLoanApplication(appId!, d?.boardApproval ? resolution.trim() : undefined), onSuccess: done, onError: fail })
  const end = useMutation({
    mutationFn: () => (ending === 'cancel' ? cancelLoanApplication : disapproveLoanApplication)(appId!, reason.trim()),
    onSuccess: done, onError: fail,
  })
  const busy = verify.isPending || approve.isPending || end.isPending
  // The Truth in Lending disclosure, for the member to read and sign before release: only once the deductions (the charges and net proceeds) are known.
  const disclose = useMutation({
    mutationFn: () => getDisclosurePdf(appId!).then((f) => printPdf(f, `disclosure-statement-${appId}.pdf`)),
    onError: notifyError,
    meta: { done: (how: unknown) => (how === 'saved' ? 'The disclosure statement was saved as a PDF; open it to print.' : 'The disclosure statement is ready to print.') },
  })
  // The release voucher as the printed Cash Voucher, for the member and the signatories to sign at release.
  const printVoucher = useMutation({
    mutationFn: () => getLoanReleaseVoucherPdf(vYear!, vCtl!).then((f) => printPdf(f, `cash-voucher-${vYear}-${vCtl}.pdf`)),
    onError: notifyError,
    meta: { done: (how: unknown) => (how === 'saved' ? 'The cash voucher was saved as a PDF; open it to print.' : 'The cash voucher is ready to print.') },
  })
  const disclosure = appId != null && !waiting && !stopped && (
    <Button disabled={disclose.isPending} onClick={() => disclose.mutate()}>{disclose.isPending ? 'Preparing…' : 'Disclosure statement'}</Button>
  )

  const canEnd = status === NEW || status === VERIFIED || status === APPROVED
  const endRow = canEnd && (
    <>
      {ending && <TextField size="small" label={ending === 'cancel' ? 'Reason for cancelling' : 'Reason for disapproving'} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus sx={{ minWidth: 240 }} />}
      {ending && <Button color="error" variant="outlined" disabled={busy || !reason.trim()} onClick={() => end.mutate()}>{ending === 'cancel' ? 'Confirm cancel' : 'Confirm disapprove'}</Button>}
      {ending && <Button color="inherit" onClick={() => { setEnding(null); setReason('') }}>Back</Button>}
      {!ending && status !== APPROVED && <Button color="error" disabled={busy} onClick={() => setEnding('disapprove')}>Disapprove</Button>}
      {!ending && <Button color="error" disabled={busy} onClick={() => setEnding('cancel')}>Cancel application</Button>}
      <Box sx={{ flex: 1 }} />
    </>
  )
  const problems = d?.problems.map((p) => <Alert key={p} severity="warning" sx={{ mb: 1 }}>{p}</Alert>)
  // the credit investigation and counselling, recorded by someone who may verify or approve while the application waits for approval
  const reviewsCard = (x: LoanApplicationDetail) => (
    <LoanReviewsCard applicationId={x.item.id} amount={x.item.amount} reviews={x.reviews} available={x.reviewsAvailable}
      canRecord={(status === NEW || status === VERIFIED) && !!(perms.data?.canVerify || perms.data?.canApprove)} onSaved={refresh} />
  )
  // the mortgage inscription and insurance the release waits for, recordable until the loan is released
  const securitiesCard = (x: LoanApplicationDetail) => (
    <LoanSecuritiesCard applicationId={x.item.id} amount={x.item.amount} records={x.securities} lienNeeded={x.lienNeeded} available={x.securitiesAvailable}
      canRecord={(status === NEW || status === VERIFIED || status === APPROVED) && releaseStatus !== 'POSTED' && !!(perms.data?.canVerify || perms.data?.canApprove)} onSaved={refresh} />
  )
  const needDetail = (render: (x: LoanApplicationDetail) => ReactNode) => detail.isLoading ? <Loading what="the application" />
    : detail.error ? <Alert severity="info">{(detail.error as Error).message}</Alert> : d ? render(d) : null

  let page: ReactNode = null
  if (appId == null) {
    page = null // the form itself is shown, in two parts
  } else if (viewing === 2) {
    page = (
      <StepPage title="Verification" hint="Check the application, the member's record and documents, and the figures from the Deduction step."
        actions={<>{endRow}{disclosure}{status === NEW && !waiting && <Button variant="contained" disabled={busy} onClick={() => verify.mutate()}>Verify</Button>}
          {status != null && status !== NEW && !stopped && <Chip color="success" variant="outlined" label="Verified" />}</>}>
        {waiting && <Alert severity="info" sx={{ mb: 1 }}>The deductions are not in yet, so this application cannot be verified.</Alert>}
        {needDetail((x) => <><Summary d={x} />{problems}<Lines d={x} />{reviewsCard(x)}</>)}
      </StepPage>
    )
  } else if (viewing === 1 && waiting) {
    page = (
      <StepPage title="Deduction" hint="Fees, share capital and pay-offs come out of the proceeds. Fill them in; the application can be verified once they are saved."
        actions={<>{endRow}<Chip color="warning" variant="outlined" label="Waiting for deductions" /></>}>
        
        {perms.data?.canDeduct
          ? needDetail((x) => <DeductionStep d={x} onSaved={done} onError={fail} />)
          : <Alert severity="info">This application waits for its deductions. Someone who may do the <b>2 · Deduction</b> step fills them in (Settings &gt; Users, Receivables, Loan process).</Alert>}
      </StepPage>
    )
  } else if (viewing === 1) {
    page = (
      <StepPage title="Deduction" hint="Fees, share capital and pay-offs come out of the proceeds. This is the net the member receives."
        actions={<>{endRow}{disclosure}{!stopped && <Chip color="success" variant="outlined" label="Deductions done" />}</>}>
        {needDetail((x) => (
          <>
            <Summary d={x} />{problems}<Lines d={x} />
            <Typography sx={{ mt: 1.5, ...cell }}>Deductions {money(x.totalDeductions)} · Net proceeds <strong>{money(x.netProceeds)}</strong></Typography>
            <Typography variant="body2" sx={{ mt: 1 }} color="text.secondary">To change a deduction, disapprove or cancel this application and encode it again.</Typography>
          </>
        ))}
      </StepPage>
    )
  } else if (viewing === 3) {
    page = (
      <StepPage title="Approval" hint="Approving creates the release voucher. The encoder cannot approve, and the verifier cannot approve unless an administrator allowed it."
        actions={<>{endRow}{disclosure}{(status === NEW || status === VERIFIED) && !waiting && <Button variant="contained" disabled={busy || !!d?.problems.length || (!!d?.boardApproval && !resolution.trim())} onClick={() => approve.mutate()}>Approve</Button>}
          {status === APPROVED && <Chip color="success" variant="outlined" label="Approved" />}</>}>
        {needDetail((x) => (
          <>
            <Summary d={x} />{problems}
            <Typography sx={cell}>Net proceeds <strong>{money(x.netProceeds)}</strong> after deductions of {money(x.totalDeductions)}</Typography>
            {x.boardApproval && (status === NEW || status === VERIFIED) && (
              <TextField required label="Board resolution approving it" value={resolution} onChange={(e) => setResolution(e.target.value)} sx={{ mt: 1.5, maxWidth: 420 }} fullWidth
                placeholder="No. and date, e.g. BR 2026-14, 5 Dec 2026" slotProps={{ htmlInput: { maxLength: 200 } }}
                helperText={`The borrower is tagged ${x.dosri ?? 'a director or officer'}: their loan is approved by the board (CDA MC 2024-07).`} />
            )}
            {reviewsCard(x)}
            {securitiesCard(x)}
          </>
        ))}
      </StepPage>
    )
  } else if (viewing === 4) {
    const v = voucher.data?.voucher
    page = (
      <StepPage title="Loan Release" hint="The money is released in Front Office > Disbursements (Loan releases waiting) by the people allowed to release it: the voucher is approved by one person and posted by another."
        actions={<>{endRow}{disclosure}
          {v && <Button disabled={printVoucher.isPending} onClick={() => printVoucher.mutate()}>{printVoucher.isPending ? 'Preparing…' : 'Print voucher'}</Button>}
          {releaseStatus === 'WAITING FOR APPROVAL' && <Chip color="warning" variant="outlined" label="Waiting for release in Front Office" />}
          {releaseStatus === 'APPROVED' && <Chip color="warning" variant="outlined" label="Approved, waiting to be posted in Front Office" />}
          {releaseStatus === 'POSTED' && <Chip color="success" label={d?.item.releasedOn ? `Released on ${d.item.releasedOn}` : 'Released'} />}</>}>
        
        {status !== APPROVED && <Alert severity="info">The application must be approved before it can be released.</Alert>}
        {voucher.isLoading && <Loading what="the release voucher" />}
        {status === APPROVED && voucher.error && (
          <Typography color="text.secondary">
            {releaseStatus ? 'Where the release stands is shown above. ' : ''}The release voucher's lines are shown to those who may look up Cash Vouchers (Settings &gt; Users, Transaction Types).
          </Typography>
        )}
        {v && (
          <>
            <Typography sx={{ mb: 1 }} color="text.secondary">
              Voucher {v.documentNo} · {v.clientName ?? `Member ${v.clientId}`} · dated {v.date} · {labelOf(v.status).toLowerCase()}{v.approvedByName ? ` · approved by ${v.approvedByName}` : ''}
            </Typography>
            {voucher.data?.problems.map((p) => <Alert key={p} severity="warning" sx={{ mb: 1 }}>{p}</Alert>)}
            <Table size="small">
              <TableHead><TableRow><TableCell>Account</TableCell><TableCell>Ledger</TableCell><TableCell align="right">Debit</TableCell><TableCell align="right">Credit</TableCell></TableRow></TableHead>
              <TableBody>
                {voucher.data?.lines.map((l) => (
                  <TableRow key={l.seq}>
                    <TableCell><AccountWithTitle account={l.account} title={l.title} /></TableCell><TableCell>{l.slc ? `${l.slc}/${l.slt}/${l.refNo} (event ${l.event})` : '—'}</TableCell>
                    <TableCell align="right" sx={cell}>{l.amount > 0 ? money(l.amount) : ''}</TableCell>
                    <TableCell align="right" sx={cell}>{l.amount < 0 ? money(-l.amount) : ''}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
        {status === APPROVED && d && securitiesCard(d)}
      </StepPage>
    )
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {applicant && (
        <Box sx={{ ...appear, px: 3, pt: 2, display: 'grid', gridTemplateColumns: canChangeMember ? '3fr 1fr' : '1fr', gap: 1.5, alignItems: 'stretch' }}>
          <LoanApplicantCard key={`${applicant.branchCode}-${applicant.clientId}`} id={applicant} />
          {canChangeMember && (
            <Box sx={{ mb: 1.5, display: 'flex' }}>
              <Button variant="outlined" fullWidth onClick={() => { setFormKey((k) => k + 1); setPicked(null); setProfiled(false); setViewStep(null) }}>Change member</Button>
            </Box>
          )}
        </Box>
      )}
      {/* The member search comes first and has no steps; the indicator appears once there is an applicant. */}
      {applicant && <Box sx={appear}><LoanStepper steps={STEPS} current={current} viewing={viewing} onView={setViewStep} stopped={stopped} /></Box>}
      {stopped && <Alert severity="warning" sx={{ mx: 3, mb: 1 }}>This application was {stopped.toLowerCase()}. Nothing further can be done with it.</Alert>}
      <Box sx={{ flex: 1, minHeight: 0 }}>
        {/* Profiling stays mounted while another step is looked at, so a form that was just saved is not lost. */}
        {opened == null ? (
          <Box sx={{ height: '100%', display: viewing <= (appId == null ? 1 : 0) ? 'block' : 'none' }}>
            <LoanApplicationDialog key={formKey} embedded part={viewing === 1 ? 'deduction' : 'profile'} onNext={() => { setProfiled(true); setViewStep(null) }} onBack={() => setViewStep(0)} onApplicant={setPicked} branchCode={num('b')} clientId={num('c')} typeCode={num('t')} onClose={close}
              onSaved={(r) => { setAppId(r.applicationId); setViewStep(null) }} />
          </Box>
        ) : viewing === 0 && (
          <StepPage title="Profiling" hint="The application as it was encoded." actions={<Button onClick={close}>Close window</Button>}>
            {needDetail((x) => <Summary d={x} />)}
          </StepPage>
        )}
        {page}
      </Box>
    </Box>
  )
}
