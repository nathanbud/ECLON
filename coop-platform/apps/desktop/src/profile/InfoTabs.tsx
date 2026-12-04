import { HISTORY_PAGE, getMemberBilling, getMemberDetails, getMemberHistory, getMemberTemplate, type DetailField, type DetailSection, type Lookups, type Member } from '../api'
import { Fragment, useEffect, useRef, useState } from 'react'
import { EmptyState, Field, Section, SelectField, TableCard } from './fields'
import { Box, Button, MenuItem, Table, TextField, TableBody, TableCell, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { Alert } from '../ui/Alert'
import { memberNo, statusOf, type Id } from '../clients'
import { fmtDate, formatField, when, yearsSince } from './format'
import { fieldSx, useBound, useEdit } from './editing'
import { PhAddressFields, StreetField } from './PhAddress'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { FiInfo } from 'react-icons/fi'
import { isOfficeField, useOfficesVisible } from '../ui/offices'
import { Loading } from '../ui/Loading'
import { PhoneAndOnline } from './AdditionalContacts'

const PHONE_AND_ONLINE = 'Phone and online'

/**
 * The address, laid out as it is written on an envelope, one line each: house, unit, block and lot number beside the street name; subdivision, village or building; barangay;
 * city or municipality beside the postal code; province. The same lines serve the present and the provincial address. Living-here-since, residence type and mailing address
 * belong to the present address and follow below.
 */
function AddressSection({ m, lk }: { m: Member; lk?: Lookups }) {
  const [which, setWhich] = useState<'present' | 'provincial'>('present')
  const { editing, draft } = useEdit()
  const present = which === 'present'
  const a = present
    ? { house: m.houseNo, street: m.street, subdivision: m.subdivision, barangay: m.barangay, city: m.city, zip: m.zipCode, province: m.province }
    : { house: m.provHouseNo, street: m.provStreet, subdivision: m.provSubdivision, barangay: m.provBarangay, city: m.provCity, zip: m.provZipCode, province: m.provProvince }
  const col = (res: string, prov: string) => (present ? res : prov)
  const placeCols = { province: col('ResAddProvince', 'ProvAddProvince'), city: col('ResAddCity', 'ProvAddCity'), barangay: col('ResAddBarangay', 'ProvAddBarangay') }
  // The fields on a row start out the same width. A field changes size only when what is written in it no longer fits its own box: then it takes a larger share of the
  // room the row has left, and the others give way a little, never below their minimum. Short text changes nothing, however it is typed. A field wraps onto a new line
  // only when even the minimums do not fit.
  const rowRef = useRef<HTMLDivElement>(null)
  const [rowWidth, setRowWidth] = useState(0)
  useEffect(() => {
    const el = rowRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(() => setRowWidth(el.clientWidth))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const GAP = 16
  const POSTAL = 110
  const MIN = 160
  /** How many characters fit in one of the three equal boxes of a row (about 7.3px a character at 14px, less the box's padding); 28 until the row is measured. */
  const fits = (others: number) => (rowWidth > 0 ? Math.max(8, Math.floor(((rowWidth - others - 2 * GAP) / 3 - 32) / 7.3)) : 28)
  const text = (col: string | undefined, stored: string | null | undefined) => (col && draft[col] !== undefined ? draft[col] : stored ?? '')
  const cell = (value: string, others = 0) => ({ flex: `${1 + Math.max(0, value.length - fits(others)) / 2} 1 ${MIN}px`, minWidth: MIN })
  const rowSx = { gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', gap: '12px 16px' } as const
  const c = {
    house: col('ResAddHouseNo', 'ProvAddHouseNo'), street: col('ResAddStreet', 'ProvAddStreet'), sub: col('ResAddSubdivision', 'ProvAddSubdivision'),
    zip: col('ResAddZipCode', 'ProvAddZipCode'),
  }
  return (
    <Section
      title="Address"
      action={
        <ToggleButtonGroup size="small" exclusive value={which} onChange={(_, v) => v && setWhich(v)} aria-label="Address type"
          sx={{ '& .MuiToggleButton-root': { py: 0.25, px: 1.25, fontSize: 12, textTransform: 'none' } }}>
          <ToggleButton value="present">Present</ToggleButton>
          <ToggleButton value="provincial">Provincial</ToggleButton>
        </ToggleButtonGroup>
      }
    >
      <Box sx={rowSx} ref={rowRef}>
        <Box sx={cell(text(c.house, a.house))}><Field label="House / Unit / Block & Lot Number" value={a.house} col={c.house} /></Box>
        <Box sx={cell(text(c.street, a.street))}>
          {editing
            ? <StreetField label="Street Name" col={c.street} stored={a.street} place={{ cols: placeCols, stored: { province: a.province, city: a.city, barangay: a.barangay } }} />
            : <Field label="Street Name" value={a.street} col={c.street} />}
        </Box>
        <Box sx={cell(text(c.sub, a.subdivision))}><Field label="Subdivision / Village / Building Name" value={a.subdivision} col={c.sub} /></Box>
      </Box>
      <Box sx={rowSx}>
        {editing ? (
          <PhAddressFields cols={placeCols} stored={{ province: a.province, city: a.city, barangay: a.barangay }}>
            {({ province, city, barangay }) => (
              <>
                <Box sx={cell(text(placeCols.barangay, a.barangay), POSTAL + GAP)}>{barangay}</Box>
                <Box sx={cell(text(placeCols.city, a.city), POSTAL + GAP)}>{city}</Box>
                <Box sx={cell(text(placeCols.province, a.province), POSTAL + GAP)}>{province}</Box>
              </>
            )}
          </PhAddressFields>
        ) : (
          <>
            <Box sx={cell(text(placeCols.barangay, a.barangay), POSTAL + GAP)}><Field label="Barangay" value={a.barangay} col={placeCols.barangay} /></Box>
            <Box sx={cell(text(placeCols.city, a.city), POSTAL + GAP)}><Field label="City or Municipality" value={a.city} col={placeCols.city} /></Box>
            <Box sx={cell(text(placeCols.province, a.province), POSTAL + GAP)}><Field label="Province" value={a.province} col={placeCols.province} /></Box>
          </>
        )}
        <Box sx={{ flex: `0 0 ${POSTAL}px`, minWidth: POSTAL }}><Field label="Postal Code" value={a.zip} col={c.zip} /></Box>
      </Box>
      {present && (
        <>
          <Field label="Living here since" value={m.residenceSince} col="ResSince" kind="year" />
          <SelectField label="Residence type" lookup="residenceType" code={m.residenceType} lk={lk} col="ResType" />
          <SelectField label="Mailing address" lookup="mailingAddress" code={m.mailingAddress} lk={lk} col="MailingAddress" />
        </>
      )}
    </Section>
  )
}

export function MembershipTab({ m, lk }: { m: Member; lk?: Lookups }) {
  const st = statusOf(m, lk)
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px', alignItems: 'start' }}>
      <Section title="Membership">
        <Field label="Member no." value={m.id.clientId === 0 ? 'Given on approval' : memberNo(m.id)} />
        <Field label="Status" value={m.id.clientId === 0 ? 'New' : st.label} />
        <Field label="Date opened" value={fmtDate(m.dateOpened)} />
        <Field label="Date closed" value={fmtDate(m.closedDate)} />
        <SelectField label="Membership type" lookup="clientType" code={m.clientType} lk={lk} col="ClientType" />
        <Field label="PMES date" value={fmtDate(m.pmesDate ?? null)} col="PMESDate" raw={m.pmesDate ?? null} kind="date" />
      </Section>
      <Section title="Classification">
        <SelectField label="Branch" lookup="department" code={m.department} lk={lk} col="ClientDEPT" />
      </Section>
    </Box>
  )
}

export function PersonalTab({ m, lk }: { m: Member; lk?: Lookups }) {
  const age = yearsSince(m.dateOfBirth)
  return (
    <Box>
      <Section title="Identity">
        {/* The four name fields always share one line (Suffix is the short one); the rest of the section flows under them. */}
        <Box sx={{ gridColumn: '1 / -1', display: 'grid', gap: '12px 16px', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 2fr) minmax(0, 2fr) minmax(0, 1fr)' }}>
          <Field label="Last name" value={m.lastName} col="LName" />
          <Field label="First name" value={m.firstName} col="FName" />
          <Field label="Middle name" value={m.middleName} col="MName" />
          <Field label="Suffix" value={m.suffix} col="SName" />
        </Box>
        <Field label="Date of birth" value={m.dateOfBirth ? `${fmtDate(m.dateOfBirth)}${age != null ? ` · ${age} yrs` : ''}` : null} col="DateOfBirth" raw={m.dateOfBirth} kind="date" />
        <SelectField label="Gender" lookup="gender" code={m.gender} lk={lk} col="Gender" />
        <SelectField label="Civil status" lookup="civilStatus" code={m.civilStatus} lk={lk} col="CivilStatus" />
      </Section>

      <Section title="Contact">
        <Field label="Mobile" value={m.cellNumber} col="CellNum" />
        <Field label="Email" value={m.email} col="EmailAddress" />
      </Section>

      <AddressSection m={m} lk={lk} />
    </Box>
  )
}

/** The IDs Government IDs always shows; the others show once they hold a number or are added from the list. */
const GOV_ID_ALWAYS = ['TINNum', 'GSISNum']

/** Digits typed in groups as far as they go (TIN 3-3-3-3, PhilSys 4-4-4-4), never more than the groups hold. */
const grouped = (typed: string, groups: number[]) => {
  let d = typed.replace(/\D/g, '').slice(0, groups.reduce((a, b) => a + b, 0))
  const parts: string[] = []
  for (const g of groups) { if (d === '') break; parts.push(d.slice(0, g)); d = d.slice(g) }
  return parts.join('-')
}

/** The ID numbers typed as digits with the hyphens written for the person: their groups, placeholder, and what a count of digits still lacks (null when complete). */
const ID_FORMATS: Record<string, { groups: number[]; placeholder: string; problem: (digits: number) => string | null }> = {
  // The TIN: 9 digits, or 12 with the 3-digit branch code (the server refuses anything else too, EditRules.tin).
  TINNum: {
    groups: [3, 3, 3, 3], placeholder: 'XXX-XXX-XXX',
    problem: (n) => (n === 0 || n === 9 || n === 12 ? null : n < 9 ? `Type all 9 digits, XXX-XXX-XXX (${9 - n} more).` : `The branch code has 3 digits, XXX-XXX-XXX-XXX (${12 - n} more), or remove it.`),
  },
  // PhilSys: the 16-digit PhilSys Card Number printed on the PhilID, not the confidential PSN (EditRules.philsys).
  PhilSysNum: {
    groups: [4, 4, 4, 4], placeholder: 'XXXX-XXXX-XXXX-XXXX',
    problem: (n) => (n === 0 || n === 16 ? null : `Type all 16 digits of the PhilSys Card Number, XXXX-XXXX-XXXX-XXXX (${16 - n} more).`),
  },
}

/**
 * An ID number with a fixed form (TIN, PhilSys): while editing it takes digits only and writes the hyphens itself, never more digits than the form holds, and
 * says what is missing. A number stored in another form shows as stored until it is changed.
 */
function IdNumberField({ f }: { f: DetailField }) {
  const fmt = ID_FORMATS[f.key]
  const { live, current, change } = useBound({ col: f.editable ? f.key : undefined, raw: f.value, kind: 'text' })
  const { draft } = useEdit()
  if (!live) return <Field label={f.label} value={formatField(f)} />
  const problem = draft[f.key] !== undefined ? fmt.problem(current.replace(/\D/g, '').length) : null
  const max = fmt.groups.reduce((a, b) => a + b, 0) + fmt.groups.length - 1
  return (
    <TextField label={f.label} value={current} placeholder={fmt.placeholder} fullWidth error={problem != null} helperText={problem ?? undefined}
      onChange={(e) => change(grouped(e.target.value, fmt.groups))}
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { inputMode: 'numeric', maxLength: max, 'aria-label': f.label } }}
      sx={fieldSx(true)} />
  )
}

/**
 * Contacts > Government IDs: TIN and GSIS always; any other ID only when the member has one. While editing, Add another ID lists the IDs not shown yet, and the one
 * chosen gets its field to type the number in (it goes through the usual approval with the rest of the edit).
 */
function GovernmentIds({ sec }: { sec: DetailSection }) {
  const { editing, draft } = useEdit()
  const [added, setAdded] = useState<string[]>([])
  const has = (f: DetailField) => (f.value != null && f.value !== '') || (draft[f.key] ?? '') !== ''
  const shown = sec.fields.filter((f) => GOV_ID_ALWAYS.includes(f.key) || has(f) || (editing && added.includes(f.key)))
  const more = editing ? sec.fields.filter((f) => f.editable && !shown.includes(f)) : []
  return (
    <Section title={sec.title}>
      {shown.map((f) => (
        <Box key={f.key} sx={{ minWidth: 0 }}>
          {ID_FORMATS[f.key] ? <IdNumberField f={f} /> : <Field label={f.label} value={formatField(f)} col={f.editable ? f.key : undefined} raw={f.value} kind={f.kind} />}
        </Box>
      ))}
      {more.length > 0 && (
        <TextField select label="Add another ID" value="" fullWidth slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
          onChange={(e) => setAdded((a) => [...a, e.target.value])}>
          <MenuItem value="" disabled>Choose an ID</MenuItem>
          {more.map((f) => <MenuItem key={f.key} value={f.key}>{f.label}</MenuItem>)}
        </TextField>
      )}
    </Section>
  )
}

/** One field of a details section: a choice list for a coded field, otherwise a text field; a long value takes the whole row. */
function DetailFieldBox({ f, lk }: { f: DetailField; lk?: Lookups }) {
  const v = formatField(f)
  const wide = f.label === 'Remarks' || (v?.length ?? 0) > 60
  return (
    <Box sx={{ gridColumn: wide ? '1 / -1' : undefined, minWidth: 0 }}>
      {f.lookup
        ? <SelectField label={f.label} lookup={f.lookup} code={f.code} lk={lk} col={f.editable ? f.key : undefined} />
        : <Field label={f.label} value={v} col={f.editable ? f.key : undefined} raw={f.value} kind={f.kind} />}
    </Box>
  )
}

/** The sections of Business / Employment that the toggle shows, by side: the details, then each part under its own heading (Salary, the address). */
const WORK_SIDES = { employment: ['Employment', 'Salary', 'Employer address'], business: ['Business', 'Business address'] } as const
const WORK_SECTIONS = new Set<string>([...WORK_SIDES.employment, ...WORK_SIDES.business])

/**
 * Business / Employment's main card: Employment (the employer, the job, pay, and the employer's address and phone) or Business (the member's own business
 * and its address and phone), switched like the address's Present | Provincial. It opens on Employment, or on Business when only a business is recorded.
 * Edits on either side are kept when switching; a side with nothing recorded says so outside edit mode.
 */
function WorkCard({ sections, lk }: { sections: DetailSection[]; lk?: Lookups }) {
  const { editing, draft } = useEdit()
  const filled = (side: keyof typeof WORK_SIDES) => sections.some((s) => (WORK_SIDES[side] as readonly string[]).includes(s.title)
    && s.fields.some((f) => f.value != null || (draft[f.key] ?? '') !== ''))
  const [which, setWhich] = useState<keyof typeof WORK_SIDES>(() => (!filled('employment') && filled('business') ? 'business' : 'employment'))
  const [main, ...parts] = WORK_SIDES[which].map((t) => sections.find((s) => s.title === t))
  const empty = !editing && !filled(which)
  return (
    <Section
      title={which === 'employment' ? 'Employment' : 'Business'}
      action={
        <ToggleButtonGroup size="small" exclusive value={which} onChange={(_, v) => v && setWhich(v)} aria-label="Employment or business"
          sx={{ '& .MuiToggleButton-root': { py: 0.25, px: 1.25, fontSize: 12, textTransform: 'none' } }}>
          <ToggleButton value="employment">Employment</ToggleButton>
          <ToggleButton value="business">Business</ToggleButton>
        </ToggleButtonGroup>
      }
    >
      {empty ? (
        <Typography variant="body2" color="text.secondary" sx={{ gridColumn: '1 / -1' }}>
          {which === 'employment' ? 'No employment is recorded for this member.' : 'No business of the member is recorded.'}
        </Typography>
      ) : (
        <>
          {main?.fields.map((f) => <DetailFieldBox key={f.key} f={f} lk={lk} />)}
          {parts.map((part) => part && (
            <Fragment key={part.title}>
              <Typography variant="overline" color="text.secondary" sx={{ gridColumn: '1 / -1', lineHeight: 1.6, mt: 0.5 }}>{part.title}</Typography>
              {part.fields.map((f) => <DetailFieldBox key={f.key} f={f} lk={lk} />)}
            </Fragment>
          ))}
        </>
      )}
    </Section>
  )
}

/** A tab made of labelled sections, read from the details endpoint. Sections with nothing recorded are left out. */
export function DetailsTab({ id, tab, title, lk }: { id: Id; tab: string; title: string; lk?: Lookups }) {
  const { editing } = useEdit()
  // The Office field shows only to those a super administrator lets see offices (ui/offices.ts).
  const hideOffice = !useOfficesVisible()
  const { data, error, isLoading } = useQuery({
    queryKey: ['member-details', id],
    queryFn: () => (id.clientId === 0 ? getMemberTemplate() : getMemberDetails(id.branchCode, id.clientId)),
    staleTime: 60_000,
  })
  if (error) return <Alert severity="error">{(error as Error).message}</Alert>
  if (isLoading) return <Loading what="the details" />
  // While editing, empty fields are shown too so a value can be added where there is none yet.
  const sections = (data?.[tab] ?? [])
    .map((s) => (hideOffice ? { ...s, fields: s.fields.filter((f) => !isOfficeField(f)) } : s))
    // Phone and online always shows, since its + adds a contact even when the member has none on the profile.
    .filter((s) => s.fields.length > 0 && (editing || (tab === 'contacts' && s.title === PHONE_AND_ONLINE) || s.fields.some((f) => f.value != null)))
  const hasWork = tab === 'business' && (data?.[tab] ?? []).some((s) => WORK_SECTIONS.has(s.title) && (editing || s.fields.some((f) => f.value != null)))
  if (sections.length === 0 && !hasWork) {
    return <EmptyState icon={<FiInfo />} title="Nothing recorded" hint={`There is no ${title.toLowerCase()} information for this member.`} />
  }
  const card = (sec: (typeof sections)[number]) => tab === 'contacts' && sec.title === 'Government IDs' ? <GovernmentIds key={sec.title} sec={sec} />
    : tab === 'contacts' && sec.title === PHONE_AND_ONLINE ? <PhoneAndOnline key={sec.title} id={id} sec={sec} /> : (
    <Section key={sec.title} title={sec.title}>
      {sec.fields.map((f) => <DetailFieldBox key={f.label} f={f} lk={lk} />)}
    </Section>
  )
  // Business / Employment: one card with an Employment | Business toggle (like the address's Present | Provincial).
  if (tab === 'business') {
    const all = data?.[tab] ?? []
    const rest = sections.filter((s) => !WORK_SECTIONS.has(s.title))
    return (
      <Box>
        <WorkCard sections={all} lk={lk} />
        {rest.map(card)}
      </Box>
    )
  }
  // Every section is a full-width card, one under the other.
  return <Box>{sections.map(card)}</Box>
}

/** Who did what to this client, newest first, loaded a page at a time. */
export function HistoryTab({ id }: { id: Id }) {
  const q = useInfiniteQuery({
    queryKey: ['member-history', id],
    queryFn: ({ pageParam }) => getMemberHistory(id.branchCode, id.clientId, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length >= HISTORY_PAGE ? pages.length : undefined),
  })
  if (q.error) return <Alert severity="error">{(q.error as Error).message}</Alert>
  if (q.isLoading) return <Loading what="the details" />
  const rows = q.data?.pages.flat() ?? []
  if (rows.length === 0) return <EmptyState icon={<FiInfo />} title="No history" hint="No activity has been logged for this member." />
  return (
    <>
      <TableCard>
        <Table size="small" aria-label="Member activity history">
          <TableHead><TableRow><TableCell>When</TableCell><TableCell>User</TableCell><TableCell>Activity</TableCell><TableCell>Details</TableCell></TableRow></TableHead>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={`${r.at}-${i}`} hover>
                <TableCell sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{when(r.at)}</TableCell>
                <TableCell>{r.user ?? '—'}</TableCell>
                <TableCell>{r.activity ?? '—'}</TableCell>
                <TableCell>
                  {r.info}
                  {(r.from || r.to) && <Typography variant="body2" component="div" color="text.secondary">{r.from ?? '—'} → {r.to ?? '—'}</Typography>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableCard>
      {q.hasNextPage && (
        <Box sx={{ textAlign: 'center', mt: 1.5 }}>
          <Button size="small" variant="outlined" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
            {q.isFetchingNextPage ? 'Loading…' : 'Load older activity'}
          </Button>
        </Box>
      )}
    </>
  )
}

export function BillingTab({ id }: { id: Id }) {
  const { data, error, isLoading } = useQuery({ queryKey: ['member-billing', id], queryFn: () => getMemberBilling(id.branchCode, id.clientId), staleTime: 60_000 })
  if (error) return <Alert severity="error">{(error as Error).message}</Alert>
  if (isLoading) return <Loading what="the details" />
  if (!data || data.length === 0) return <EmptyState icon={<FiInfo />} title="No billing records" hint="Nothing has been billed to this member." />
  return (
    <TableCard>
      <Table size="small" aria-label="Billing">
        <TableHead><TableRow><TableCell>Date</TableCell><TableCell>Reference</TableCell><TableCell>Policy</TableCell><TableCell>Type</TableCell><TableCell>Status</TableCell><TableCell align="right">Amount</TableCell></TableRow></TableHead>
        <TableBody>
          {data.map((b, i) => (
            <TableRow key={`${b.reference}-${i}`} hover>
              <TableCell>{fmtDate(b.date) ?? '—'}</TableCell><TableCell>{b.reference ?? '—'}</TableCell><TableCell>{b.policy ?? '—'}</TableCell>
              <TableCell>{b.type ?? '—'}</TableCell><TableCell>{b.status ?? '—'}</TableCell>
              <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{b.amount ? Number(b.amount).toLocaleString(undefined, { minimumFractionDigits: 2 }) : '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableCard>
  )
}
