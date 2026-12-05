import { Box, Button, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { getTellerLimits, setTellerLimits, type TellerLimitsPolicy } from './api'
import { Hinted, PageTitle, ReasonDialog } from './appleUi'
import { appBackground, glass } from './glass'
import MoneyField from './MoneyField'
import { useMe } from './session'
import { LoadingBlock } from './ui/Loading'

type Field = keyof TellerLimitsPolicy
const PAY_OUT: [Field, string, string][] = [
  ['teller', 'Teller', 'What a teller may pay out in one withdrawal without a supervisor.'],
  ['headCashier', 'Head cashier', 'What a head cashier may pay out alone.'],
  ['manager', 'Manager', 'What a manager or an administrator may pay out alone.'],
]
const ALLOWS: [Field, string, string][] = [
  ['headCashierAllows', 'A head cashier may allow up to', 'Above this, the request goes to a manager. Leave it empty for no ceiling.'],
  ['managerAllows', 'A manager may allow up to', 'Leave it empty for no ceiling (the usual choice: someone must be able to allow the largest withdrawal).'],
]

const text = (v: number | null | undefined) => (v == null ? '' : String(v))
const num = (v: string) => (v.trim() === '' ? null : Number(v))

/**
 * Settings > Front Office > Teller Limits: the cooperative's own pay-out limits per kind of person and the approval ceilings of supervisors. A person's own
 * Max withdrawal in Settings > Users still wins when it is set. Administrators change them with a reason; every change is in the audit log.
 */
export default function TellerLimitsPage() {
  const me = useMe()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['teller-limits'], queryFn: getTellerLimits })
  const [form, setForm] = useState<Record<Field, string> | null>(null)
  const [asking, setAsking] = useState(false)
  const current = q.data
  const values = form ?? (current ? { teller: text(current.teller), headCashier: text(current.headCashier), manager: text(current.manager), headCashierAllows: text(current.headCashierAllows), managerAllows: text(current.managerAllows) } : null)
  const save = useMutation({
    mutationFn: (reason: string) => setTellerLimits({
      teller: Number(values!.teller), headCashier: Number(values!.headCashier), manager: Number(values!.manager),
      headCashierAllows: num(values!.headCashierAllows), managerAllows: num(values!.managerAllows),
    }, reason),
    onSuccess: () => { setAsking(false); setForm(null); void qc.invalidateQueries({ queryKey: ['teller-limits'] }) },
    meta: { done: 'Teller limits saved and recorded in the audit log.' },
  })
  const changed = !!form
  const field = ([key, label, tip]: [Field, string, string]) => (
    <Hinted key={key} tip={tip}>
      <MoneyField label={label} value={values?.[key] ?? ''} disabled={!me.admin} onValueChange={(v) => setForm({ ...values!, [key]: v })} fullWidth />
    </Hinted>
  )
  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 760, mx: 'auto' }}>
        <PageTitle title="Teller Limits">
          How much each kind of person may pay out without a supervisor, and how much a supervisor may allow. A person&apos;s own Max withdrawal (Settings &gt; Users) wins when it is set. The amounts first shown are placeholders: set your cooperative&apos;s own.
        </PageTitle>
        {!values
          ? <LoadingBlock q={q} what="the teller limits" />
          : (
            <>
              <Box component="section" aria-labelledby="payout-h" sx={(t) => ({ p: 2, mb: 2, ...glass(t) })}>
                <Typography id="payout-h" variant="overline" component="h2" color="text.secondary">Pay out alone</Typography>
                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { sm: 'repeat(3, minmax(0, 1fr))' }, mt: 1 }}>{PAY_OUT.map(field)}</Box>
              </Box>
              <Box component="section" aria-labelledby="allow-h" sx={(t) => ({ p: 2, mb: 2, ...glass(t) })}>
                <Typography id="allow-h" variant="overline" component="h2" color="text.secondary">Supervisors may allow</Typography>
                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { sm: 'repeat(2, minmax(0, 1fr))' }, mt: 1 }}>{ALLOWS.map(field)}</Box>
              </Box>
              {me.admin
                ? (
                  <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                    <Button disabled={!changed} onClick={() => setForm(null)}>Undo changes</Button>
                    <Button variant="contained" disabled={!changed} onClick={() => setAsking(true)}>Save</Button>
                  </Box>
                )
                : <Typography color="text.secondary">Only an administrator can change these.</Typography>}
            </>
          )}
        <ReasonDialog
          open={asking} title="Save the teller limits?" intro="The new limits apply to the next withdrawal at every window. Say why they change." confirm="Save"
          busy={save.isPending} error={save.error ? (save.error as Error).message : null} onCancel={() => setAsking(false)} onConfirm={(reason) => save.mutate(reason)}
        />
      </Box>
    </Box>
  )
}
