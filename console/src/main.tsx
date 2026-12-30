import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { cache } from '@/api/client'
import { App } from '@/app/app'
import { pageOf } from '@/app/pages'
import { readRoute } from '@/app/route'
import { TooltipProvider } from '@/ui/kit/tooltip'
import './styles/index.css'

// The page itself comes along with the answer who is here, not after it.
void pageOf(readRoute(location.hash).page).ready()
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={cache}><TooltipProvider delayDuration={320}><App /></TooltipProvider></QueryClientProvider>)
