import { Typography } from '@mui/material'

/** A ledger account in a voucher line: its number, then its title from the chart in secondary text; a dash when the line has no account. */
export function AccountWithTitle({ account, title }: { account: string | null | undefined; title?: string | null }) {
  if (!account) return <>—</>
  return (
    <>
      <Typography component="span" variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{account}</Typography>
      {title && <Typography component="span" variant="body2" color="text.secondary"> · {title}</Typography>}
    </>
  )
}
