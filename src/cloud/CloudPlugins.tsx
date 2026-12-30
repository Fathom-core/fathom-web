import { Puzzle, ArrowRight, Unplug } from 'lucide-react'

export default function CloudPlugins({onSettings}:{onSettings:()=>void}) {
  return <div className="cw-overview cw-plugins-page">
    <header className="cw-overview-heading">
      <div><h1>Plugins</h1><p>Manage the integrations that extend your Cloud workspace.</p></div>
    </header>
    <section className="cw-plugins-section" aria-labelledby="cw-plugins-installed">
      <header><h2 id="cw-plugins-installed">Installed plugins</h2><span className="cw-plugins-status"><Unplug size={14}/> Runtime not connected</span></header>
      <div className="cw-plugins-empty">
        <span className="cw-plugins-icon"><Puzzle size={29} strokeWidth={1.5}/></span>
        <h3>No plugins installed</h3>
        <p>Plugin installation and execution will be available once the Cloud runtime is connected. This workspace preview does not install or run plugins yet.</p>
        <button type="button" className="cw-plugins-settings" onClick={onSettings}>Open Cloud settings <ArrowRight size={15}/></button>
      </div>
    </section>
  </div>
}
