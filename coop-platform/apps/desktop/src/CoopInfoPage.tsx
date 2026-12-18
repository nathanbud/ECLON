import { Box, Button, Stack, TextField } from '@mui/material'
import { Alert } from './ui/Alert'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { getBranding, setCoopInfo } from './api'
import { appBackground, glass } from './glass'
import { useLeaveGuard } from './leaveGuard'
import { useMe } from './session'
import { notifyError, notify } from './ui/notices'
import { ScreenTitle } from './appleUi'

const ADDRESS_MAX = 200
const TIN_MAX = 20
const CDA_MAX = 40

/** Settings > Organization > Coop Information (SUPERADMIN only): the cooperative's address, TIN and CDA Registration No., shown under its name on the sign-in screen. */
export default function CoopInfoPage() {
  const me = useMe()
  const qc = useQueryClient()
  const superadmin = me.roles.some((r) => r.replace('ROLE_', '') === 'SUPERADMIN')
  const saved = useQuery({ queryKey: ['branding'], queryFn: getBranding })
  const [address, setAddress] = useState('')
  const [tin, setTin] = useState('')
  const [cda, setCda] = useState('')
  const [loaded, setLoaded] = useState(false)

  const reset = () => { setAddress(saved.data?.address ?? ''); setTin(saved.data?.tin ?? ''); setCda(saved.data?.cdaRegNo ?? '') }
  useEffect(() => {
    if (saved.data && !loaded) { reset(); setLoaded(true) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved.data, loaded])

  const changed = !!saved.data && (address.trim() !== (saved.data.address ?? '') || tin.trim() !== (saved.data.tin ?? '') || cda.trim() !== (saved.data.cdaRegNo ?? ''))
  useLeaveGuard(changed ? 'The Coop Information has changes that are not saved.' : null)

  const save = useMutation({
    mutationFn: () => setCoopInfo(address, tin, cda),
    onSuccess: (b) => { qc.setQueryData(['branding'], b); notify('Saved. The sign-in screen shows the new details.') },
    onError: (e) => notifyError((e as Error).message),
  })

  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 640, mx: 'auto' }}>
        <ScreenTitle title="Coop Information" sx={{ mb: 2 }}>
          The cooperative’s address, TIN and CDA Registration No. They are shown under its name on the sign-in screen.
        </ScreenTitle>
        {!superadmin && <Alert severity="info" sx={{ mb: 2 }}>Only a SUPERADMIN can change this.</Alert>}
        {saved.isError && <Alert severity="error" sx={{ mb: 2 }}>The current details could not be read.</Alert>}
        <Box sx={(t) => ({ p: 2.5, ...glass(t) })}>
          <Stack spacing={2.5}>
            <TextField label="Address" value={address} onChange={(e) => setAddress(e.target.value)} fullWidth multiline minRows={2} disabled={!superadmin}
              helperText={`${address.trim().length}/${ADDRESS_MAX}. Optional.`} slotProps={{ htmlInput: { maxLength: ADDRESS_MAX } }} />
            <TextField label="TIN" value={tin} onChange={(e) => setTin(e.target.value)} fullWidth disabled={!superadmin} placeholder="123-456-789-000"
              helperText="Digits and dashes. Optional." slotProps={{ htmlInput: { maxLength: TIN_MAX, inputMode: 'numeric' } }} />
            <TextField label="CDA Registration No." value={cda} onChange={(e) => setCda(e.target.value)} fullWidth disabled={!superadmin}
              helperText="Optional." slotProps={{ htmlInput: { maxLength: CDA_MAX } }} />
            <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
              <Button variant="contained" disabled={!superadmin || !changed || save.isPending} onClick={() => save.mutate()}>Save</Button>
              {changed && <Button color="inherit" disabled={save.isPending} onClick={reset}>Undo</Button>}
            </Box>
          </Stack>
        </Box>
      </Box>
    </Box>
  )
}
