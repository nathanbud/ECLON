import { Box, Typography } from '@mui/material'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { listUsers, type AdminUser } from './api'
import { announceUsersSaved, closeThisWindow, revealThisWindow } from './detachedWindow'
import TemporaryPasswordDialog from './TemporaryPasswordDialog'
import { useThisWindow } from './thisWindow'
import { LoadingBlock } from './ui/Loading'
import { notify } from './ui/notices'
import UserProfileDialog from './UserProfileDialog'

/**
 * A person's account (Settings > Users) in a window of its own, opened from the Users list: the same window as inside the app, its toolbar
 * (Account menu, Edit, Save, Cancel, colour, window buttons) serving as the title bar. Saving tells the main window, whose Users list refreshes.
 */
export default function UserWindow() {
  const username = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('u') ?? ''
  const qc = useQueryClient()
  const users = useQuery({ queryKey: ['users'], queryFn: listUsers, enabled: !!username })
  const user = users.data?.find((u) => u.username.toLowerCase() === username.toLowerCase()) ?? null
  const [target, setTarget] = useState<AdminUser | null>(null)
  const frame = useThisWindow()
  useEffect(() => { if (user || users.isError || !username) void revealThisWindow() }, [user, users.isError, username])
  useEffect(() => { document.title = `Account: ${username}` }, [username])

  const saved = (message: string) => { notify(message); announceUsersSaved() }
  if (!user) {
    return (
      <Box component="main" sx={{ p: 3 }}>
        {!username || (users.data && !user)
          ? <Typography role="alert">There is no account {username ? `“${username}”` : 'to show'} here. Close this window and open the person again from Settings &gt; Users.</Typography>
          : <LoadingBlock q={users} what="the account" />}
      </Box>
    )
  }
  return (
    <>
      <UserProfileDialog user={user} own={frame} onClose={() => { void closeThisWindow() }} onSetPassword={setTarget} onNotice={saved} />
      <TemporaryPasswordDialog user={target} onClose={() => setTarget(null)}
        onIssued={(u) => { saved(`Temporary password issued for ${u.username}`); void qc.invalidateQueries({ queryKey: ['users'] }); void qc.invalidateQueries({ queryKey: ['user-profile'] }) }} />
    </>
  )
}
