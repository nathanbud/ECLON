import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { getAppearance } from '../api'
import { isAccent } from '../accents'
import { useThemeMode } from '../theme'

/**
 * Keeps the colour theme in step: reads the cooperative's default from the server (also on the sign-in screen, before anyone signs in) and, once someone is
 * signed in, their own choice on this computer. `user` is null on the sign-in screen.
 */
export function useAppearance(user: string | null) {
  const { setOrgAccent, setAccentUser } = useThemeMode()
  const q = useQuery({ queryKey: ['appearance'], queryFn: getAppearance, staleTime: 60_000, retry: false })
  const theme = q.data?.defaultTheme
  useEffect(() => { if (isAccent(theme)) setOrgAccent(theme) }, [theme, setOrgAccent])
  useEffect(() => { setAccentUser(user) }, [user, setAccentUser])
}
