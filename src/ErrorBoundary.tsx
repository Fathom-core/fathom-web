import { Component, type ReactNode } from 'react'

export function ErrorPage({ missing = false }: { missing?: boolean }) {
  return <div className="error-shell">
    <link rel="stylesheet" href="/error-page.css" />
    <header className="error-header"><a href="/" className="error-brand"><img src="/favicon.svg" alt="" />Fathom</a><a className="error-header-link" href="/">Home <span aria-hidden="true">↗</span></a></header>
    <main className="error-layout">
      <div className="error-content">
        <p className="error-code">{missing ? '404 / Page not found' : 'Something went wrong'}</p>
        <h1 className="error-title" aria-label={missing ? "Out of range." : "Signal lost."}>{missing ? <>Out of<br/><em>range.</em></> : <>Signal<br/><em>lost.</em></>}</h1>
        <p className="error-description">{missing ? "This page may have moved or no longer exists. There's plenty more to explore in Fathom." : "Fathom couldn't load this page. Try again, or return to your workspace."}</p>
        <div className="error-actions">{missing ? <a className="error-action error-primary" href="/app">Open Fathom <span aria-hidden="true">↗</span></a> : <button type="button" className="error-action error-primary" onClick={() => window.location.reload()}>Try again <span aria-hidden="true">↻</span></button>}<a className="error-action error-secondary" href={missing ? '/' : '/app'}>{missing ? 'Back to home' : 'Back to chat'}</a></div>
      </div>
      <div className="error-visual" aria-hidden="true"><span className="error-visual-coordinate"><span>FATHOM / SIGNAL</span><span>{missing ? '404' : 'RECONNECT'}</span></span><img src="/error-signal.svg" alt="" /><span className="error-visual-caption"><span>{missing ? 'Destination not found' : 'Connection interrupted'}</span><span>— — —</span></span></div>
    </main>
    <footer className="error-footer"><span>Fathom</span><span>Find your way back.</span></footer>
  </div>
}
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? <ErrorPage /> : this.props.children }
}
