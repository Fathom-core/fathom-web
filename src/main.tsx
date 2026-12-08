import React, { Suspense, lazy } from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/instrument-serif/latin-400-italic.css'
const App = lazy(() => import('./App'))
const ChatApp = lazy(() => import('./chat/ChatApp'))
const AuthPage = lazy(() => import('./chat/AuthPage'))
const CloudApp = lazy(() => import('./cloud/CloudApp'))
import './styles.css'
import './chat/chat.css'
import './chat/auth.css'
import './chat/explore.css'
import './cloud/cloud.css'
import 'katex/dist/katex.min.css'
import FathomLoader from './chat/FathomLoader'

const revealHeroFont = () => {
  const root = document.documentElement

  if (!document.fonts) {
    root.classList.remove('hero-font-loading')
    return
  }

  document.fonts
    .load('400 1em "Anton"', 'UNCENSORED')
    .catch(() => undefined)
    .finally(() => root.classList.remove('hero-font-loading'))
}

void revealHeroFont()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><Suspense fallback={<FathomLoader />}>{location.pathname === '/login' || location.pathname === '/signup' ? <AuthPage mode={location.pathname === '/signup' ? 'signup' : 'login'} /> : location.pathname.startsWith('/cloud') ? <CloudApp /> : location.pathname.startsWith('/app') ? <ChatApp /> : <App />}</Suspense></React.StrictMode>,
)
