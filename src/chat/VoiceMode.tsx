import { Wave } from './SpeechControls'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, RefObject } from 'react'
import { AudioLines, Camera, Check, ChevronDown, FileText, Image, Mic, MicOff, PhoneOff, Plus, Volume2, VolumeX, X } from 'lucide-react'
import type { ModelOption } from './Providers'
import type { Attachment } from './domain'
import { supportsRecognitionTrack } from './speech'
import VoiceCamera from './VoiceCamera'
import { voiceAttachmentSource } from './voice-attachments'
import type { VoiceContext, VoiceTransport, VoiceTurn } from './voice-transport'
import useVoiceConnection from './useVoiceConnection'
import { useVoiceMicrophone } from './useVoiceMicrophone'
import './voice.css'

type Props = {
  models: ModelOption[]
  close(): void
  context: VoiceContext
  selectModel(model: string): void
  favorites: readonly string[]
  reducedMotion: boolean
  outputVolume: number
  online: boolean
  addFiles(files: FileList | File[], imagesOnly?: boolean): string
  removeFile(file: Attachment): void
  nativeRecognition?: boolean
  transport?: VoiceTransport
  onTurn?: (turn: VoiceTurn) => void
}

function Preview({ file, close }: { file: Attachment; close: () => void }) {
  const image = file.type.startsWith('image/')
  const textLike = file.type.startsWith('text/') || /\.(txt|md|csv|json|py|tsx?|jsx?)$/i.test(file.name)
  const [text, setText] = useState('')
  const [badImage, setBadImage] = useState(false)
  useEffect(() => {
    let live = true
    const source = voiceAttachmentSource(file)
    if (textLike && source) void source.slice(0, 16000).text().then(value => { if (live) setText(value || 'Empty document.') }, () => { if (live) setText('Preview is unavailable.') })
    return () => { live = false }
  }, [file, textLike])
  return <div className="fv-inspector" role="group" aria-label={`Preview ${file.name}`}>
    <div className="fv-inspector-head"><strong>{file.name}</strong><button type="button" autoFocus aria-label="Close attachment preview" onClick={close}><X size={17} /></button></div>
    {image && file.url && !badImage ? <img src={file.url} alt={file.name} onError={() => setBadImage(true)} />
      : file.url && file.type === 'application/pdf' ? <iframe title={`PDF preview: ${file.name}`} src={file.url} sandbox="" />
      : file.url && file.type.startsWith('video/') ? <video controls playsInline src={file.url} />
      : file.url && file.type.startsWith('audio/') ? <audio controls src={file.url} />
      : textLike && voiceAttachmentSource(file) ? <pre tabIndex={0}>{text || 'Loading preview…'}</pre>
      : <p>Inline preview isn’t available for this file.</p>}
    {file.url && <a download={file.name} href={file.url}>Download original</a>}
  </div>
}

export default function VoiceMode({ models, close, context, selectModel, favorites, reducedMotion, outputVolume, online, addFiles, removeFile, transport, onTurn, nativeRecognition = false }: Props) {
  const [open, setOpen] = useState<'attach' | 'model' | null>(null)
  const [query, setQuery] = useState('')
  const [camera, setCamera] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [speakerMuted, setSpeakerMuted] = useState(false)
  const [playBlocked, setPlayBlocked] = useState(false)
  const dialog = useRef<HTMLElement>(null)
  const micButton = useRef<HTMLButtonElement>(null)
  const caption = useRef<HTMLDivElement>(null)
  const modelAnchor = useRef<HTMLDivElement>(null)
  const attachAnchor = useRef<HTMLDivElement>(null)
  const firstAttachment = useRef<HTMLButtonElement>(null)
  const thumbnailTrigger = useRef<HTMLButtonElement | null>(null)
  const photos = useRef<HTMLInputElement>(null)
  const documents = useRef<HTMLInputElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const modelMenu = useId()
  const attachMenu = useId()
  const mic = useVoiceMicrophone()
  const [nativeEnabled,setNativeEnabled] = useState(false)
  const [nativeStarted,setNativeStarted] = useState(false)
  const micState = nativeRecognition && mic.state!=='requesting' ? nativeEnabled ? 'live' : nativeStarted ? 'muted' : 'idle' : mic.state
  const heard = useRef(false)
  const voice = useVoiceConnection(transport, mic.stream.current, online, context, onTurn, nativeRecognition && nativeEnabled, nativeRecognition && nativeStarted)
  useEffect(()=>{ if(caption.current)caption.current.scrollTop=caption.current.scrollHeight },[voice.transcript])
  useEffect(()=>{
    voice.working.current?.setSpeakerMuted?.(speakerMuted)
  },[speakerMuted,voice.phase])
  useEffect(()=>{
    if (!transport || voice.phase!=='listening' || !mic.speaking) return
    // The meter holds speech for 350ms. Wait another 650ms after it drops.
    heard.current = true
  },[mic.speaking,voice.phase,transport])
  useEffect(()=>{
    if (voice.phase!=='listening' || micState!=='live') { heard.current=false; return }
    if (!heard.current || mic.speaking) return
    const timer = window.setTimeout(()=>voice.working.current?.finishInput?.(),650)
    return ()=>clearTimeout(timer)
  },[mic.speaking,micState,voice.phase])
  useEffect(()=>{
    if (micState!=='requesting') return
    const timer = window.setTimeout(mic.timeout,20000)
    return ()=>clearTimeout(timer)
  },[micState])
  useEffect(()=>{
    if (!nativeRecognition && voice.phase==='error' && micState==='live') mic.toggle()
  },[voice.phase])
  useEffect(()=>{
    const hide = ()=>{ if (document.hidden) { mic.stop(); close() } }
    document.addEventListener('visibilitychange',hide)
    return ()=>document.removeEventListener('visibilitychange',hide)
  },[close])
  const activeFile = context.attachments.find(a => a.id === preview)
  const selected = models.find(m => m.id === context.model)
  const options = useMemo(() => models
    .filter(m => `${m.name} ${m.provider} ${m.category}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id))), [models, favorites, query])

  const playOutput = () => {
    if (audio.current?.srcObject) void audio.current.play().then(() => setPlayBlocked(false), () => setPlayBlocked(true))
  }
  useEffect(() => {
    const element = audio.current
    if (!element) return
    let current = true
    element.srcObject = voice.output
    if (voice.output) void element.play().then(() => { if (current) setPlayBlocked(false) }, () => { if (current) setPlayBlocked(true) })
    else setPlayBlocked(false)
    return () => { current = false; if (element.srcObject) element.pause(); element.srcObject = null }
  }, [voice.output])
  useEffect(() => {
    if (audio.current) { audio.current.muted = speakerMuted; audio.current.volume = Math.max(0, Math.min(1, outputVolume / 100)) }
  }, [speakerMuted, outputVolume])

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    micButton.current?.focus({ preventScroll: true })
    return () => (previous?.isConnected ? previous : document.querySelector<HTMLElement>('[data-fv-entry]'))?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    if (open === 'attach') firstAttachment.current?.focus()
    if (!open) return
    const outside = (event: PointerEvent) => {
      const anchor = open === 'attach' ? attachAnchor : modelAnchor
      if (!anchor.current?.contains(event.target as Node)) setOpen(null)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const dismissAttachmentMenu = () => {
    setOpen(null)
    attachAnchor.current?.querySelector('button')?.focus()
  }
  const closeCamera = () => { setCamera(false); attachAnchor.current?.querySelector('button')?.focus() }
  const closePreview = () => { setPreview(null); thumbnailTrigger.current?.focus() }
  const closeSession = () => { mic.stop(); close() }
  const choose = (picker: RefObject<HTMLInputElement | null>) => { dismissAttachmentMenu(); picker.current?.click() }
  const addSelection = (event: ChangeEvent<HTMLInputElement>, imagesOnly: boolean) => {
    if (event.currentTarget.files?.length) setNotice(addFiles(event.currentTarget.files, imagesOnly))
    event.currentTarget.value = ''
  }
  const toggleMic = async () => {
    if (nativeRecognition) {
      if (!nativeStarted && supportsRecognitionTrack()) await mic.start()
      if (voice.phase==='error') { setNativeEnabled(true); voice.retry(); return }
      setNativeStarted(true);setNativeEnabled(v=>!v);return
    }
    if (voice.phase==='error') {
      if (micState==='muted') mic.toggle()
      voice.retry()
      return
    }
    const enabled = mic.toggle()
    if (enabled === undefined) await mic.start()
    else voice.working.current?.setMicrophoneEnabled(enabled)
  }

  const mode = micState === 'requesting' || voice.phase === 'connecting' ? 'connecting'
    : micState === 'error' || voice.phase === 'error' ? 'error'
    : transport && voice.phase === 'playback-blocked' ? 'playback-blocked'
    : micState === 'muted' && voice.phase!=='speaking' && voice.phase!=='processing' ? 'muted'
    : transport && voice.phase === 'speaking' ? 'speaking'
    : transport && voice.phase === 'transcribing' ? 'transcribing'
    : transport && voice.phase === 'processing' ? 'processing'
    : micState === 'muted' ? 'muted'
    : (mic.speaking || (nativeRecognition && !!voice.transcript.interim && voice.phase==='listening')) ? 'input'
    : micState === 'live' ? 'listening' : 'idle'
  const headline = {
    idle: 'Ready when you are', connecting: micState === 'requesting' ? 'Allow microphone access' : 'Connecting to Fathom',
    listening: transport && voice.phase === 'listening' ? 'Listening' : 'Listening on this device',
    transcribing:'Transcribing…', input: 'You’re speaking', muted: 'Microphone muted', processing: 'Fathom is thinking',
    speaking: 'Fathom is speaking', 'playback-blocked':'Audio ready to play', error: micState === 'error' ? 'Microphone unavailable' : 'Voice paused',
  }[mode]
  const detail = (!nativeRecognition && mic.error) || voice.error || (voice.phase==='playback-blocked' ? 'Tap Enable playback. The generated audio is ready; this does not request it again.' : !online
    ? 'You’re offline. Local controls and attachments still work.'
    : !transport ? 'AI voice isn’t connected. Audio stays on this device.' : micState==='idle' ? 'Tap the mic to start. Speech is sent automatically. Selected providers may charge. Browser speech may use online services.' :
      voice.phase==='speaking' ? 'Tap Interrupt response to speak again.' : context.attachments.length ? 'Draft attachments stay in the composer. Only speech is sent.' : '')
  const micLabel = { idle: 'Enable microphone', requesting: 'Waiting for microphone', live: 'Mute microphone', muted: 'Unmute microphone', error: 'Retry microphone' }[micState]

  return <div className="fc-overlay fv-overlay">
    <section className="fv-panel" ref={dialog} role="dialog" aria-modal="true" aria-label="Voice mode" tabIndex={-1}
      data-motion={reducedMotion ? 'reduced' : undefined} data-phase={mode} data-native={nativeRecognition} data-offline={!online} data-speaker-muted={speakerMuted}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault(); event.stopPropagation()
          if (open === 'attach') dismissAttachmentMenu()
          else if (open === 'model') { setOpen(null); modelAnchor.current?.querySelector('button')?.focus() }
          else if (camera) closeCamera()
          else if (activeFile) closePreview()
          else closeSession()
        }
        if (event.key === 'Tab') {
          const items = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not([hidden]), a[href], [tabindex="0"]') || [])]
            .filter(item => !item.closest('[hidden]') && item.getClientRects().length > 0)
          if (!items.length) { event.preventDefault(); return }
          const first = items[0], last = items[items.length - 1]
          if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
        }
      }}>
      <div className="fv-top">
        <div className="fv-wordmark"><AudioLines size={17} aria-hidden="true" /><span>FATHOM<span> / VOICE</span></span></div>
        <div className="fv-model" ref={modelAnchor}>
          <button type="button" className="fv-model-trigger" aria-label={`Voice model: ${selected?.name || 'Choose model'}`} aria-expanded={open === 'model'} aria-controls={modelMenu}
            onClick={() => { setQuery(''); setOpen(value => value === 'model' ? null : 'model') }}>
            <span>{selected?.name || 'Choose model'}</span><ChevronDown size={15} aria-hidden="true" />
          </button>
          {open === 'model' && <div className="fc-model-dropdown fv-model-dropdown" id={modelMenu} aria-label="Voice models">
            <input autoFocus aria-label="Search models" placeholder="Search models or providers" value={query} onChange={event => setQuery(event.target.value)} />
            {transport && micState==='live' && <p>Mute the microphone to switch models.</p>}
            {options.map(model => <button type="button" key={model.id} className="fc-option" disabled={!model.available || (!!transport && micState==='live')} title={transport && micState==='live' ? 'Mute the microphone before changing the model' : undefined} aria-current={model.id === context.model || undefined}
              onClick={() => { selectModel(model.id); setOpen(null); modelAnchor.current?.querySelector('button')?.focus() }}>
              <span><strong>{model.name}</strong><small>{model.provider} · {model.category}</small></span>
              {model.id === context.model ? <Check size={16} aria-label="Selected" /> : !model.available && <small>Not connected</small>}
            </button>)}
            {!options.length && <p>No matching models.</p>}
          </div>}
        </div>
      </div>
      <div className="fv-stage">
        <div className="fv-orb" ref={mic.canvas} data-output-active={mode === 'speaking'} aria-hidden="true"><div className="fv-orbit" /><div className="fv-core" /><div className="fv-glint" /><Wave/></div>
        <div className="fv-state" role="status"><span className="fv-indicator" />{headline}</div>
        {detail && <p>{detail}</p>}
        {transport && micState!=='idle' && !detail && <div className="fv-transcript" ref={caption} aria-label="Live transcript" aria-live="polite">
          {voice.transcript.final || voice.transcript.interim ? <>{voice.transcript.final}{voice.transcript.final && voice.transcript.interim ? ' ' : ''}<span className="fv-interim">{voice.transcript.interim}</span></> : <span className="fv-interim">{mode==='listening' || mode==='input' ? '…' : ''}</span>}
        </div>}
        {voice.phase === 'error' && transport && <button type="button" onClick={toggleMic}>Retry connection</button>}
        {transport && (voice.phase === "speaking" || voice.phase==='playback-blocked') && <button type="button" onClick={() => voice.working.current?.interrupt()}>Interrupt response</button>}
        {voice.phase==='playback-blocked' && !speakerMuted && <button type="button" onClick={()=>voice.working.current?.resumeOutput?.()}>Enable playback</button>}
        {playBlocked && !speakerMuted && <button type="button" onClick={playOutput}>Enable audio playback</button>}
        {camera && <VoiceCamera close={closeCamera} capture={file => { setNotice(addFiles([file], true)); closeCamera() }} />}
        {activeFile && <Preview key={activeFile.id} file={activeFile} close={closePreview} />}
      </div>
      <div className="fv-bottom">
        {!!context.attachments.length && <ul className="fv-attachments" aria-label="Voice attachments">
          {context.attachments.map(file => <li key={file.id}>
            <button type="button" aria-label={`Preview ${file.name}`} onClick={event => { thumbnailTrigger.current = event.currentTarget; setCamera(false); setPreview(file.id) }}>
              {file.type.startsWith('image/') && file.url ? <img src={file.url} alt="" /> : <FileText size={16} aria-hidden="true" />}
              <span>{file.name}<small>{file.size >= 1048576 ? `${(file.size / 1048576).toFixed(1)} MB` : `${Math.ceil(file.size / 1024)} KB`}</small></span>
            </button>
            <button type="button" aria-label={`Remove ${file.name}`} onClick={() => { if (preview === file.id) setPreview(null); removeFile(file); attachAnchor.current?.querySelector('button')?.focus() }}><X size={15} /></button>
          </li>)}
        </ul>}
        {notice && <p className="fv-notice" role="status">{notice}</p>}
        <div className="fv-controls">
          <div className="fv-left">
            <div className="fv-attach-anchor" ref={attachAnchor}>
              <button type="button" className="fv-control" aria-label="Add attachment" title="Add attachment" aria-expanded={open === 'attach'} aria-controls={attachMenu} onClick={() => { setNotice(''); setOpen(value => value === 'attach' ? null : 'attach') }}><Plus size={20} /></button>
              {open === 'attach' && <div className="fv-attach-menu" id={attachMenu} aria-label="Attachment options">
                <button type="button" ref={firstAttachment} onClick={() => choose(photos)}><Image size={17} /> Upload picture</button>
                <button type="button" onClick={() => { dismissAttachmentMenu(); setPreview(null); setCamera(true) }}><Camera size={17} /> Take picture</button>
                <button type="button" onClick={() => choose(documents)}><FileText size={17} /> Upload file</button>
              </div>}
              <input ref={photos} type="file" hidden multiple accept="image/*" aria-label="Select pictures" onChange={event => addSelection(event, true)} />
              <input ref={documents} type="file" hidden multiple aria-label="Select files" onChange={event => addSelection(event, false)} />
            </div>
            <button type="button" className="fv-control" title={speakerMuted ? 'Unmute speaker' : 'Mute speaker'} aria-label={speakerMuted ? 'Unmute speaker' : 'Mute speaker'} aria-pressed={speakerMuted}
              onClick={() => { if (audio.current) audio.current.muted = !speakerMuted; setSpeakerMuted(!speakerMuted); if (speakerMuted && playBlocked) playOutput() }}>
              {speakerMuted ? <VolumeX size={19} /> : <Volume2 size={19} />}
            </button>
          </div>
          <button type="button" className="fv-control fv-mic" ref={micButton} aria-label={micLabel} title={micLabel} aria-pressed={micState === 'muted'} disabled={micState === 'requesting'} onClick={() => void toggleMic()}>
            {micState === 'live' || micState === 'idle' || micState === 'requesting' ? <Mic size={23} /> : <MicOff size={23} />}
          </button>
          <button type="button" className="fv-control fv-end" aria-label="End voice session" title="End voice session" onClick={closeSession}><PhoneOff size={18} /><span>End</span></button>
        </div>
      </div>
      <audio ref={audio} aria-hidden="true" />
    </section>
  </div>
}
