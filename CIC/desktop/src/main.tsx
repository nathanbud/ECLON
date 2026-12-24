import { CssBaseline, ThemeProvider } from '@mui/material'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { NoticeProvider } from './notices'
import { theme } from './theme'
import { DownloadProgress } from './ui/DownloadProgress'

const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider theme={theme} defaultMode="system">
      <CssBaseline enableColorScheme />
      <QueryClientProvider client={client}>
        <NoticeProvider>
          <App />
          <DownloadProgress />
        </NoticeProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
)
