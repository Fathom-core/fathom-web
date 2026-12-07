import { useEffect, useRef, useState } from 'react'
import { Download, Maximize2, Mic, MicOff, Pause, Play, Square, Volume2, X } from 'lucide-react'
import type { Artifact, Attachment } from './domain'
import { download } from './domain'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

function useOverlayFocus(onClose: () => void) {
  const ref = useRef<HTMLElement | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const root = ref.current
    root?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); return }
      if (e.key !== 'Tab' || !root) return
      const controls = Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled)'))
      if (!controls.length) { e.preventDefault(); return }
      const first = controls[0], last = controls[controls.length - 1]
      if (e.shiftKey && (document.activeElement === first || document.activeElement === root)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('keydown', onKey, true); previous?.focus() }
  }, [])
  return ref
}

export function FileView({ file, onClose, onEdit }: { file: Attachment; onClose: () => void; onEdit?: () => void }) {
  const type = file.type || ''
  const ref = useOverlayFocus(onClose)
  return <div className="fc-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}><div className="fc-dialog fc-file" ref={ref as React.RefObject<HTMLDivElement>} role="dialog" aria-modal="true" aria-label={`Preview ${file.name}`} tabIndex={-1}><header><strong>{file.name}</strong><button aria-label="Close preview" onClick={onClose}><X /></button></header>{file.url ? type.startsWith('image/') ? <img src={file.url} alt={file.name} /> : type.startsWith('video/') ? <video controls src={file.url} /> : type.startsWith('audio/') ? <audio controls src={file.url} /> : type === 'application/pdf' ? <iframe title={file.name} src={file.url} /> : type.startsWith('text/') || /\.(md|tsx?|jsx?|json|css|html|csv)$/i.test(file.name) ? <TextPreview file={file} /> : <p>Preview is unavailable for this file type. The file is retained for this browser session.</p> : <p>The file bytes are no longer available after a reload. Attach it again to preview it.</p>}{file.url && <a href={file.url} download={file.name} className="fc-button"><Download size={15} /> Download original</a>}{type.startsWith('image/') && file.url && onEdit && <button className="fc-button" onClick={onEdit}>Draft an image edit request</button>}</div></div>
}
function TextPreview({ file }: { file: Attachment }) {
  const [content, setContent] = useState('Loading preview…')
  useEffect(() => { if (file.url) fetch(file.url).then(r => r.text()).then(s => setContent(s.slice(0, 200000))).catch(() => setContent('Preview unavailable.')) }, [file.url])
  return <pre className="fc-text-preview">{content}</pre>
}

export function ArtifactPanel({ artifact, close, update }: { artifact: Artifact; close: () => void; update: (patch: Partial<Artifact>) => void }) {
  const [view, setView] = useState<'preview' | 'source'>('preview')
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(artifact.content)
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null)
  const [compare, setCompare] = useState(false)
  const revision = artifact.revisions?.find(r => r.version === selectedVersion)
  const content = revision?.content ?? artifact.content
  const originalLines = artifact.content.split('\n')
  const selectedLines = content.split('\n')
  const save = () => download(new Blob([content], { type: 'text/plain' }), artifact.title.replace(/[^\w.-]+/g, '-') + (artifact.kind === 'html' ? '.html' : artifact.kind === 'markdown' ? '.md' : '.txt'))
  return <aside className={'fc-artifact ' + (expanded ? 'expanded' : '')} aria-label="Artifact preview"><header><div><small>WORKSPACE / LOCAL EXAMPLE · V{artifact.version}</small><h2>{artifact.title}</h2></div><button aria-label="Close artifact" onClick={close}><X size={20} /></button></header><div className="fc-toolbar"><button className={view === 'preview' ? 'selected' : ''} onClick={() => setView('preview')}>Preview</button><button className={view === 'source' ? 'selected' : ''} onClick={() => setView('source')}>Source</button><select aria-label="Artifact version" value={selectedVersion ?? artifact.version} onChange={e => { setSelectedVersion(Number(e.target.value) === artifact.version ? null : Number(e.target.value)); setEditing(false); setCompare(false) }}><option value={artifact.version}>Version {artifact.version} · current</option>{[...(artifact.revisions || [])].reverse().map(r => <option value={r.version} key={r.version}>Version {r.version}</option>)}</select>{revision && <button onClick={() => { setCompare(!compare); setView('source') }} aria-pressed={compare}>Compare</button>}<span /><button title="Copy source" onClick={() => void navigator.clipboard.writeText(content)}>Copy</button><button title="Download" onClick={save}><Download size={16} /></button><button title="Toggle full screen" onClick={() => setExpanded(!expanded)}><Maximize2 size={16} /></button></div><div className="fc-artifact-body">{editing ? <textarea aria-label="Edit artifact source" value={draft} onChange={e => setDraft(e.target.value)} /> : compare && revision ? <div className="fc-version-diff" aria-label="Version comparison"><h3>Version {revision.version} compared with current</h3><pre>{selectedLines.map((line, i) => <div key={'old-' + i} className={line === originalLines[i] ? '' : 'removed'}>{line === originalLines[i] ? '  ' : '− '}{line || ' '}</div>)}{originalLines.map((line, i) => line === selectedLines[i] ? null : <div key={'new-' + i} className="added">+ {line || ' '}</div>)}</pre></div> : view === 'source' ? <pre>{content}</pre> : artifact.kind === 'html' ? <iframe title="Isolated HTML preview" sandbox="" srcDoc={content} /> : artifact.kind === 'markdown' ? <div className="fc-prose"><ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown></div> : artifact.kind === 'chart' ? <div className="fc-chart">{content.split(',').map((item, i) => <div key={i}><i style={{ height: `${Math.max(5, Math.min(100, Number(item) || 5))}%` }} /><span>{i + 1}</span></div>)}</div> : artifact.kind === 'table' ? <table className="fc-data-table"><tbody>{content.split('\n').map((row, i) => <tr key={i}>{row.split(',').map((cell, j) => i === 0 ? <th key={j}>{cell}</th> : <td key={j}>{cell}</td>)}</tr>)}</tbody></table> : artifact.kind === 'diagram' ? <div className="fc-diagram">{content.split('→').map((step, i) => <div key={i}>{step.trim()}</div>)}</div> : <pre>{content}</pre>}</div><footer><span>Local example · v{selectedVersion ?? artifact.version}</span>{editing ? <><button onClick={() => { setEditing(false); setDraft(content) }}>Cancel</button><button onClick={() => { if (draft !== artifact.content) update({ content: draft, version: artifact.version + 1, revisions: [...(artifact.revisions || []), { version: artifact.version, content: artifact.content, at: Date.now() }] }); setEditing(false); setSelectedVersion(null); setCompare(false); setView('preview') }}>Save version</button></> : <>{revision && <button onClick={() => { update({ content: revision.content, version: artifact.version + 1, revisions: [...(artifact.revisions || []), { version: artifact.version, content: artifact.content, at: Date.now() }] }); setSelectedVersion(null); setCompare(false) }}>Restore as new version</button>}<button onClick={() => { setSelectedVersion(null); setDraft(artifact.content); setEditing(true); setView('source') }}>Edit source</button><button onClick={() => update({ saved: !artifact.saved })}>{artifact.saved ? 'Saved to library' : 'Save to library'}</button></>}</footer></aside>
}

export function VoiceMode({ close }: { close: () => void }) {
  const focus = useOverlayFocus(close)
  const [status, setStatus] = useState<'idle' | 'requesting' | 'listening' | 'paused' | 'muted' | 'speaking' | 'processing' | 'unsupported' | 'error'>('idle')
  const [level, setLevel] = useState(0)
  const [transcript, setTranscript] = useState(false)
  const [prefs, setPrefs] = useState(false)
  const [error, setError] = useState('')
  const media = useRef<MediaStream | null>(null)
  const audio = useRef<AudioContext | null>(null)
  const frame = useRef<number>(0)
  const stop = () => { cancelAnimationFrame(frame.current); media.current?.getTracks().forEach(t => t.stop()); media.current = null; void audio.current?.close(); audio.current = null; window.speechSynthesis?.cancel(); setLevel(0) }
  useEffect(() => () => { cancelAnimationFrame(frame.current); media.current?.getTracks().forEach(t => t.stop()); void audio.current?.close(); window.speechSynthesis?.cancel() }, [])
  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia) { setStatus('unsupported'); return }
    setStatus('requesting'); setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      media.current = stream
      const ctx = new AudioContext(); audio.current = ctx
      const source = ctx.createMediaStreamSource(stream); const analyser = ctx.createAnalyser(); analyser.fftSize = 256; source.connect(analyser)
      const samples = new Uint8Array(analyser.frequencyBinCount)
      const tick = () => { analyser.getByteFrequencyData(samples); setLevel(samples.reduce((sum, n) => sum + n, 0) / samples.length / 255); frame.current = requestAnimationFrame(tick) }
      tick(); setStatus('listening')
      stream.getAudioTracks()[0]?.addEventListener('ended', () => { stop(); setStatus('idle') }, { once: true })
    } catch (e) { setError(e instanceof Error ? e.message : 'Microphone access failed'); setStatus('error') }
  }
  const toggleMute = () => { const track = media.current?.getAudioTracks()[0]; if (track) { track.enabled = !track.enabled; setStatus(track.enabled ? 'listening' : 'muted') } }
  const speak = () => { if (!('speechSynthesis' in window)) { setError('Browser speech synthesis is unavailable'); return } stop(); setStatus('processing'); const phrase = new SpeechSynthesisUtterance('This is a browser voice demonstration. No Fathom model is connected.'); phrase.onstart = () => setStatus('speaking'); phrase.onend = () => setStatus('idle'); phrase.onerror = () => { setStatus('error'); setError('Browser speech playback failed') }; window.speechSynthesis.speak(phrase) }
  return <div className="fc-overlay fc-voice-overlay"><section className="fc-voice" ref={focus as React.RefObject<HTMLElement>} role="dialog" aria-modal="true" aria-label="Voice mode" tabIndex={-1}><header><span>FATHOM / VOICE PREVIEW</span><button aria-label="Exit voice mode" onClick={() => { stop(); close() }}><X /></button></header><div className="fc-voice-center"><div className="fc-orb" style={{ transform: `scale(${1 + level * .35})` }}><div /></div><h2>{({ idle: 'A space to speak.', requesting: 'Requesting microphone…', listening: 'Listening locally', paused: 'Session paused', muted: 'Microphone muted', processing: 'Preparing browser audio…', speaking: 'Playing a browser sample', unsupported: 'Microphone unavailable', error: 'Could not start microphone' })[status]}</h2><p>{error || 'This browser demo visualizes microphone input. No audio is sent to Fathom or transcribed by an AI.'}</p></div><div className="fc-voice-controls">{status === 'idle' || status === 'error' || status === 'unsupported' ? <button onClick={() => void start()}><Mic /> Start microphone</button> : <><button disabled={status === 'requesting' || status === 'processing' || status === 'speaking'} onClick={toggleMute}>{status === 'muted' ? <MicOff /> : <Mic />} {status === 'muted' ? 'Unmute' : 'Mute'}</button><button onClick={() => { if (status === 'paused') void start(); else { stop(); setStatus('paused') } }}>{status === 'paused' ? <Play /> : <Pause />} {status === 'paused' ? 'Resume' : 'Pause'}</button><button onClick={() => { stop(); setStatus('idle') }}>End</button></>}<button onClick={speak}><Volume2 /> Play sample</button><button onClick={() => setTranscript(!transcript)}>Transcript</button><button onClick={() => setPrefs(!prefs)}>Preferences</button></div>{transcript && <p className="fc-voice-note">No transcript is available. Speech recognition requires a future voice service.</p>}{prefs && <p className="fc-voice-note">Audio input: browser microphone · output: optional browser speech sample. This is not an AI voice session.</p>}</section></div>
}

export function VoiceNoteButton({ onRecorded, onStatus }: { onRecorded: (file: File) => void; onStatus: (message: string) => void }) {
  const [recording, setRecording] = useState(false)
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  useEffect(() => () => { recorder.current?.stop(); stream.current?.getTracks().forEach(t => t.stop()) }, [])
  const toggle = async () => {
    if (recording) { recorder.current?.stop(); setRecording(false); return }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { onStatus('Voice note recording is unsupported in this browser.'); return }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true })
      const chunks: Blob[] = []
      const media = new MediaRecorder(stream.current); recorder.current = media
      media.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      media.onstop = () => { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; if (chunks.length) onRecorded(new File(chunks, `voice-note-${Date.now()}.webm`, { type: media.mimeType || 'audio/webm' })) }
      media.start(); setRecording(true); onStatus('Recording a local voice note. Tap Stop note to attach it. No audio is uploaded.')
    } catch { onStatus('Microphone access was denied or unavailable.') }
  }
  return <button title={recording ? 'Stop voice note' : 'Record voice note'} aria-label={recording ? 'Stop voice note' : 'Record voice note'} onClick={() => void toggle()}>{recording ? <Square size={16} /> : <Mic size={17} />}{recording ? 'Stop note' : 'Note'}</button>
}
