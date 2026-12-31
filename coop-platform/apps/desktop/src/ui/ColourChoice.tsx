import { Box, ButtonBase, Tooltip, alpha } from '@mui/material'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FiCheck } from 'react-icons/fi'
import { ACCENTS, accentOf } from '../accents'
import { setDefaultTheme } from '../api'
import { useMe } from '../session'
import { RADIUS, useThemeMode } from '../theme'
import { radioKeys } from './radioKeys'
import { notifyError } from './notices'

/**
 * The colour in the account menu (Appearance): a swatch per colour theme (accents.ts). The cooperative's default is marked; picking it follows the default (so a later change by an
 * administrator reaches this person too), picking another keeps it for this person on this computer. An administrator can make the colour in use everyone's default.
 */
export function ColourChoice() {
  const { resolved, accent, orgAccent, setPersonalAccent, setOrgAccent } = useThemeMode()
  const me = useMe()
  const qc = useQueryClient()
  const makeDefault = useMutation({
    mutationFn: () => setDefaultTheme(accent),
    onSuccess: (a) => { setOrgAccent(accent); setPersonalAccent(null); qc.setQueryData(['appearance'], a) },
    onError: notifyError,
    meta: { done: `${accentOf(accent).label} is now everyone's default colour.` },
  })
  return (
    <>
      <Box role="radiogroup" aria-label="Colour" onKeyDown={radioKeys} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 0.5 }}>
        {ACCENTS.map((a) => {
          const on = accent === a.id
          const name = `${a.label}${a.id === orgAccent ? ' (default)' : ''}`
          return (
            <Tooltip key={a.id} title={name} placement="top" disableInteractive>
              <ButtonBase role="radio" aria-checked={on} tabIndex={on ? 0 : -1} aria-label={name} onClick={() => setPersonalAccent(a.id === orgAccent ? null : a.id)}
                sx={(t) => ({
                  width: 24, height: 24, borderRadius: '50%', fontSize: 13, color: 'primary.contrastText', bgcolor: resolved === 'dark' ? a.dark : a.light,
                  boxShadow: on ? `0 0 0 2px ${t.palette.background.paper}, 0 0 0 4px ${resolved === 'dark' ? a.dark : a.light}` : `inset 0 0 0 1px ${alpha('#000', 0.12)}`,
                  '&.Mui-focusVisible': { outline: `2px solid ${t.palette.text.primary}`, outlineOffset: 5 },
                })}>{on && <FiCheck aria-hidden />}</ButtonBase>
            </Tooltip>
          )
        })}
      </Box>
      {me.admin && accent !== orgAccent && (
        <ButtonBase onClick={() => makeDefault.mutate()} disabled={makeDefault.isPending}
          sx={(t) => ({ gridColumn: 2, justifySelf: 'start', px: 0.75, height: 24, borderRadius: `${RADIUS}px`, typography: 'body2', color: 'primary.main', '&:hover': { bgcolor: t.palette.action.hover },
            '&.Mui-focusVisible': { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: -1 } })}>
          Make {accentOf(accent).label} everyone&apos;s default
        </ButtonBase>
      )}
    </>
  )
}

