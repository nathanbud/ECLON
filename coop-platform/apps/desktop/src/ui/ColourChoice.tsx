import { Box, ButtonBase, Tooltip, Typography, alpha } from '@mui/material'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ACCENTS, accentOf } from '../accents'
import { setDefaultTheme } from '../api'
import { useMe } from '../session'
import { RADIUS, useThemeMode } from '../theme'
import { notifyError } from './notices'

/**
 * The colour at the foot of the menu: a swatch per colour theme (accents.ts). The cooperative's default is marked; picking it follows the default (so a later change by an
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
    <Box sx={{ px: 1, pt: 1 }}>
      <Box role="radiogroup" aria-label="Colour" sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Typography variant="caption" color="text.secondary" sx={{ mr: 'auto' }}>Colour</Typography>
        {ACCENTS.map((a) => {
          const on = accent === a.id
          const name = `${a.label}${a.id === orgAccent ? ' (default)' : ''}`
          return (
            <Tooltip key={a.id} title={name} disableInteractive>
              <ButtonBase role="radio" aria-checked={on} aria-label={name} onClick={() => setPersonalAccent(a.id === orgAccent ? null : a.id)}
                sx={(t) => ({
                  width: 20, height: 20, borderRadius: '50%', bgcolor: resolved === 'dark' ? a.dark : a.light,
                  boxShadow: on ? `0 0 0 2px ${t.palette.background.paper}, 0 0 0 4px ${resolved === 'dark' ? a.dark : a.light}` : `inset 0 0 0 1px ${alpha('#000', 0.12)}`,
                  '&.Mui-focusVisible': { outline: `2px solid ${t.palette.text.primary}`, outlineOffset: 3 },
                })} />
            </Tooltip>
          )
        })}
      </Box>
      {me.admin && accent !== orgAccent && (
        <ButtonBase onClick={() => makeDefault.mutate()} disabled={makeDefault.isPending}
          sx={(t) => ({ mt: 0.75, px: 0.75, height: 24, borderRadius: `${RADIUS}px`, fontSize: 12, color: 'primary.main', '&:hover': { bgcolor: t.palette.action.hover },
            '&.Mui-focusVisible': { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: -1 } })}>
          Make {accentOf(accent).label} everyone&apos;s default
        </ButtonBase>
      )}
    </Box>
  )
}

