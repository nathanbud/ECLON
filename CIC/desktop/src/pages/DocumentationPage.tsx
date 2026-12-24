import { Box, Button, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import { card } from '../theme'
import type { Go } from './DashboardPage'

function Section({ id, title, intro, children }: { id: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <Box component="section" aria-labelledby={id} sx={{ ...card, p: 3 }}>
      <Typography id={id} variant="h5" component="h2">{title}</Typography>
      {intro && <Typography variant="body1" color="text.secondary" sx={{ mt: 0.5 }}>{intro}</Typography>}
      {children}
    </Box>
  )
}
const Steps = ({ children }: { children: ReactNode }) => <Box component="ol" sx={{ m: 0, mt: 2, pl: 3, display: 'grid', gap: 2, '& > li::marker': { fontWeight: 650 } }}>{children}</Box>
function Item({ title, children, action, onClick }: { title: string; children: ReactNode; action?: string; onClick?: () => void }) {
  return (
    <li>
      <Typography variant="subtitle2" component="h3">{title}</Typography>
      <Typography variant="body1" component="div" sx={{ maxWidth: '75ch' }}>{children}</Typography>
      {action && <Button size="small" onClick={onClick} sx={{ ml: -0.6 }}>{action}</Button>}
    </li>
  )
}

/** How to use the app for the monthly submission, step by step, in the words of the screens. When a step, button or rule changes, change it here too. */
export default function DocumentationPage({ admin, go }: { admin: boolean; go: Go }) {
  const toSettings = admin ? { action: 'Go to Settings', onClick: () => go('settings') } : {}
  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'grid', gap: 2 }}>
      <Typography variant="h4" component="h1">Documentation</Typography>

      <Section id="doc-first" title="Before the first submission" intro="An administrator does this once.">
        <Steps>
          <Item title="Set the provider code" {...toSettings}>In Settings, enter the code the CIC gave the cooperative. No batch can be made without it.</Item>
          <Item title="Add the CIC public key" {...toSettings}>In Settings, paste the CIC&apos;s public key or open the file the CIC sent, then choose <b>Save key</b>. Compare the fingerprint shown with the CIC&apos;s own. The file for the CIC is encrypted to this key.</Item>
          <Item title="Add the people who will use the app">In Users, add each person with a temporary password. They choose their own when they first sign in. Keep at least two administrators, so one can reset the other&apos;s password.</Item>
          <Item title="Confirm the column mapping" {...toSettings}>Until this is done, a file can only be previewed. Make a batch (see below), choose <b>Download preview</b>, and ask the CIC how to have a trial file checked. Only after the CIC has accepted it, choose <b>Mark confirmed</b> in Settings.</Item>
        </Steps>
      </Section>

      <Section id="doc-month" title="Each month" intro="A CIC officer or an administrator does this. The Dashboard always shows the next step.">
        <Steps>
          <Item title="Prepare the data" action="Go to Data imports" onClick={() => go('imports')}>In Data imports, download the <b>Import template (.xlsx)</b>. Fill its Borrowers and Loans sheets from your own system, with the balances as at the cut-off date, usually the last day of the month. Include loans paid off since the last submission, with the date they were paid off. The Columns sheet says what each column holds.</Item>
          <Item title="Import it">Choose the cut-off date and the workbook (or the two CSV files), then <b>Import</b>. A file is taken whole or not at all: if rows are wrong they are listed, and nothing is saved. Correct them and import again.</Item>
          <Item title="Make a batch" action="Go to Batches" onClick={() => go('batches')}>In Batches, choose <b>New batch</b>. Pick the type Standard and <b>the same cut-off date as the import</b>, then <b>Create batch</b>.</Item>
          <Item title="Generate the records">Choose <b>Generate records</b> and leave Sample empty to include every loan. The records are made from the newest import of that cut-off date and checked at once.</Item>
          <Item title="Read the findings">The Findings tab names each member and what is wrong. An <b>error</b> keeps the file from being final unless that record is left out. A <b>warning</b> does not, but read it. To correct something, see &ldquo;When something is wrong&rdquo; below. <b>Excel (.xlsx)</b> downloads the data to read and check; it is never sent to the CIC.</Item>
          <Item title="Make it final">Choose <b>Make final</b>. If records still have errors, you must tick the box to leave them out; those members are then missing from the file. Nothing in the batch can be changed after this.</Item>
          <Item title="Download the file for the CIC">Choose <b>Download for the CIC (.gpg)</b>. This is the encrypted file. Do not send the .zip that is not encrypted.</Item>
          <Item title="Send it to the CIC">Send the .gpg file the way the CIC told your cooperative to. This is done <b>outside this app</b>: the app does not send anything and cannot know whether it was sent.</Item>
          <Item title="Finish with Generate File">Choose <b>Generate File</b>. The batch is finished and its loans are kept in the loan history, which the next month&apos;s batch is compared with. The Dashboard then shows the month as Finished.</Item>
        </Steps>
      </Section>

      <Section id="doc-wrong" title="When something is wrong">
        <Steps>
          <Item title="Before the batch is final">Correct the detail in your own system, export again and import the new file with the same cut-off date. Then open the batch and choose <b>Generate again</b>: it takes the newest import.</Item>
          <Item title="After Generate File">Import the corrected data with the same cut-off date, open the finished batch and choose <b>Start a correction batch</b>. Take it through the same steps.</Item>
          <Item title="A pop-up says it could not be done">Read it: it says why, whether anything was saved and what to do. If it gives a reference, pass it to the person who looks after the server.</Item>
        </Steps>
      </Section>

      <Section id="doc-ledger" title="With the loan ledger" intro="Optional. The app keeps the members and loans, so you do not export everything each month.">
        <Steps>
          <Item title="Start it once">An administrator opens an import in Data imports and chooses <b>Start the loan ledger from this import</b>. It starts only once, so choose an import you have checked.</Item>
          <Item title="Enter the month" action="Go to Loan ledger" onClick={() => go('ledger')}>Add new members and loans with their schedules, and record payments one by one or under Uploads. A wrong payment is reversed, never erased.</Item>
          <Item title="Make the month's import">Enter the cut-off date at the top of the Loan ledger and choose <b>Make the month&apos;s import</b>. This replaces the first two steps of &ldquo;Each month&rdquo;; go on with Make a batch.</Item>
        </Steps>
      </Section>
    </Box>
  )
}
