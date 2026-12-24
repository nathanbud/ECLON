import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AppTheme } from './colorway'
import { NoticeProvider } from './notices'
import { DownloadProgress } from './ui/DownloadProgress'

const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppTheme>
      <QueryClientProvider client={client}>
        <NoticeProvider>
          <App />
          <DownloadProgress />
        </NoticeProvider>
      </QueryClientProvider>
    </AppTheme>
  </StrictMode>,
)
