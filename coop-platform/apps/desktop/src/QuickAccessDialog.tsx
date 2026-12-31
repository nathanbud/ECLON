import { Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Typography } from '@mui/material'
import { byDomain } from './nav/screens'
import { useMe } from './session'
import { QUICK_MAX, useQuickAccess } from './ui/quickAccess'

/** Choosing the screens on the home page's Quick Access. Each tick applies at once, like the choices beside it in the account menu. */
export default function QuickAccessDialog({ onClose }: { onClose: () => void }) {
  const me = useMe()
  const { screens, own, save } = useQuickAccess(me)
  const ids = screens.map((s) => s.id)
  const full = ids.length >= QUICK_MAX
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth aria-labelledby="quick-title" aria-describedby="quick-note">
      <DialogTitle id="quick-title">Choose Quick Access</DialogTitle>
      <DialogContent dividers>
        <Typography id="quick-note" color="text.secondary" sx={{ mb: 1.5 }}>
          Up to {QUICK_MAX} screens, shown in the order you tick them. Tiles you leave out stay under Applications.
        </Typography>
        {byDomain(me, (s) => s.id !== 'waiting').map((g) => (
          <Box key={g.id} role="group" aria-label={g.label} sx={{ mb: 1.5 }}>
            <Typography variant="overline" component="h3" color="text.secondary">{g.label}</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', columnGap: 2 }}>
              {g.screens.map((s) => {
                const on = ids.includes(s.id)
                return (
                  <FormControlLabel key={s.id} disabled={full && !on} title={s.note} label={s.label}
                    control={<Checkbox size="small" checked={on} onChange={() => save(on ? ids.filter((x) => x !== s.id) : [...ids, s.id])} />} />
                )
              })}
            </Box>
          </Box>
        ))}
      </DialogContent>
      <DialogActions>
        <Typography role="status" color="text.secondary" sx={{ mr: 'auto', pl: 1 }}>{ids.length} of {QUICK_MAX} chosen{full && '. Untick one to choose another.'}</Typography>
        <Button disabled={!own} onClick={() => save(null)}>Use the usual ones</Button>
        <Button variant="contained" onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  )
}
