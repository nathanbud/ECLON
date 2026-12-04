import { Button, type ButtonProps } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { getFoSetup } from '../api'
import { heldBack } from '../tellerRights'
import { Explained } from './Explained'

/**
 * A teller button that posts as one transaction type: disabled, with a one-line reason on hover and focus, when the account lacks what it needs
 * (front office access, a department, New on the type, a cash drawer; see {@link heldBack}). It reads the rights the teller window loaded when it opened; the server still checks on posting.
 */
export function RightButton({ code, cash = true, disabled, ...props }: ButtonProps & { code: number; cash?: boolean }) {
  const { data: setup } = useQuery({ queryKey: ['fo-setup'], queryFn: getFoSetup, staleTime: 5 * 60_000 })
  const id = useId()
  // what the account lacks is said in full only in the notice at the top of the window; here a line pointing there
  const why = heldBack(setup, code, cash)
  return (
    <Explained id={id} why={why}>
      <Button {...props} disabled={disabled || !!why} aria-describedby={why ? id : props['aria-describedby']} />
    </Explained>
  )
}
