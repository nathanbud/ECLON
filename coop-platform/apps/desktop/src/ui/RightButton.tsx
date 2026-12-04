import { Button, type ButtonProps } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { getFoSetup } from '../api'
import { mayCreate, rightNeeded } from '../tellerRights'
import { Explained } from './Explained'

/**
 * A teller button that posts as one transaction type: disabled, with the reason on hover and focus, when the person may not create that type
 * (New not ticked) or has no cash drawer. It reads the rights the teller window loaded when it opened; the server still checks on posting.
 */
export function RightButton({ code, cash = true, disabled, ...props }: ButtonProps & { code: number; cash?: boolean }) {
  const { data: setup } = useQuery({ queryKey: ['fo-setup'], queryFn: getFoSetup, staleTime: 5 * 60_000 })
  const id = useId()
  const why = !mayCreate(setup, code) ? rightNeeded(setup, code) : cash && setup?.drawerProblem ? setup.drawerProblem : ''
  return (
    <Explained id={id} why={why}>
      <Button {...props} disabled={disabled || !!why} aria-describedby={why ? id : props['aria-describedby']} />
    </Explained>
  )
}
