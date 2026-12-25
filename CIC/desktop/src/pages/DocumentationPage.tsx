import { Box, Button, Link, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import { card, HEADER } from '../theme'
import type { Go } from './DashboardPage'

type Screen = Parameters<Go>[0]
const SCREEN: Record<Screen, string> = { imports: 'Data imports', ledger: 'Loan ledger', batches: 'Submissions', settings: 'Settings' }

/** The text of the page, in the words of the screens; the outline is made from it. When a step, button or rule changes, change it here too. */
const TOPICS: { id: string; title: string; intro?: string; items: { title: string; to?: Screen; text: ReactNode }[] }[] = [
  {
    id: 'doc-first', title: 'Before the first submission', intro: 'An administrator does this once.',
    items: [
      { title: 'Set the provider code', to: 'settings',
        text: <>In Settings, enter the code the CIC gave the cooperative: 8 letters and digits, such as CO008840. No submission can be made without it.</> },
      { title: 'Add the CIC public key', to: 'settings',
        text: <>In Settings, paste the CIC&apos;s public key or open the file the CIC sent, then choose <b>Save key</b>. Compare the fingerprint shown with the CIC&apos;s own. The CIC changes this key every few years; add the new one the same way. The file for the CIC is encrypted to this key.</> },
      { title: 'Add the people who will use the app',
        text: <>In Users, add each person with a temporary password. They choose their own when they first sign in. Keep at least two administrators, so one can reset the other&apos;s password.</> },
      { title: 'Confirm the column mapping', to: 'settings',
        text: <>Until this is done, a file can only be previewed. Make a submission (see below), choose <b>Download preview</b>, and ask the CIC how to have a trial file checked. Only after the CIC has accepted it, choose <b>Mark confirmed</b> in Settings.</> },
    ],
  },
  {
    id: 'doc-month', title: 'Each month', intro: 'A CIC officer or an administrator does this from the last day of the month. The file is due at the CIC by the 10th of the next month. The Dashboard always shows the next step.',
    items: [
      { title: 'Prepare the data', to: 'imports',
        text: <>In Data imports, download the <b>Import template (.xlsx)</b>. Fill its Borrowers and Loans sheets from your own system, with the balances as at the cut-off date, usually the last day of the month. The balance is principal only; put the interest, penalties and fees charged and not yet paid in <b>unpaid_charges</b>. The app adds the two for the CIC. Include loans paid off since the last submission, with the date they were paid off. The Columns sheet says what each column holds. For every borrower the CIC needs an age of 18 to 100, an address, a contact number and a TIN, SSS or GSIS number. The spouse and civil status are not required.</> },
      { title: 'Import it',
        text: <>Choose the cut-off date and the workbook (or the two CSV files), then <b>Import</b>. A file is taken whole or not at all: if rows are wrong they are listed, and nothing is saved. Correct them and import again.</> },
      { title: 'Make a submission', to: 'batches',
        text: <>In Submissions, choose <b>New submission</b>. Pick the type Standard and <b>the same cut-off date as the import</b>, then <b>Create submission</b>.</> },
      { title: 'Generate the records',
        text: <>Choose <b>Generate records</b> and leave Sample empty to include every loan. The records are made from the newest import of that cut-off date and checked at once.</> },
      { title: 'Read the findings',
        text: <>The Findings tab names each member and what is wrong. An <b>error</b> keeps the file from being final unless that record is left out. A <b>warning</b> does not, but read it. To correct something, see &ldquo;When something is wrong&rdquo; below. <b>Excel (.xlsx)</b> downloads the data to read and check; its last sheet is laid out like the CIC&apos;s own template. It is never sent to the CIC.</> },
      { title: 'Make it final',
        text: <>Choose <b>Make final</b>. If records still have errors, you must tick the box to leave them out; those members are then missing from the file. Nothing in the submission can be changed after this.</> },
      { title: 'Download the file for the CIC',
        text: <>Choose <b>Download for the CIC (.gpg)</b>. This is the encrypted file. Do not send the .zip that is not encrypted.</> },
      { title: 'Send it to the CIC',
        text: <>Sign in to the CIC&apos;s GoAnywhere page (mftp.creditinfo.com.ph) with the one-time code it e-mails you. Open SUBMISSION, then INPUT, and upload the .gpg file. It is due by the <b>10th of the next month</b>: December&apos;s data by January 10. This is done <b>outside this app</b>: the app does not send anything and cannot know whether it was sent.</> },
      { title: 'File the transmittal',
        text: <>The cooperative&apos;s Primary Contact Person files it in the CIC&apos;s CE portal: the covered month, the submission type and the number of records of each kind. The open submission shows these numbers once it is final.</> },
      { title: 'Finish with Generate File',
        text: <>Choose <b>Generate File</b>. The submission is finished and its loans are kept in the loan history, which the next month&apos;s submission is compared with. The Dashboard then shows the month as Finished if the cut-off was its last day.</> },
    ],
  },
  {
    id: 'doc-wrong', title: 'When something is wrong',
    items: [
      { title: 'The CIC found errors',
        text: <>In GoAnywhere, open SUBMISSION, then OUTPUT, and download the files with ERROR in their names; each line names the member or loan number and an error code. Correct the data and send a correction (see &ldquo;After Generate File&rdquo;) within <b>15 working days</b>.</> },
      { title: 'You cannot send it by the 10th',
        text: <>The Primary Contact Person asks for more time in the CE portal, under Request for Extension. The CIC takes these only from the 1st to the 10th of the month.</> },
      { title: 'A submission made by mistake', to: 'batches',
        text: <>While it is still a draft, without records, open it and choose <b>Delete draft</b>. The reason is kept in the audit log. Once it has records it is kept.</> },
      { title: 'Before the submission is final',
        text: <>Correct the detail in your own system, export again and import the new file with the same cut-off date. Then open the submission and choose <b>Generate again</b>: it takes the newest import.</> },
      { title: 'After Generate File',
        text: <>Import the corrected data with the same cut-off date, open the finished submission and choose <b>Start a correction submission</b>. Take it through the same steps.</> },
      { title: 'A pop-up says it could not be done',
        text: <>Read it: it says why, whether anything was saved and what to do. If it gives a reference, pass it to the person who looks after the server.</> },
    ],
  },
  {
    id: 'doc-ledger', title: 'With the loan ledger', intro: 'Optional. The app keeps the members and loans, so you do not export everything each month.',
    items: [
      { title: 'Start it once',
        text: <>An administrator opens an import in Data imports and chooses <b>Start the loan ledger from this import</b>. It starts only once, so choose an import you have checked. Then upload the loans&apos; schedules under Uploads: without its schedule a loan is an error in the submission, because the app cannot tell whether it is past due.</> },
      { title: 'Enter the month', to: 'ledger',
        text: <>Add new members and loans with their schedules, and record payments one by one or under Uploads. A wrong payment is reversed, never erased. The app works out unpaid interest from the schedule and the payments. Penalties and other fees it cannot know: add each one on the loan with <b>Add a fee or penalty</b>, including those still unpaid when the ledger was started.</> },
      { title: 'Make the submission', to: 'batches',
        text: <>Skip the first two steps of &ldquo;Each month&rdquo; and go on with Make a submission. <b>Generate records</b> takes the loans from the ledger as at the cut-off date, so a payment dated after it is left for the next submission. If you record something afterwards, choose <b>Generate again</b>. An import you uploaded for the same date is used instead of the ledger.</> },
    ],
  },
]

const list = { m: 0, p: 0, listStyle: 'none' } as const

/** How to use the app for the monthly submission, step by step, with an outline of the topics at the side (above the text on a narrow window). */
export default function DocumentationPage({ admin, go }: { admin: boolean; go: Go }) {
  return (
    <Box sx={{ maxWidth: 1180, mx: 'auto', display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '260px minmax(0, 1fr)' }, alignItems: 'start' }}>
      <Typography variant="h4" component="h1" sx={{ gridColumn: '1 / -1' }}>Documentation</Typography>
      <Box component="nav" aria-label="Topics" sx={{ ...card, p: 2, position: { md: 'sticky' }, top: HEADER + 16, maxHeight: { md: `calc(100dvh - ${HEADER + 32}px)` }, overflowY: 'auto' }}>
        <Box component="ul" sx={{ ...list, display: 'grid', gap: 1.5 }}>
          {TOPICS.map((t) => (
            <li key={t.id}>
              <Link href={`#${t.id}`} variant="subtitle2" underline="hover" color="text.primary">{t.title}</Link>
              <Box component="ul" sx={{ ...list, mt: 0.5, pl: 1.25, borderLeft: 1, borderColor: 'divider' }}>
                {t.items.map((x, i) => <li key={x.title}><Link href={`#${t.id}-${i + 1}`} variant="body2" underline="hover" color="text.secondary" sx={{ display: 'block', py: 0.4 }}>{x.title}</Link></li>)}
              </Box>
            </li>
          ))}
        </Box>
      </Box>
      <Box sx={{ display: 'grid', gap: 2, '& [id]': { scrollMarginTop: HEADER + 16 } }}>
        {TOPICS.map((t) => (
          <Box key={t.id} id={t.id} component="section" aria-labelledby={`${t.id}-title`} sx={{ ...card, p: 3 }}>
            <Typography id={`${t.id}-title`} variant="h5" component="h2">{t.title}</Typography>
            {t.intro && <Typography variant="body1" color="text.secondary" sx={{ mt: 0.5 }}>{t.intro}</Typography>}
            <Box component="ol" sx={{ m: 0, mt: 2, pl: 3, display: 'grid', gap: 2, '& > li::marker': { fontWeight: 650 } }}>
              {t.items.map((x, i) => (
                <li key={x.title} id={`${t.id}-${i + 1}`}>
                  <Typography variant="subtitle2" component="h3">{x.title}</Typography>
                  <Typography variant="body1" component="div" sx={{ maxWidth: '75ch' }}>{x.text}</Typography>
                  {x.to && (x.to !== 'settings' || admin) && <Button size="small" onClick={() => go(x.to!)} sx={{ ml: -0.6 }}>Go to {SCREEN[x.to]}</Button>}
                </li>
              ))}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  )
}
