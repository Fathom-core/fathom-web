import { fromMarkdown } from 'mdast-util-from-markdown'
import { accountFetch, type useAccount } from './account'
import type { Preferences } from './domain'
import type { VoiceTransport } from './voice-transport'

export type SpeechConfig = { client: ReturnType<typeof useAccount>['client']; settings: Preferences }
type Recognition = {
  start(): void; stop(): void; abort(): void; lang: string; interimResults: boolean; continuous: boolean
  onstart?:()=>void; onspeechstart?:()=>void; onspeechend?:()=>void
  onresult(e: { results: ArrayLike<ArrayLike<{transcript:string}> & {isFinal?:boolean}> }): void
  onerror(e: { error:string }): void
  onend(): void
}
export function recognitionAPI() {
  const w = window as Window & { SpeechRecognition?: new()=>Recognition; webkitSpeechRecognition?: new()=>Recognition }
  return w.SpeechRecognition || w.webkitSpeechRecognition
}
export const problem = (e:unknown) => e instanceof Error && e.name === 'Error' ? e.message : 'Audio interrupted. Check your device and try again.'

async function request(config:SpeechConfig, path:string, body:Blob|string, signal:AbortSignal) {
  if (!config.client) throw Error('Sign in to use your connected speech provider.')
  signal.throwIfAborted()
  const timeout = AbortSignal.timeout(50000)
  try {
    const result = await accountFetch(config.client, '/api/speech/'+path, {
      method:'POST',body,signal:AbortSignal.any([signal,timeout]),redirect:'error',
    })
    if (!result.ok) {
      const data = await result.json().catch(()=>null)
      throw Error(data?.error || 'Speech request failed. Check your credentials or file size.')
    }
    return result
  } catch (error) {
    if (timeout.aborted) throw Error('Speech service timed out.')
    throw error
  }
}

// One utterance. Only the selected provider receives bytes. Native recognition
// owns its own input and never goes through the upload path.
export function capture(stream:MediaStream|null, config:SpeechConfig, signal:AbortSignal, processing:()=>void, automatic=false) {
  let finish = ()=>{}
  const ref = config.settings.recognition
  const text = new Promise<string>((resolve,reject)=>{
    signal.throwIfAborted()
    let settled = false, stopping = false
    let dispose = ()=>{}
    let limit = 0
    const end = (value:string, error?:Error) => {
      if (settled) return
      settled = true
      clearTimeout(limit)
      signal.removeEventListener('abort',abort)
      dispose()
      if (error || !value.trim()) reject(error || Error('No speech detected. Try again.'))
      else resolve(value.trim())
    }
    const abort = ()=>end('',new DOMException('Cancelled','AbortError'))
    signal.addEventListener('abort',abort,{once:true})
    const stop = (fn:()=>void) => {
      if (settled || stopping) return
      stopping = true
      processing()
      clearTimeout(limit)
      limit = window.setTimeout(()=>end('',Error('Transcription timed out.')),55000)
      try { fn() } catch { end('',Error('Recording interrupted.')) }
    }
    try {
      if (!ref) {
        const Native = recognitionAPI()
        if (!Native) throw Error('Browser recognition unavailable. Choose a transcription model in Settings.')
        const rec = new Native()
        rec.lang = navigator.language || 'en-US'
        rec.continuous = false
        rec.interimResults = true
        let result = ''
        rec.onresult = e => { result = Array.from(e.results).filter(r=>r.isFinal!==false).map(r=>r[0].transcript).join(' ') }
        rec.onspeechend = ()=>{ if (automatic) processing() }
        rec.onend = ()=>end(result)
        rec.onerror = e=>end('',Error(e.error==='not-allowed' ? 'Allow speech recognition in browser settings.' :
          e.error==='no-speech' ? 'No speech detected. Check your microphone and speak after recognition starts.' :
          e.error==='network' ? 'Browser transcription failed: network. Your browser speech service may be unavailable. Try Chrome with internet access, or choose a connected transcription model in Settings.' :
          e.error==='audio-capture' ? 'Browser speech could not access the microphone. Close other apps using it.' : 'Browser transcription failed: '+e.error))
        dispose = ()=>{ try { rec.abort() } catch { /* already closed */ } }
        finish = ()=>stop(()=>rec.stop())
        rec.start()
      } else {
        if (!stream) throw Error('Microphone unavailable. Enable it and try again.')
        if (!window.MediaRecorder) throw Error('Recording unavailable in this browser.')
        const mimeType = ['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(m=>MediaRecorder.isTypeSupported(m))
        if (!mimeType) throw Error('This browser cannot record WebM or MP4 audio.')
        const recorder = new MediaRecorder(stream,{mimeType,audioBitsPerSecond:64000})
        const parts:Blob[] = []
        let total = 0
        recorder.ondataavailable = e=>{
          if ((total+=e.data.size)>4194304) end('',Error('Recording exceeds 4 MiB. Try a shorter recording.'))
          else parts.push(e.data)
        }
        recorder.onerror = ()=>end('',Error('Recording failed. Check the microphone.'))
        recorder.onstop = async ()=>{
          if (settled || signal.aborted) return
          if (!stopping || !total) return end('',Error('Recording interrupted or empty.'))
          try {
            const res = await request(config,'transcribe/'+ref,new Blob(parts,{type:mimeType}),signal)
            end((await res.json()).text || '')
          } catch (e) { end('',Error(problem(e))) }
        }
        dispose = ()=>{ if (recorder.state!=='inactive') recorder.stop() }
        finish = ()=>stop(()=>recorder.stop())
        recorder.start(1000)
      }
      limit = window.setTimeout(()=> {
        if (automatic) end('',Error('Listening timed out. Retry and pause after your question.'))
        else finish()
      },60000)
    } catch (e) { end('',Error(problem(e))) }
  })
  return {text,stop:()=>finish()}
}

export function speechParts(markdown:string, max:number) {
  function read(node:ReturnType<typeof fromMarkdown> | import('mdast').Nodes):string {
    if (node.type==='html' || node.type==='definition') return ''
    if (node.type==='image') return node.alt || ''
    if (node.type==='break') return ' '
    if ('value' in node) return node.value
    if ('children' in node) return node.children.map(read).join(['root','list','listItem','blockquote'].includes(node.type)?'\n':'')
    return ''
  }
  const plain = read(fromMarkdown(markdown)).replace(/\[D?\d+\]/g,'').replace(/~~/g,'').trim()
  const parts:string[] = []
  for (const paragraph of plain.split(/\n+/)) {
    let rest = paragraph.trim()
    while (rest) {
      let cut = rest.length
      if (cut>max) {
        const head = rest.slice(0,max)
        const boundary = [...head.matchAll(/[.!?。！？](?:\s|$)/gu)].at(-1)
        cut = boundary ? boundary.index!+1 : head.lastIndexOf(' ')
        if (cut<1) cut = max
        if (/[\uD800-\uDBFF]/.test(rest[cut-1])) cut--
      }
      parts.push(rest.slice(0,cut))
      rest = rest.slice(cut).trim()
    }
  }
  // Preserve pauses but avoid a paid request for every bullet or paragraph.
  const grouped:string[] = []
  for (const part of parts) {
    const previous = grouped.at(-1)
    if (previous && previous.length+part.length+2<=max) grouped[grouped.length-1] += '\n\n'+part
    else grouped.push(part)
  }
  return grouped
}

export function playback(text:string, config:SpeechConfig, privateReply=false) {
  const controller = new AbortController()
  const {signal} = controller
  let paused = false
  let toggle = (_pause:boolean)=>{}
  const { voice, volume } = config.settings
  const synthesis = !privateReply && config.settings.synthesis
  async function run() {
    const parts = speechParts(text,synthesis ? 1400 : 210)
    if (!parts.length) throw Error('No readable text.')
    for (const part of parts) {
      signal.throwIfAborted()
      let blob:Blob|undefined
      if (synthesis) {
        const res = await request(config,'speak/'+synthesis,JSON.stringify({text:part,voice}),signal)
        blob = await res.blob()
      }
      signal.throwIfAborted()
      await new Promise<void>((resolve,reject)=>{
        let clean = ()=>{}
        let ended = false, elapsed = 0
        const timer = window.setInterval(()=>{ if (!paused && ++elapsed>180) finish('Playback timed out.') },1000)
        function finish(error?:string) {
          if (ended) return
          ended = true
          clearInterval(timer)
          signal.removeEventListener('abort',cancel)
          toggle = ()=>{}
          clean()
          if (error) reject(Error(error))
          else resolve()
        }
        const cancel = ()=>finish('Playback stopped.')
        signal.addEventListener('abort',cancel,{once:true})
        try {
          if (blob) {
            const audio = new Audio()
            const url = URL.createObjectURL(blob)
            clean = ()=>{ audio.pause(); audio.removeAttribute('src'); URL.revokeObjectURL(url) }
            audio.onended = ()=>finish()
            audio.onerror = ()=>finish('Could not decode provider audio.')
            audio.volume = volume/100
            audio.src = url
            toggle = pause=>{ if (pause) audio.pause(); else void audio.play().catch(()=>finish('Playback blocked. Enable audio and try Read aloud.')) }
          } else {
            const synth = window.speechSynthesis
            const local = privateReply ? synth?.getVoices().filter(v => v.localService) : undefined
            if (privateReply && !local?.length) return finish('This reply uses memory and needs an on-device voice. Read it in chat.')
            if (!synth || !window.SpeechSynthesisUtterance) return finish('Browser speech unavailable. Choose a speech model in Settings.')
            const utterance = new SpeechSynthesisUtterance(part)
            if (local) utterance.voice = local.find(v => v.voiceURI === voice) ?? local[0]
            else if (voice && voice!=='Browser default') {
              utterance.voice = synth.getVoices().find(v=>v.voiceURI===voice) || null
              if (!utterance.voice) return finish('Saved voice unavailable on this device. Select another voice.')
            }
            utterance.lang = utterance.voice?.lang || navigator.language || 'en-US'
            utterance.volume = volume/100
            utterance.onend = ()=>finish()
            utterance.onerror = (event)=>finish('Browser speech failed: '+event.error+'. Check Settings → Voice & audio, device volume and installed text-to-speech voices.')
            let started = false
            clean = ()=>{ if (started) { synth.cancel(); if (paused) synth.resume() } }
            toggle = pause=>{
              if (pause) { if (started) synth.pause() }
              else if (started) synth.resume()
              else { started=true; synth.cancel(); synth.resume(); synth.speak(utterance) }
            }
          }
          toggle(paused)
        } catch { finish('Unable to play audio on this device.') }
      })
    }
  }
  return {done:run(),stop:()=>controller.abort(),pause:(value:boolean)=>{ paused=value; toggle(value) }}
}

export type ConversationSpeech = SpeechConfig & {
  ask(text:string,signal:AbortSignal):Promise<{text:string;privateReply:boolean}>
  validate():void
}
export function pipeline(get:()=>ConversationSpeech):VoiceTransport {
  return {async connect({microphone,signal,onEvent}) {
    let active = false, muted = false, closed = false
    let captureController:AbortController|undefined
    let session:AbortController|undefined
    let player:ReturnType<typeof playback>|undefined
    let recording:ReturnType<typeof capture>|undefined
    let interrupted = false
    const phase = (value:'listening'|'transcribing'|'processing'|'speaking')=>onEvent({type:'phase',phase:value})
    const listen = async ()=>{
      if (closed || !active || session || signal.aborted) return
      session = new AbortController()
      const turn = session
      let submitted = false
      try {
        const config = get()
        config.validate()
        phase('listening')
        captureController = new AbortController()
        recording = capture(microphone,config,captureController.signal,()=>phase('transcribing'),true)
        const text = await recording.text
        turn.signal.throwIfAborted()
        captureController = undefined
        recording = undefined
        submitted = true
        phase('processing')
        const reply = await config.ask(text,turn.signal)
        turn.signal.throwIfAborted()
        if (!muted) {
          phase('speaking')
          interrupted = false
          player = playback(reply.text,config,reply.privateReply)
          await player.done
        }
      } catch (error) {
        if (!turn.signal.aborted && !closed && !(player && interrupted)) {
          closed = true
          onEvent({type:'failure',message:problem(error)})
        }
      } finally {
        captureController = undefined
        recording = undefined
        player = undefined
        session = undefined
        if (!closed && !active) phase('listening')
        if (active && !closed) window.setTimeout(()=>void listen(),submitted?300:0)
      }
    }
    const interrupt = ()=>{ interrupted=true; player?.stop() }
    const close = ()=>{ closed=true; session?.abort(); captureController?.abort(); interrupt() }
    signal.addEventListener('abort',close,{once:true})
    return {
      async setContext(){ /* get() reads current React state at each boundary */ },
      setMicrophoneEnabled(enabled) {
        active = enabled
        if (!enabled && captureController) { session?.abort(); captureController.abort() }
        if (enabled) void listen()
      },
      finishInput:()=>recording?.stop(),
      setSpeakerMuted(value){ muted=value; if (value) interrupt() },
      interrupt, close,
    }
  }}
}
