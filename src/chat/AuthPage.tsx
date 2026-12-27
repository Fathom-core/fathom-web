import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react'
import Mark from '../Mark'
import AuthScene from './AuthScene'
import { loadState } from './domain'
import { useAccount } from './account'
import FathomLoader from './FathomLoader'

/** Managed Neon Auth; credentials go only to the configured authentication service. */
const openWorkspace = () => location.replace('/app')
export default function AuthPage({ mode, onAuthenticated = openWorkspace }: { mode: 'login' | 'signup'; onAuthenticated?: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [name, setName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const [step, setStep] = useState<'credentials' | 'verify' | 'forgot' | 'reset'>('credentials')
  const [otp, setOtp] = useState('')
  const account = useAccount()
  const signup = mode === 'signup'

  useEffect(() => { if (account.user) onAuthenticated() }, [account.user, onAuthenticated])

  useEffect(() => {
    const appearance = loadState().settings.appearance
    const light = appearance === 'light' || (appearance === 'system' && matchMedia('(prefers-color-scheme: light)').matches)
    document.documentElement.dataset.chatTheme = light ? 'light' : 'dark'
    return () => { delete document.documentElement.dataset.chatTheme }
  }, [])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (inFlight.current) return
    if ((signup && step === 'credentials' || step === 'reset') && password !== confirmation) { setNotice('Passwords do not match.'); return }
    if (!account.client) { setNotice('Account services are not connected. No account was created or credentials submitted.'); return }
    inFlight.current = true
    setBusy(true); setNotice('')
    try {
      const client = account.client
      if (step === 'forgot') {
        const result = await client.emailOtp.requestPasswordReset({ email })
        if (result.error) throw result.error
        setStep('reset'); setPassword(''); setConfirmation(''); setNotice('If an account exists, a password reset code has been sent.')
        return
      }
      if (step === 'reset') {
        const result = await client.emailOtp.resetPassword({ email, otp, password })
        if (result.error) throw result.error
        setStep('credentials'); setOtp(''); setPassword(''); setConfirmation(''); setNotice('Password reset. Sign in with your new password.')
        return
      }
      if (step === 'verify') {
        const result = await client.emailOtp.verifyEmail({ email, otp })
        if (result.error) throw result.error
      } else if (signup) {
        const result = await client.signUp.email({ name: name.trim(), email, password })
        if (result.error) throw result.error
        const session = await client.getSession()
        if (!session.data?.session) { setStep('verify'); setNotice('Check your email for a verification code.'); return }
      } else {
        const result = await client.signIn.email({ email, password, rememberMe: true })
        if (result.error) {
          if (result.error.code === 'EMAIL_NOT_VERIFIED') { setStep('verify'); setNotice('Verify your email using the code or request a new one.'); return }
          throw result.error
        }
      }
      const session = await client.getSession()
      if (session.data?.session && session.data?.user) { onAuthenticated(); return }
      setStep('credentials'); setNotice('Email verified. Sign in with your password.')
      if (signup) location.assign('/login')
    } catch (e) {
      const message = typeof e === 'object' && e && 'message' in e ? String(e.message) : 'Account request failed. Please retry.'
      setNotice(message)
    } finally { inFlight.current = false; setBusy(false) }
  }

  const resend = async () => {
    if (!account.client || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      const result = await account.client.emailOtp.sendVerificationOtp({ email, type: 'email-verification' })
      if (result.error) throw result.error
      setNotice('A verification code has been requested.')
    } catch { setNotice('Could not send a new code. Wait and try again.') }
    finally { inFlight.current = false; setBusy(false) }
  }


  if (account.user) return <FathomLoader />

  return <div className="fc-app fc-auth-page">
    <a className="fc-skip" href="#auth-form">Skip to form</a>
    <div className="fc-auth-visual" aria-hidden="true"><AuthScene /><div className="fc-auth-copy"><span>FATHOM / CHAT</span><h2>Make room<br /><em>for thought.</em></h2><p>One question becomes a connection. A connection becomes somewhere new to go.</p></div><span className="fc-auth-edition">AN INDEPENDENT SPACE FOR YOUR MIND</span></div>
    <main className="fc-auth-main"><header><a className="fc-brand" href="/" aria-label="Fathom home"><Mark /><span>fathom</span></a><a className="fc-auth-back" href="/"><ArrowLeft size={15} /> Back to Fathom</a></header>
      <div className="fc-auth-content"><span className="fc-overline">FATHOM / ACCOUNT</span><h1>{signup ? 'Create your space.' : 'Welcome back.'}</h1><p className="fc-auth-intro">{signup ? 'Create your Fathom account.' : 'Sign in to your Fathom workspace.'}</p>
        {!account.client && <div className="fc-auth-note"><LockKeyhole size={17} /><p>Account services are not connected. Entries are not submitted or saved.</p></div>}
        <form id="auth-form" onSubmit={submit}>
          {signup && step === 'credentials' && <label>Display name<input readOnly={busy} autoComplete="name" maxLength={80} required value={name} onChange={e => setName(e.target.value)} placeholder="Your name" /></label>}
          <label>Email address<input readOnly={busy || step === 'verify' || step === 'reset'} type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" /></label>
          {(step === 'credentials' || step === 'reset') && <label>Password<div className="fc-password"><input readOnly={busy} type={showPassword ? 'text' : 'password'} autoComplete={signup || step === 'reset' ? 'new-password' : 'current-password'} minLength={8} required value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 8 characters" /><button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>}
          {((signup && step === 'credentials') || step === 'reset') && <label>Confirm password<input readOnly={busy} type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={confirmation} onChange={e => setConfirmation(e.target.value)} placeholder="Repeat your password" /></label>}
          {(step === 'verify' || step === 'reset') && <label>Email verification code<input readOnly={busy} required autoComplete="one-time-code" inputMode="numeric" value={otp} onChange={e => setOtp(e.target.value)} /></label>}
          <button className="fc-auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : step === 'verify' ? 'Verify email' : step === 'forgot' ? 'Request reset code' : step === 'reset' ? 'Reset password' : signup ? 'Create account' : 'Log in'} <ArrowRight size={18} /></button>
          {step === 'verify' && <button type="button" disabled={busy} onClick={resend}>Resend code</button>}
          {!signup && step === 'credentials' && <button type="button" disabled={busy} onClick={() => { setStep('forgot'); setNotice(''); }}>Forgot password?</button>}
          {step !== 'credentials' && <button type="button" disabled={busy} onClick={() => { setStep('credentials'); setNotice(''); }}>{signup ? 'Back to sign up' : 'Back to sign in'}</button>}
          {notice && <p className="fc-auth-feedback" role="status">{notice}</p>}
        </form>
        <p className="fc-auth-switch">{signup ? 'Already have an account?' : 'New to Fathom?'} <a href={signup ? '/login' : '/signup'}>{signup ? 'Log in' : 'Sign up'}</a></p>
        <div className="fc-auth-divider"><span>CONTINUE EXPLORING</span></div><a className="fc-auth-guest" href="/app">Continue to Fathom Chat <ArrowRight size={17} /></a><p className="fc-auth-footnote">You can explore the interface on this device without an account. Sign in to save account preferences.</p>
      </div><footer>© {new Date().getFullYear()} Fathom <span>BUILT FOR WHAT’S NEXT</span></footer>
    </main>
  </div>
}
