import { Box, Typography } from '@mui/material'
import { visuallyHidden } from '@mui/utils'
import { FiCheck, FiMinus } from 'react-icons/fi'

/** A setting shown while not editing: a tick or a dash with its label, and "allowed" or "not allowed" for screen readers. */
export function Allowed({ on, label }: { on: boolean; label: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
      <Box aria-hidden sx={{ display: 'flex', color: on ? 'success.main' : 'text.disabled', fontSize: 15 }}>{on ? <FiCheck /> : <FiMinus />}</Box>
      {/* Not allowed reads quieter in the secondary colour (5.7:1), not faded, so it stays readable. */}
      <Typography color={on ? 'text.primary' : 'text.secondary'}>{label}</Typography>
      <span style={visuallyHidden}>{on ? 'allowed' : 'not allowed'}</span>
    </Box>
  )
}
