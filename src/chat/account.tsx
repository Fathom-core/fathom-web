import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { createAuthClient } from '@neon/neon-js/auth'
import type { Preferences } from './domain'
import FathomLoader from './FathomLoader'

const makeClient = (url: string) => createAuthClient(url)
type Client = ReturnType<typeof makeClient>
type AccountUser = { id: string; name: string; email: string; emailVerified?: boolean }
type Account = { client: Client | null; user: AccountUser | null; preferences: Preferences | null; error?: string }
const guest: Account = { client: null, user: null, preferences: null }
const AccountContext = createContext<Account>(guest)
export const useAccount = () => useContext(AccountContext)

export async function accountFetch(client: Client, path: string, options?: RequestInit) {
  const { data, error } = await client.token()
  if (error || !data?.token) throw new Error('Your session expired. Sign in again.')
  const response = await fetch(path, { ...options, headers: { 'Content-Type': options?.body instanceof Blob ? 'application/octet-stream' : 'application/json', Authorization: 'Bearer ' + data.token }, cache: 'no-store' })
  return response
}

export async function accountRequest(client: Client, path: string, options?: RequestInit) {
  const response = await accountFetch(client, path, options)
  if (path === '/api/providers' && [409, 422, 503].includes(response.status)) {
    const body = await response.json().catch(() => null)
    throw new Error(body?.error || 'Provider service unavailable.')
  }
  if (!response.ok) throw new Error(response.status === 401 ? 'Your session expired. Sign in again.' : 'Account service unavailable. Please retry.')
  return response.json()
}

export async function saveAccountPreferences(client: Client, preferences: Preferences) {
  return accountRequest(client, '/api/account/settings', { method: 'PUT', body: JSON.stringify(preferences) })
}

export function AccountBoundary({ children, background = false }: { children: ReactNode; background?: boolean }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [account, setAccount] = useState<Account>(guest)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const config = await fetch('/api/config', { cache: 'no-store' })
        if (config.status === 404 || !config.headers.get('content-type')?.includes('application/json')) {
          if (active) { setAccount(guest); setStatus('ready') }
          return
        }
        if (!config.ok) throw new Error('Configuration unavailable')
        const { authUrl, authEnabled } = await config.json()
        if (!authEnabled || typeof authUrl !== 'string') throw new Error('Account service not configured')
        const client = makeClient(authUrl)
        const session = await client.getSession()
        if (session.error) throw new Error('Could not restore your session')
        const user = session.data?.user ?? null
        let preferences: Preferences | null = null
        if (user) {
          const data = await accountRequest(client, '/api/account')
          if (data.userId !== user.id) throw new Error('Account mismatch')
          preferences = data.preferences
        }
        if (active) { setAccount({ client, user, preferences }); setStatus('ready') }
      } catch {
        if (active) { setAccount({ ...guest, error: 'Account service temporarily unavailable.' }); setStatus('failed') }
      }
    }
    void load()
    return () => { active = false }
  }, [attempt])
  if (!background && status === 'loading') return <FathomLoader />
  if (!background && status === 'failed') return <main className="fc-app fc-auth-main" style={{ padding: '2rem' }}><h1>Could not connect to your account.</h1><p>Check your connection or try again. Your saved data has not been changed.</p><button className="fc-button" onClick={() => { setStatus('loading'); setAttempt(x => x + 1) }}>Retry connection</button><a href="/">Return home</a></main>
  return <AccountContext.Provider value={account}>{children}</AccountContext.Provider>
}
