import Mark from '../Mark'
import './loader.css'

export default function FathomLoader() {
  return <div className="fc-loader" role="status" aria-live="polite" aria-label="Loading Fathom">
    <div className="fc-loader-center" aria-hidden="true">
      <span className="fc-loader-orbit fc-loader-orbit-outer" />
      <span className="fc-loader-orbit fc-loader-orbit-inner" />
      <span className="fc-loader-mark"><Mark /></span>
    </div>
    <div className="fc-loader-brand" aria-hidden="true">fathom<span> / CHAT</span></div>
    <div className="fc-loader-track" aria-hidden="true"><span /></div>
    <span className="fc-loader-caption" aria-hidden="true">MAKING ROOM FOR THOUGHT</span>
  </div>
}
