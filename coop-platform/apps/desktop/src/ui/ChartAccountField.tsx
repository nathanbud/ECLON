import { Autocomplete, Box, TextField, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { getChart, type ChartAccount } from '../api'
import { isListKey } from './listKey'

/**
 * A chart account chosen from the list instead of typed: the accounts that take postings and are switched on, of one kind when {@code kind} is given
 * (1 assets, 2 liabilities, 3 equity, 4 revenues, 5 expenses). Type part of the number or the name to narrow it; F2 (or clicking it) shows the list.
 */
export function ChartAccountField({ value, onChange, label, kind, autoFocus, width = 320 }: {
  value: string; onChange: (code: string) => void; label: string; kind?: number | null; autoFocus?: boolean; width?: number
}) {
  const chart = useQuery({ queryKey: ['chart'], queryFn: getChart, staleTime: 300_000 })
  const options = useMemo(() => (chart.data ?? []).filter((a) => !a.summary && !a.disabled && (kind == null || a.type === kind)), [chart.data, kind])
  const chosen = options.find((a) => a.code === value) ?? chart.data?.find((a) => a.code === value) ?? null
  const [open, setOpen] = useState(false)
  return (
    <Autocomplete<ChartAccount>
      size="small" options={options} value={chosen} open={open} onOpen={() => setOpen(true)} onClose={() => setOpen(false)} openOnFocus autoHighlight autoSelect loading={chart.isLoading}
      getOptionLabel={(a) => `${a.code} ${a.name ?? ''}`} isOptionEqualToValue={(a, b) => a.code === b.code}
      filterOptions={(all, { inputValue }) => {
        const q = inputValue.trim().toLowerCase()
        return q === '' ? all : all.filter((a) => a.code.startsWith(q) || (a.name ?? '').toLowerCase().includes(q) || `${a.code} ${a.name ?? ''}`.toLowerCase() === q)
      }}
      onChange={(_, a) => onChange(a?.code ?? '')}
      noOptionsText={chart.isLoading ? 'Loading the chart of accounts…' : 'No account of this kind matches'}
      renderOption={(props, a) => {
        const { key, ...rest } = props as typeof props & { key: string }
        return (
          <Box component="li" key={key} {...rest} sx={{ display: 'flex', gap: 1.5 }}>
            <Typography variant="subtitle2" component="span" sx={{ fontVariantNumeric: 'tabular-nums' }}>{a.code}</Typography>
            <Typography component="span" noWrap color="text.secondary">{a.name}</Typography>
          </Box>
        )
      }}
      renderInput={(p) => (
        <TextField {...p} autoFocus={autoFocus} label={label} placeholder="Number or name · F2 for the list"
          onKeyDown={(e) => { if (isListKey(e)) { e.preventDefault(); setOpen(true) } }} />
      )}
      sx={{ width }} slotProps={{ popper: { style: { minWidth: 360 } } }}
    />
  )
}
