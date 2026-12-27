import { useEffect, useRef, useState } from 'react'
import { Pause, Play, Square, Volume2, X } from 'lucide-react'
import { speechCapability, voices } from '../../shared/speech.mjs'
import type { CatalogModel } from './Providers'
import type { Preferences } from './domain'
import { useVoiceMicrophone } from './useVoiceMicrophone'
import { capture, playback, problem, recognitionAPI, type SpeechConfig } from './speech'

export function SpeechSettings({settings,models,change}:{settings:Preferences;models:CatalogModel[];change:(values:Partial<Preferences>)=>void}) {
  const [testStatus,setTestStatus] = useState('')
  const test = useRef<ReturnType<typeof playback>|null>(null)
  useEffect(()=>()=>test.current?.stop(),[])
  const [installed,setInstalled] = useState<SpeechSynthesisVoice[]>([])
  useEffect(()=>{
    const engine = window.speechSynthesis
    const update = ()=>setInstalled(engine?.getVoices() || [])
    update()
    engine?.addEventListener?.('voiceschanged',update)
    return ()=>engine?.removeEventListener?.('voiceschanged',update)
  },[])
  return <>
    {(['recognition','synthesis'] as const).map(key=>{
      const input = key==='recognition'
      const available = models.filter(m=>speechCapability(m.providerId,m.category,m.capabilities)===(input?'transcribe':'speak'))
      const native = input ? !!recognitionAPI() : !!window.speechSynthesis
      return <label className="fv-setting" key={key}>{input?'Speech recognition':'Spoken responses'}
        <select value={settings[key] || ''} onChange={e=>change(input ? {recognition:e.target.value} :
          {synthesis:e.target.value,voice:e.target.value?'alloy':'Browser default'})}>
          <option value="">Browser{native?'':' · unavailable'}</option>
          {settings[key] && !available.some(m=>m.id===settings[key]) && <option value={settings[key]} disabled>Disconnected model</option>}
          {available.map(m=><option key={m.id} value={m.id}>{m.name} · {m.provider}</option>)}
        </select>
      </label>
    })}
    <label className="fv-setting">Preferred voice<select value={settings.voice} onChange={e=>change({voice:e.target.value})}>
      {settings.synthesis ? voices.map(v=><option key={v}>{v}</option>) : <>
        <option>Browser default</option>
        {installed.map((v,i)=><option key={i} value={v.voiceURI}>{v.name} · {v.lang}</option>)}
      </>}
    </select></label>
    {!settings.synthesis && <><button type="button" onClick={()=>{test.current?.stop();const job=playback('This is a Fathom voice test.',{client:null,settings});test.current=job;setTestStatus('Testing device speech…');void job.done.then(()=>{if(test.current===job)setTestStatus('Playback finished. If you heard nothing, check device media volume and text-to-speech settings.')},e=>{if(test.current===job)setTestStatus(problem(e))})}}>Test device speaker</button><p role="status">{testStatus}</p></>}
    <p>Browser speech may use your browser’s online services. Connected providers receive your recording or spoken text and may charge per request. Voices are synthesized. Save account settings to sync these choices.</p>
  </>
}

export function Wave() {
  return <span className="fv-wave" aria-hidden="true">{Array.from({length:24},(_,i)=><i key={i}/>)}</span>
}

export function Dictation({config,done,cancel,fail}:{config:SpeechConfig;done:(text:string)=>void;cancel:()=>void;fail:(reason:string)=>void}) {
  const mic = useVoiceMicrophone()
  const current = useRef<ReturnType<typeof capture>|null>(null)
  const [phase,setPhase] = useState('Connecting…')
  const [seconds,setSeconds] = useState(0)
  useEffect(()=>{
    const controller = new AbortController()
    const hide = ()=>{ if (document.hidden) { controller.abort(); cancel() } }
    document.addEventListener('visibilitychange',hide)
    const timeout = window.setTimeout(()=>fail('Microphone permission timed out.'),20000)
    let interval = 0
    void (config.settings.recognition ? mic.start() : Promise.resolve(null)).then(async stream=>{
      clearTimeout(timeout)
      if ((config.settings.recognition && !stream) || controller.signal.aborted) return
      setPhase('Recording')
      const start = Date.now()
      interval = window.setInterval(()=>setSeconds(Math.floor((Date.now()-start)/1000)),250)
      current.current = capture(stream,config,controller.signal,()=>{
        clearInterval(interval)
        setPhase('Transcribing…')
        if (config.settings.recognition) mic.stop()
      })
      try {
        const text = await current.current.text
        if (!controller.signal.aborted) done(text)
      } catch (e) { if (!controller.signal.aborted) fail(problem(e)) }
    })
    return ()=>{ document.removeEventListener('visibilitychange',hide); controller.abort(); clearTimeout(timeout); clearInterval(interval) }
  },[])
  useEffect(()=>{ if (mic.error) fail(mic.error) },[mic.error])
  return <div className="fv-recording" ref={mic.canvas}>
    <span role="status">{phase} {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span>
    <Wave/>
    <button disabled={phase!=='Recording'} aria-label="Stop recording" onClick={()=>current.current?.stop()}><Square size={16}/> Stop</button>
    <button aria-label="Cancel recording" onClick={cancel}><X size={16}/> Cancel</button>
  </div>
}

export function useReader(config:SpeechConfig, route:string, fail:(reason:string)=>void) {
  const active = useRef<ReturnType<typeof playback>|null>(null)
  const [id,setId] = useState('')
  const [paused,setPaused] = useState(false)
  const stop = ()=>{
    active.current?.stop()
    active.current = null
    setId('')
    setPaused(false)
  }
  useEffect(()=>stop,[route])
  function read(key:string,text:string,privateReply=false) {
    stop()
    const output = playback(text,config,privateReply)
    active.current = output
    setId(key)
    void output.done.catch(e=>{ if (active.current===output) fail(problem(e)) })
      .finally(()=>{ if (active.current===output) stop() })
  }
  function controls(key:string,text:string,privateReply=false) {
    if (key!==id) return <button title="Read aloud" aria-label="Read aloud" onClick={()=>read(key,text,privateReply)}><Volume2 size={16}/></button>
    return <>
      <button aria-label={paused?'Resume reading':'Pause reading'} onClick={()=>{active.current?.pause(!paused);setPaused(!paused)}}>
        {paused?<Play size={15}/>:<Pause size={15}/>}
      </button>
      <button aria-label="Stop reading" onClick={stop}><Square size={15}/></button>
    </>
  }
  return {controls,stop}
}
