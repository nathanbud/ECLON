import { Box, Typography } from '@mui/material'
import { Alert } from './ui/Alert'
import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { getCapabilities, getMember } from './api'
import { displayName, memberNo } from './clients'
import { announceKycSaved } from './detachedWindow'
import { appBackground, glass } from './glass'
import { KycTab } from './profile/Kyc'

/**
 * One member's KYC record in a window of its own, opened from the teller's KYC sign so the record can be put right without leaving the teller window.
 * Saving here tells the main window, so the sign there refreshes. It asks the main window for the sign-in and closes when the main window signs out.
 */
export default function KycWindow() {
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const id = { branchCode: Number(q.get('b')), clientId: Number(q.get('c')) }
  const valid = Number.isInteger(id.branchCode) && Number.isInteger(id.clientId) && id.clientId > 0
  const member = useQuery({ queryKey: ['member', id], queryFn: () => getMember(id.branchCode, id.clientId), enabled: valid })
  const caps = useQuery({ queryKey: ['capabilities'], queryFn: getCapabilities, staleTime: 60_000 })
  const name = member.data ? displayName(member.data) : null
  useEffect(() => { document.title = name ? `KYC: ${name}` : 'KYC' }, [name])

  return (
    <Box component="main" sx={(t) => ({ minHeight: '100dvh', p: 2, display: 'flex', flexDirection: 'column', gap: 1.5, background: appBackground(t) })}>
      {!valid
        ? <Alert severity="error">This window was opened without a member. Close it and open KYC again from the teller window.</Alert>
        : (
          <>
            <Box>
              <Typography variant="h5" component="h1" noWrap>{name ?? '…'}</Typography>
              <Typography variant="body2" color="text.secondary">Member no. {memberNo(id)} · KYC record</Typography>
            </Box>
            <Box sx={(t) => ({ flex: 1, minHeight: 0, overflow: 'auto', p: 1.5, ...glass(t) })}>
              <KycTab id={id} canImages={!!caps.data?.images} onSaved={announceKycSaved} />
            </Box>
          </>
        )}
    </Box>
  )
}
