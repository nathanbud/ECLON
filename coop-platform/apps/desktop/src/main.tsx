import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { installArrowNavigation } from './arrowNavigation'
import { adoptSessionFromMainWindow, KYC_ROUTE, LOAN_FIND_ROUTE, menuKeyInDetachedWindow, LOAN_APP_ROUTE, LOAN_SETUP_ROUTE, LOAN_VIEW_ROUTE, PAR_ROUTE, REPORT_ROUTE, revealThisWindow, USER_ROUTE } from './detachedWindow'
import KycWindow from './KycWindow'
import LoanApplicationWindow from './LoanApplicationWindow'
import LoanFoundWindow from './LoanFoundWindow'
import LoanSetupWindow from './LoanSetupWindow'
import LoanWindow from './LoanWindow'
import ParWindow from './reports/ParWindow'
import ReportWindow from './reports/window/ReportWindow'
import CloseOnEscape from './nav/CloseOnEscape'
import { SessionGate } from './session'
import UserWindow from './UserWindow'
import WindowFrame from './ui/WindowFrame'
import { AppThemeProvider } from './theme'
import { Notices, noticeMutationCache } from './ui/notices'
import { DownloadProgress } from './ui/DownloadProgress'

installArrowNavigation()
const queryClient = new QueryClient({ mutationCache: noticeMutationCache() })

const isSetup = window.location.hash.startsWith(LOAN_SETUP_ROUTE)
const isNewLoanType = window.location.hash.startsWith(`${LOAN_SETUP_ROUTE}?new=`)
// '#/loan?' (one loan) is told from '#/loan-application' and '#/loan-setup' by its '?'.
const isLoanView = window.location.hash.startsWith(`${LOAN_VIEW_ROUTE}?`)
const isKyc = window.location.hash.startsWith(`${KYC_ROUTE}?`)
const isPar = window.location.hash.startsWith(`${PAR_ROUTE}?`)
const isLoanFind = window.location.hash.startsWith(`${LOAN_FIND_ROUTE}?`)
const isUser = window.location.hash.startsWith(`${USER_ROUTE}?`)
const isReport = window.location.hash.startsWith(`${REPORT_ROUTE}?`)
const detached = isSetup || isLoanView || isKyc || isPar || isLoanFind || isReport || isUser || window.location.hash.startsWith(LOAN_APP_ROUTE)
if (detached) document.documentElement.dataset.win = 'pre'

// A detached form window starts without a sign-in, so it asks the main window for it before showing anything.
;(detached ? adoptSessionFromMainWindow() : Promise.resolve()).then(() => {
  if (detached) menuKeyInDetachedWindow()
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <AppThemeProvider>
          {detached ? <SessionGate>{isUser ? <UserWindow /> : isLoanView ? <LoanWindow /> : <WindowFrame>{isSetup ? <LoanSetupWindow /> : isKyc ? <KycWindow /> : isPar ? <ParWindow /> : isLoanFind ? <LoanFoundWindow /> : isReport ? <ReportWindow /> : <LoanApplicationWindow />}</WindowFrame>}{!isUser && <CloseOnEscape what={isNewLoanType ? 'new loan type' : isSetup ? 'Loan Setup' : isLoanView ? 'loan' : isKyc ? 'KYC' : isPar ? 'Portfolio at Risk' : isLoanFind ? 'loan applications found' : isReport ? 'report' : 'loan application'} />}</SessionGate> : <App />}
          <Notices />
          <DownloadProgress />
        </AppThemeProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  if (detached) requestAnimationFrame(() => requestAnimationFrame(() => void revealThisWindow()))
})
// Should the first screen never get that far, the window must not stay hidden.
if (detached) setTimeout(() => void revealThisWindow(), 5000)
