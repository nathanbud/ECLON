import { Box, ButtonBase, Typography, alpha } from '@mui/material'
import { Fragment } from 'react'
import { FiCheck } from 'react-icons/fi'

export type StepState = 'done' | 'attention' | 'open' | 'locked'
export interface Step<K extends string> {
  key: K
  label: string
  /** One short line under the label: what it holds, or what is still missing. */
  detail: string
  /** done: complete; attention: reachable but something needed is missing; open: reachable, nothing to flag; locked: not reachable yet. */
  state: StepState
}

/**
 * The steps of setting up something that takes more than one screen, drawn the way Apple's setup assistants draw them: a numbered circle per step joined
 * by a hairline, the current one ringed in the accent colour, a finished one a solid accent circle with a tick, one that still needs something an amber ring
 * with what is missing written under it, and one not reachable yet grey. Each reachable step is a button that opens it.
 */
export function SetupSteps<K extends string>({ steps, current, onSelect, label }: { steps: Step<K>[]; current: K; onSelect: (k: K) => void; label: string }) {
  return (
    <Box component="ol" aria-label={label} sx={{ display: 'flex', alignItems: 'center', listStyle: 'none', m: 0, px: 2, py: 1.25, gap: 0.5 }}>
      {steps.map((s, i) => {
        const here = s.key === current
        const prevDone = i > 0 && steps[i - 1].state === 'done'
        return (
          <Fragment key={s.key}>
            {i > 0 && (
              <Box component="li" aria-hidden sx={(t) => ({
                flex: 1, minWidth: 16, height: '1px', mx: 0.5, bgcolor: prevDone ? alpha(t.palette.primary.main, 0.5) : t.palette.divider, transition: 'background-color 200ms ease',
              })} />
            )}
            <Box component="li" sx={{ flex: 'none' }}>
              <ButtonBase
                disabled={s.state === 'locked'} onClick={() => onSelect(s.key)} aria-current={here ? 'step' : undefined}
                aria-label={`Step ${i + 1}, ${s.label}: ${s.detail}`}
                sx={(t) => ({
                  display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.5, borderRadius: '8px', textAlign: 'left',
                  transition: 'background-color 160ms ease',
                  '&:hover': { bgcolor: here ? 'transparent' : t.palette.action.hover },
                  '&.Mui-focusVisible': { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: 1 },
                })}
              >
                <StepMark n={i + 1} state={s.state} here={here} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography component="span" sx={{ display: 'block', fontSize: 13, lineHeight: 1.25, fontWeight: here ? 600 : 500, color: s.state === 'locked' ? 'text.disabled' : 'text.primary', whiteSpace: 'nowrap' }}>
                    {s.label}
                  </Typography>
                  <Typography component="span" sx={{ display: 'block', fontSize: 11, lineHeight: 1.3, whiteSpace: 'nowrap', color: s.state === 'attention' ? 'warning.main' : 'text.secondary' }}>
                    {s.detail}
                  </Typography>
                </Box>
              </ButtonBase>
            </Box>
          </Fragment>
        )
      })}
    </Box>
  )
}

function StepMark({ n, state, here }: { n: number; state: StepState; here: boolean }) {
  return (
    <Box aria-hidden sx={(t) => {
      const accent = t.palette.primary.main
      const warn = t.palette.warning.main
      const base = { width: 22, height: 22, flex: 'none', borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 600, transition: 'all 200ms ease' }
      if (state === 'done') return { ...base, bgcolor: accent, color: t.palette.primary.contrastText, boxShadow: here ? `0 0 0 3px ${alpha(accent, 0.22)}` : 'none' }
      if (state === 'attention') return { ...base, border: `1.5px solid ${warn}`, color: warn, bgcolor: alpha(warn, 0.08), boxShadow: here ? `0 0 0 3px ${alpha(warn, 0.18)}` : 'none' }
      if (here) return { ...base, border: `1.5px solid ${accent}`, color: accent, bgcolor: alpha(accent, 0.1), boxShadow: `0 0 0 3px ${alpha(accent, 0.16)}` }
      return { ...base, border: `1.5px solid ${t.palette.divider}`, color: state === 'locked' ? t.palette.text.disabled : t.palette.text.secondary }
    }}>
      {state === 'done' ? <FiCheck size={13} strokeWidth={3} /> : n}
    </Box>
  )
}
