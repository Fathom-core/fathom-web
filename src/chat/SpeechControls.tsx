import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Pause, Play, Square, Volume2, X } from 'lucide-react'
import { athenaRef } from './athena'
import { speechCapability, voices } from '../../shared/speech.mjs'
import type { CatalogModel } from './Providers'
import type { Preferences } from './domain'
import { useVoiceMicrophone } from './useVoiceMicrophone'
import { capture, continuousDictation, playback, problem, recognitionAPI, type SpeechConfig } from './speech'

export function SpeechSettings({settings,models,change,athenaAvailable=false,client=null}:{settings:Preferences;models:CatalogModel[];change:(values:Partial<Preferences>)=>void;athenaAvailable?:boolean;client?:SpeechConfig['client']}) {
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
          {synthesis:e.target.value,voice:e.target.value===athenaRef?'athena':e.target.value?'alloy':'Browser default'})}>
          <option value="">Browser{native?'':' · unavailable'}</option>
          {!input&&athenaAvailable&&<option value={athenaRef}>Athena · Fathom (private pilot)</option>}
          {settings[key] && !(settings[key]===athenaRef&&athenaAvailable) && !available.some(m=>m.id===settings[key]) && <option value={settings[key]} disabled>Disconnected model</option>}
          {available.map(m=><option key={m.id} value={m.id}>{m.name} · {m.provider}</option>)}
        </select>
      </label>
    })}
    <label className="fv-setting">Preferred voice<select value={settings.voice} onChange={e=>change({voice:e.target.value})}>
      {settings.synthesis===athenaRef?<option value="athena">Athena</option>:settings.synthesis ? voices.map(v=><option key={v}>{v}</option>) : <>
        <option>Browser default</option>
        {installed.map((v,i)=><option key={i} value={v.voiceURI}>{v.name} · {v.lang}</option>)}
      </>}
    </select></label>
    {!settings.synthesis && <><button type="button" onClick={()=>{test.current?.stop();const job=playback('This is a Fathom voice test.',{client:null,settings});test.current=job;setTestStatus('Testing device speech…');void job.done.then(()=>{if(test.current===job)setTestStatus('Playback finished. If you heard nothing, check device media volume and text-to-speech settings.')},e=>{if(test.current===job)setTestStatus(problem(e))})}}>Test device speaker</button><p role="status">{testStatus}</p></>}
    {settings.synthesis===athenaRef&&athenaAvailable&&client&&<><button type="button" onClick={()=>{test.current?.stop();const job=playback('Hi, I’m Athena, your voice in Fathom.',{client,settings});test.current=job;setTestStatus('Testing Athena…');void job.done.then(()=>{if(test.current===job)setTestStatus('Playback finished.')},e=>{if(test.current===job)setTestStatus(problem(e))})}}>Test Athena voice</button><p role="status">{testStatus}</p></>}
    {settings.synthesis===athenaRef&&<p>Athena speaks ordinary responses using Cloudflare's Aura-2. Text is sent to Cloudflare; the private daily allowance applies. Private context uses an installed local voice.</p>}
    <p>Browser speech may use your browser’s online services. Connected providers receive your recording or spoken text and may charge per request. Voices are synthesized. Save account settings to sync these choices.</p>
  </>
}

export function Wave() {
  return <span className="fv-wave" aria-hidden="true">{Array.from({length:24},(_,i)=><i key={i}/>)}</span>
}

export function Dictation({config,draft,done,cancel,fail}:{config:SpeechConfig;draft:string;done:(text:string,send:boolean)=>void;cancel:()=>void;fail:(reason:string,text:string)=>void}) {
  const mic = useVoiceMicrophone()
  const current = useRef<ReturnType<typeof capture>|null>(null)
  const [phase,setPhase] = useState('Connecting…')
  const [seconds,setSeconds] = useState(0)
  const [final,setFinal] = useState('')
  const [interim,setInterim] = useState('')
  const finalRef=useRef('')
  const send=useRef(false)
  const scroll=useRef<HTMLDivElement>(null)
  const native=!config.settings.recognition
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight},[final,interim])
  useEffect(()=>{
    const controller = new AbortController()
    const hide = ()=>{ if (document.hidden && !controller.signal.aborted) { controller.abort(); mic.stop(); fail('Recording paused when the page was hidden. Review your transcript and restart when ready.',finalRef.current) } }
    document.addEventListener('visibilitychange',hide)
    const timeout = native ? undefined : window.setTimeout(()=>{controller.abort();mic.stop();fail('Microphone permission timed out.',finalRef.current)},20000)
    let interval = 0
    void (native ? Promise.resolve(null) : mic.start()).then(async stream=>{
      clearTimeout(timeout)
      if ((!native && !stream) || controller.signal.aborted) return
      const listening=()=>{
        if(controller.signal.aborted)return
        setPhase('Listening')
        const start = Date.now()
        interval = window.setInterval(()=>setSeconds(Math.floor((Date.now()-start)/1000)),250)
      }
      if(!native)listening()
      current.current = native ? continuousDictation(controller.signal,(confirmed,partial)=>{
        finalRef.current=confirmed;setFinal(confirmed);setInterim(partial)
      },false,()=>{},listening) : capture(stream,config,controller.signal,()=>{
        clearInterval(interval);setPhase('Transcribing…');mic.stop()
      })
      try {
        const text = await current.current.text
        if (!controller.signal.aborted) done(text,send.current)
      } catch (e) { if (!controller.signal.aborted) fail(problem(e),finalRef.current) }
    })
    return ()=>{ document.removeEventListener('visibilitychange',hide); controller.abort(); clearTimeout(timeout); clearInterval(interval) }
  },[])
  useEffect(()=>{ if (mic.error) fail(mic.error,finalRef.current) },[mic.error])
  const finish=(shouldSend:boolean)=>{
    if(phase!=='Listening')return
    send.current=shouldSend;setPhase('Transcribing…');current.current?.stop()
  }
  return <div className="fv-recording fc-composer" ref={mic.canvas} data-listening={phase==='Listening'} data-native={native}>
    <div className="fv-transcript" ref={scroll} role="textbox" aria-label="Live transcript" aria-readonly="true">
      {draft && <span>{draft} </span>}{final && <span>{final} </span>}{interim && <span className="fv-interim">{interim}</span>}
      {!draft&&!final&&!interim&&<span className="fv-interim">{phase==='Listening'?(native?'Start speaking…':'Speak now. Transcript appears after you stop.'):phase}</span>}
    </div>
    <div className="fv-recording-row">
      <button type="button" aria-label="Cancel recording" title="Cancel" onClick={cancel}><X size={22}/></button>
      <Wave/>
      <span className="fv-record-time" role="status" aria-label={phase}>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span>
      <button type="button" disabled={phase!=='Listening'} aria-label="Stop recording" title="Stop and edit" onClick={()=>finish(false)}><Square size={20} fill="currentColor"/></button>
      <button type="button" className="fv-record-send" disabled={phase!=='Listening'||(native&&!draft.trim()&&!final.trim()&&!interim.trim())} aria-label="Send recording" title="Finish and send" onClick={()=>finish(true)}><ArrowUp size={22}/></button>
    </div>
  </div>
}

export function useReader(config:SpeechConfig, route:string, fail:(reason:string)=>void) {
  const active = useRef<ReturnType<typeof playback>|null>(null)
  const [id,setId] = useState('')
  const [paused,setPaused] = useState(false)
  const [blocked,setBlocked] = useState(false)
  const stop = ()=>{
    active.current?.stop()
    active.current = null
    setId('')
    setPaused(false)
    setBlocked(false)
  }
  useEffect(()=>stop,[route])
  function read(key:string,text:string,privateReply=false) {
    stop()
    const output = playback(text,config,privateReply,value=>{if(active.current===output){setBlocked(value);setPaused(value)}})
    active.current = output
    setId(key)
    void output.done.catch(e=>{ if (active.current===output) fail(problem(e)) })
      .finally(()=>{ if (active.current===output) stop() })
  }
  function controls(key:string,text:string,privateReply=false) {
    if (key!==id) return <button title="Read aloud" aria-label="Read aloud" onClick={()=>read(key,text,privateReply)}><Volume2 size={16}/></button>
    return <>
      <button aria-label={blocked?'Enable playback':paused?'Resume reading':'Pause reading'} title={blocked?'Enable playback of the existing audio':undefined} onClick={()=>{if(blocked){active.current?.pause(false);return}active.current?.pause(!paused);setPaused(!paused)}}>
        {paused?<Play size={15}/>:<Pause size={15}/>}
      </button>
      <button aria-label="Stop reading" onClick={stop}><Square size={15}/></button>
    </>
  }
  return {controls,stop}
}
