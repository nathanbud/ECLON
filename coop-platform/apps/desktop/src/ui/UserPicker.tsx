import { Autocomplete, Box, TextField, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { listReportPeople } from '../api'
import { isListKey } from './listKey'

/** A system user's sign-in name: typed, or chosen from the list of users (F2 or Alt+Down opens it, as in the account boxes). */
export function UserPicker({ label, value, onChange, width = 260 }: { label: string; value: string; onChange: (v: string) => void; width?: number }) {
  const [open, setOpen] = useState(false)
  const people = useQuery({ queryKey: ['report-people'], queryFn: listReportPeople, staleTime: 60_000 })
  return (
    <Autocomplete freeSolo size="small" open={open} onOpen={() => setOpen(true)} onClose={() => setOpen(false)} loading={people.isLoading}
      options={(people.data ?? []).map((p) => p.username)} inputValue={value} onInputChange={(_, v) => onChange(v)}
      filterOptions={(opts, s) => { const w = s.inputValue.trim().toLowerCase(); const name = (u: string) => people.data?.find((p) => p.username === u)?.name ?? ''
        return w ? opts.filter((u) => `${u} ${name(u)}`.toLowerCase().includes(w)) : opts }}
      renderOption={(props, u) => {
        const { key, ...rest } = props as typeof props & { key: string }
        return <Box component="li" key={key} {...rest}><Typography>{u}</Typography><Typography variant="body2" color="text.secondary" sx={{ ml: 1 }}>{people.data?.find((p) => p.username === u)?.name}</Typography></Box>
      }}
      renderInput={(params) => <TextField {...params} label={label} placeholder="F2 for the list"
        onKeyDown={(e) => { if (isListKey(e)) { e.preventDefault(); setOpen(true) } }} />}
      sx={{ width }} />
  )
}
