import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react'
import Mark from '../Mark'
import { loadState } from './domain'

/** Identity is deliberately not simulated: form values never leave the component. */
export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [name, setName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [notice, setNotice] = useState('')
  const signup = mode === 'signup'

  useEffect(() => {
    const appearance = loadState().settings.appearance
    const light = appearance === 'light' || (appearance === 'system' && matchMedia('(prefers-color-scheme: light)').matches)
    document.documentElement.dataset.chatTheme = light ? 'light' : 'dark'
    return () => { delete document.documentElement.dataset.chatTheme }
  }, [])

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (signup && password !== confirmation) { setNotice('Passwords do not match.'); return }
    setNotice(signup
      ? 'Account creation is not available yet. No account was created and nothing was submitted.'
      : 'Sign-in is not available yet. No credentials were submitted or saved.')
  }

  return <div className="fc-app fc-auth-page">
    <a className="fc-skip" href="#auth-form">Skip to form</a>
    <div className="fc-auth-visual" aria-hidden="true"><div className="fc-auth-halo" /><div className="fc-auth-symbol"><Mark /></div><div className="fc-auth-copy"><span>FATHOM / CHAT</span><h2>Make room<br /><em>for thought.</em></h2><p>A conversational workspace built to follow your curiosity.</p></div><span className="fc-auth-edition">AN INDEPENDENT SPACE FOR YOUR MIND</span></div>
    <main className="fc-auth-main"><header><a className="fc-brand" href="/" aria-label="Fathom home"><Mark /><span>fathom</span></a><a className="fc-auth-back" href="/"><ArrowLeft size={15} /> Back to Fathom</a></header>
      <div className="fc-auth-content"><span className="fc-overline">FATHOM / EARLY ACCESS PREVIEW</span><h1>{signup ? 'Create your space.' : 'Welcome back.'}</h1><p className="fc-auth-intro">{signup ? 'Explore the account interface while we build secure identity and live access.' : 'Explore the sign-in interface. Accounts and cloud sync are still in development.'}</p>
        <div className="fc-auth-note"><LockKeyhole size={17} /><p>This is a frontend preview. Your entries stay in this page and are never sent or saved. No account is created or signed in.</p></div>
        <form id="auth-form" onSubmit={submit}>
          {signup && <label>Display name<input autoComplete="name" maxLength={80} required value={name} onChange={e => setName(e.target.value)} placeholder="Your name" /></label>}
          <label>Email address<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" /></label>
          <label>Password<div className="fc-password"><input type={showPassword ? 'text' : 'password'} autoComplete={signup ? 'new-password' : 'current-password'} minLength={8} required value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 8 characters" /><button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>
          {signup && <label>Confirm password<input type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={confirmation} onChange={e => setConfirmation(e.target.value)} placeholder="Repeat your password" /></label>}
          <button className="fc-auth-submit" type="submit">{signup ? 'Preview account creation' : 'Preview sign in'} <ArrowRight size={18} /></button>
          {notice && <p className="fc-auth-feedback" role="status">{notice}</p>}
        </form>
        <p className="fc-auth-switch">{signup ? 'Already have an account?' : 'New to Fathom?'} <a href={signup ? '/login' : '/signup'}>{signup ? 'Log in' : 'Sign up'}</a></p>
        <div className="fc-auth-divider"><span>CONTINUE EXPLORING</span></div><a className="fc-auth-guest" href="/app">Open local chat preview <ArrowRight size={17} /></a><p className="fc-auth-footnote">No login required for the local preview. Conversations remain on this device.</p>
      </div><footer>© {new Date().getFullYear()} Fathom <span>BUILT FOR WHAT’S NEXT</span></footer>
    </main>
  </div>
}
