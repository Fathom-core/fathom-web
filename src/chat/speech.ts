import { ariesRef } from './aries'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { accountCredential, accountFetch, type useAccount } from './account'
import type { Preferences } from './domain'
import type { VoiceTransport } from './voice-transport'

export type SpeechConfig = { client: ReturnType<typeof useAccount>['client']; settings: Preferences }
type Recognition = {
  start(track?: MediaStreamTrack): void; stop(): void; abort(): void; lang: string; interimResults: boolean; continuous: boolean
  onstart?:()=>void; onspeechstart?:()=>void; onspeechend?:()=>void
  onresult(e: { results: ArrayLike<ArrayLike<{transcript:string}> & {isFinal?:boolean}> }): void
  onerror(e: { error:string }): void
  onend(): void
}
export function recognitionAPI() {
  const w = window as Window & { SpeechRecognition?: new()=>Recognition; webkitSpeechRecognition?: new()=>Recognition }
  return w.SpeechRecognition || w.webkitSpeechRecognition
}
// Chromium on desktop supports passing an explicit audio track from 135.
// Mobile implementations may silently use their own microphone instead.
export function supportsRecognitionTrack(userAgent = navigator.userAgent) {
  const chrome = /(?:Chrome|Chromium)\/(\d+)/.exec(userAgent)
  return !!recognitionAPI() && !!chrome && Number(chrome[1]) >= 135 &&
    !/Android|Mobile|iPhone|iPad/i.test(userAgent)
}

export const problem = (e:unknown) => e instanceof Error && e.name === 'Error' ? e.message : 'Audio interrupted. Check your device and try again.'

async function request(config:SpeechConfig, path:string, body:Blob|string, signal:AbortSignal, credential?:Awaited<ReturnType<typeof accountCredential>>) {
  if (!config.client) throw Error('Sign in to use your connected speech provider.')
  signal.throwIfAborted()
  const timeout = AbortSignal.timeout(50000)
  try {
    const result = await accountFetch(config.client, '/api/speech/'+path, {
      method:'POST',body,signal:AbortSignal.any([signal,timeout]),redirect:'error',
    },credential)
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

export function playback(text:string, config:SpeechConfig, privateReply=false, onBlocked?:(blocked:boolean)=>void, streaming=false, onPlayback?:(part:string, started:boolean)=>void) {
  const controller = new AbortController()
  const {signal} = controller
  let paused = false
  let toggle = (_pause:boolean)=>{}
  const { voice, volume } = config.settings
  const synthesis = !privateReply && config.settings.synthesis
  let audioElement:HTMLAudioElement|undefined
  const max = synthesis===ariesRef?220:synthesis?1400:210
  const queue:string[]=[]
  let pending='', finished=false, wake=()=>{}
  const push=(delta:string,last=false)=>{
    if(signal.aborted||finished)return
    pending+=delta
    finished=last
    // Keep incomplete words and decimals in the tail. Bound long, unpunctuated speech.
    while(pending){
      const boundary=/(?<!\b(?:Mr|Mrs|Dr|Ms|Prof|St|e\.g|i\.e))[.!?。！？](?:["”’)]?)(?=\s|$)|[,;:]\s(?=\S)/iu.exec(pending)
      const end=boundary && boundary.index+boundary[0].length
      let cut=end || (last?pending.length:0)
      if(!last && (!cut||cut>180) && pending.length>180){
        const space=pending.lastIndexOf(' ',180)
        cut=space>0?space:180
      }
      if(!cut)break
      if(/[\uD800-\uDBFF]/.test(pending[cut-1]))cut--
      if(!cut)break
      queue.push(...speechParts(pending.slice(0,cut),max))
      pending=pending.slice(cut)
    }
    wake()
  }
  if(!streaming){queue.push(...speechParts(text,max));finished=true}
  signal.addEventListener('abort',()=>wake(),{once:true})
  let session:Awaited<ReturnType<typeof accountCredential>>|undefined
  async function next(){
    while(!finished&&!queue.length&&!signal.aborted)await new Promise<void>(resolve=>{wake=resolve})
    signal.throwIfAborted()
    const part=queue.shift()
    if(!part)return
    let blob:Blob|undefined
    if(synthesis){
      if(!config.client)throw Error('Sign in to use speech.')
      session ??= await accountCredential(config.client)
      const res=await request(config,'speak/'+synthesis,JSON.stringify({text:part,voice:synthesis===ariesRef?'aries':voice}),signal,session)
      blob=await res.blob()
    }
    return {part,blob}
  }
  async function run(){
    // One request ahead at most. Observe rejections even if playback is cancelled.
    // Browser read-aloud must begin inside the user gesture on mobile.
    let ready=!streaming && !synthesis && queue.length ? {part:queue.shift()!,blob:undefined} : await next()
    if(!ready)throw Error('No readable text.')
    while(ready){
      session?.assertCurrent()
      const {part,blob}=ready
      signal.throwIfAborted()
      const ahead=streaming?next():undefined
      void ahead?.catch(()=>{})
      await new Promise<void>((resolve,reject)=>{
        let clean = ()=>{}
        let ended = false, elapsed = 0, blocked=false, audible=false
        const markPlayback = (started:boolean) => {
          if (audible === started) return
          audible = started
          onPlayback?.(part, started)
        }
        const report=(value:boolean)=>{if(blocked!==value){blocked=value;onBlocked?.(value)}}
        const timer = window.setInterval(()=>{ if (!paused && ++elapsed>180) finish('Playback timed out.') },1000)
        function finish(error?:string) {
          if (ended) return
          ended = true
          clearInterval(timer)
          signal.removeEventListener('abort',cancel)
          toggle = ()=>{}
          markPlayback(false)
          clean()
          report(false)
          if (error) reject(Error(error))
          else resolve()
        }
        const cancel = ()=>finish('Playback stopped.')
        signal.addEventListener('abort',cancel,{once:true})
        try {
          if (blob) {
            const audio = audioElement ??= new Audio()
            const url = URL.createObjectURL(blob)
            clean = ()=>{ audio.onplaying=null; audio.onended=null; audio.onerror=null; audio.pause(); audio.removeAttribute('src'); URL.revokeObjectURL(url) }
            audio.onplaying = ()=>markPlayback(true)
            audio.onended = ()=>finish()
            audio.onerror = ()=>finish('Could not decode provider audio.')
            audio.volume = volume/100
            audio.src = url
            let generation=0
            toggle = pause=>{
              const attempt=++generation
              if(pause){audio.pause();markPlayback(false);return}
              void audio.play().then(()=>{
                if(!ended&&attempt===generation)report(false)
              },error=>{
                if(ended||attempt!==generation)return
                if(error?.name==='NotAllowedError'&&onBlocked){
                  // Keep the same already-fetched audio. A new user gesture
                  // resumes this object URL, never a second provider request.
                  paused=true;report(true);return
                }
                finish('Could not play provider audio. Check device audio settings.')
              })
            }
          } else {
            const synth = window.speechSynthesis
            const local = privateReply ? synth?.getVoices().filter(v => v.localService) : undefined
            if (privateReply && !local?.length) return finish('This private reply needs an on-device voice. Read it in chat.')
            if (!synth || !window.SpeechSynthesisUtterance) return finish('Browser speech unavailable. Choose a speech model in Settings.')
            const utterance = new SpeechSynthesisUtterance(part)
            if (local) utterance.voice = local.find(v => v.voiceURI === voice) ?? local[0]
            else if (voice && voice!=='Browser default') {
              utterance.voice = synth.getVoices().find(v=>v.voiceURI===voice) || null
              if (!utterance.voice) return finish('Saved voice unavailable on this device. Select another voice.')
            }
            utterance.lang = utterance.voice?.lang || navigator.language || 'en-US'
            utterance.volume = volume/100
            utterance.onstart = utterance.onresume = ()=>markPlayback(!ended)
            utterance.onpause = ()=>markPlayback(false)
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
      ready=await (ahead??next())
    }
  }
  return {push,done:run().finally(()=>controller.abort()),stop:()=>controller.abort(),pause:(value:boolean)=>{ paused=value; toggle(value) }}
}

export type ConversationSpeech = SpeechConfig & {
  ask(text:string,signal:AbortSignal,delta:(text:string,local:boolean,sensitive:boolean)=>void):Promise<{text:string;privateReply:boolean;sensitiveReply?:boolean}>
  validate():void
}

// Keep only recently played phrases. Allow common transcription changes
// such as a missing word or a substitution in an otherwise matching fragment.
export function discardPlaybackEcho(text:string, played:string) {
  const words = (value:string) => [...value.matchAll(/[\p{L}\p{N}]+/gu)]
  const source = words(text)
  const output = words(played).map(word=>word[0].toLowerCase())
  const normalized = source.map(word=>word[0].toLowerCase())
  const closeWord = (a:string, b:string|undefined) => {
    if (!b || Math.min(a.length,b.length)<3 || Math.abs(a.length-b.length)>1) return false
    const [short,long] = a.length<=b.length ? [a,b] : [b,a]
    let index=0
    while (index<short.length && short[index]===long[index]) index++
    return short.slice(index+(short.length===long.length?1:0))===long.slice(index+1)
  }
  const matches = (offset:number, count:number) => {
    if (!count || count>64) return false
    for (let start=0; start<output.length; start++) {
      let heard=0, spoken=start, difference=0
      const maxDifference = count>=2 ? 1 : 0
      while (heard<count && spoken<output.length) {
        if (normalized[offset+heard]===output[spoken]) { heard++; spoken++; continue }
        if (++difference>maxDifference) break
        if (count===2 && !closeWord(normalized[offset+heard],output[spoken])) break
        if (normalized[offset+heard]===output[spoken+1]) spoken++
        else if (heard+1<count && normalized[offset+heard+1]===output[spoken]) heard++
        else { heard++; spoken++ }
      }
      if (heard===count && difference<=maxDifference) return true
    }
    return false
  }
  if (!output.length || !source.length) return text
  if (matches(0,source.length)) return ''
  // Prefer exact matches at the splice so a novel first word survives.
  const outputWords = ' '+output.join(' ')+' '
  const includesWords = (fragment:string[]) => outputWords.includes(' '+fragment.join(' ')+' ')
  let first=0, last=source.length
  for (let count=Math.min(64,source.length-1); count>=2; count--) {
    if (includesWords(normalized.slice(0,count))) { first=count; break }
  }
  for (let count=Math.min(64,last-first-1); count>=2; count--) {
    if (includesWords(normalized.slice(-count))) { last-=count; break }
  }
  return first || last!==source.length ? text.slice(source[first].index,last===source.length?undefined:source[last].index).trim().replace(/[\s,.;:]+$/u,'') : text
}

const echoTailMs = 450
const echoReferenceMs = 1800

export function pipeline(get:()=>ConversationSpeech):VoiceTransport {
  type Result = {text:string} | {error:unknown}
  type Input = {controller:AbortController; job?:ReturnType<typeof capture>; result?:Promise<Result>;
    monitoring:boolean}
  return {async connect({microphone,signal,onEvent}) {
    let active=false, muted=false, closed=false, running=false
    let input:Input|undefined, turn:AbortController|undefined
    let player:ReturnType<typeof playback>|undefined
    let track = supportsRecognitionTrack() ? microphone?.getAudioTracks().find(track=>
      track.readyState==='live' && track.getSettings?.().echoCancellation === true) : undefined
    let recent: {part:string; until:number}[] = []
    let lastPlayback = -Infinity
    function remember(part:string, started:boolean) {
      const now=performance.now()
      recent=recent.filter(clip=>clip.until>now && clip.until!==Infinity)
      recent.push({part,until:started?Infinity:now+echoReferenceMs})
      recent=recent.slice(-16)
      if (!started) lastPlayback=now
    }
    const playedRecently = () => recent.filter(clip=>clip.until>performance.now()).map(clip=>clip.part).join(' ')
    let playbackConfig:{config:ConversationSpeech; sensitive:boolean}|undefined
    let interrupted=false
    const phase=(value:'connecting'|'listening'|'transcribing'|'processing'|'speaking'|'playback-blocked')=>{if(!closed)onEvent({type:'phase',phase:value})}
    const transcript=(final='',interim='')=>{if(!closed)onEvent({type:'transcript',final,interim})}
    const stopInput=()=>{const old=input;input=undefined;old?.controller.abort()}
    const interrupt=()=>{interrupted=true;turn?.abort();player?.stop()}
    const startInput=(config:ConversationSpeech, monitoring=false)=>{
      const entry:Input={controller:new AbortController(),monitoring}
      input=entry
      const reference = playedRecently()
      const filter = (text:string) => discardPlaybackEcho(text, config.settings.recognition ? reference : playedRecently())
      const current=()=>input===entry && active && !closed && !entry.controller.signal.aborted
      const show=(final:string,interim:string)=>{
        if(!current())return
        if(entry.monitoring){
          // Interim results can be resegmented or corrected into an echo.
          // Require a novel final phrase before cancelling audible output.
          if(final.trim().split(/\s+/).filter(Boolean).length<2)return
          entry.monitoring=false
          interrupt();phase('listening')
        }
        transcript(final,interim)
      }
      if(!entry.monitoring){transcript();phase(config.settings.recognition?'listening':'connecting')}
      const busy=()=>{if(current()&&!entry.monitoring)phase('transcribing')}
      entry.job=config.settings.recognition
        ? capture(microphone,config,entry.controller.signal,busy,true)
        : continuousDictation(entry.controller.signal,show,true,busy,()=>{if(current()&&!entry.monitoring)phase('listening')},
          filter,monitoring?60:5,monitoring?track:undefined, text=>!entry.monitoring || text.trim().split(/\s+/).filter(Boolean).length>=2)
      entry.result=entry.job.text.then(text=>({text:config.settings.recognition?filter(text):text}),error=>{
        if (entry.monitoring && current()) {
          // Explicit-track recognition failed. Keep audio playing and fall
          // back to the existing manual interrupt for this voice session.
          track=undefined
          input=undefined
        }
        return {error}
      })
      return entry
    }
    const armNative=()=>{
      if(active&&!closed&&track?.enabled&&track.readyState==='live'&&player&&playbackConfig&&
        !playbackConfig.sensitive&&!playbackConfig.config.settings.recognition&&!input)
        startInput(playbackConfig.config,true)
    }
    const listen=async()=>{
      if(closed||!active||running||signal.aborted)return
      running=true
      try{
        while(active&&!closed&&!signal.aborted){
          const config=get();config.validate()
          if(!input) {
            const tail=echoTailMs-(performance.now()-lastPlayback)
            if(tail>0) await new Promise(resolve=>window.setTimeout(resolve,tail))
            if(!active||closed||signal.aborted)break
          }
          const entry=input??startInput(config)
          const result=await entry.result!
          if(input!==entry)continue
          input=undefined
          if(!active||closed)break
          if('error' in result)throw result.error
          const text=result.text.trim()
          if(!text)continue
          transcript(text);phase('processing')
          const current=turn=new AbortController()
          interrupted=false
          let received=''
          const append=(chunk:string,local:boolean,sensitive:boolean)=>{
            if(closed||interrupted||current.signal.aborted||!chunk)return
            received+=chunk
            transcript(received)
            if(muted)return
            if(!player){
              phase('speaking')
              playbackConfig={config,sensitive:local||sensitive}
              player=playback('',config,local||(config.settings.synthesis===ariesRef&&sensitive),
                blocked=>{if(!closed&&!interrupted)phase(blocked?'playback-blocked':'speaking')},true,(part,started)=>{
                  remember(part,started)
                  if(started)armNative()
                })
              void player.done.catch(()=>{}) // observed below when the text stream completes
            }
            player.push(chunk)
          }
          try{
            const reply=await config.ask(text,current.signal,append)
            if(closed||interrupted)continue
            turn=undefined
            if(!received)append(reply.text,reply.privateReply,!!reply.sensitiveReply)
            player?.push('',true)
            await player?.done
          }catch(error){
            if(!closed&&!interrupted)throw error
          }finally{
            player?.stop()
            player=undefined;playbackConfig=undefined;turn=undefined
            if((input as Input|undefined)?.monitoring)stopInput()
          }
          if(!active&&!closed){transcript();phase('listening')}
        }
      }catch(error){
        if(!closed&&!signal.aborted){closed=true;stopInput();onEvent({type:'failure',message:problem(error)})}
      }finally{
        turn=undefined;player=undefined;playbackConfig=undefined;running=false
        if(active&&!closed&&!signal.aborted)void listen()
      }
    }
    const close=()=>{closed=true;active=false;turn?.abort();stopInput();interrupt()}
    signal.addEventListener('abort',close,{once:true})
    return {
      async setContext(){ /* get() reads current React state at each boundary */ },
      setMicrophoneEnabled(enabled){
        active=enabled
        if(!enabled){stopInput();transcript()}
        else if(!player)void listen()
      },
      finishInput:()=>input?.job?.stop(),
      resumeOutput:()=>player?.pause(false),
      setSpeakerMuted(value){muted=value;if(value&&player)interrupt()},
      interrupt,close,
    }
  }}
}

// Native dictation differs from conversational voice: the user controls the
// entire listening session. Android may end individual recognizers after a
// single utterance, even with continuous=true, so reopen only normal/quiet
// ends. No second getUserMedia stream or model call is needed.
export function continuousDictation(signal:AbortSignal, show:(final:string,interim:string)=>void, automatic=false, processing=()=>{}, ready=()=>{}, filter:(text:string)=>string=(text)=>text, maxEmptyCycles=5, track?:MediaStreamTrack, accept:(text:string)=>boolean=()=>true) {
  let stop=()=>{}
  const text=new Promise<string>((resolve,reject)=>{
    const Native=recognitionAPI()
    if(!Native){reject(Error('Browser recognition unavailable. Choose a transcription model in Settings.'));return}
    let rec:Recognition|undefined
    let committed='', final='', interim='', closed=false, finishing=false, emptyCycles=0, restart=0, deadline=0, stopTimer=0, silence=0, startup=0, announced=false
    const join=(...parts:string[])=>parts.map(x=>x.trim()).filter(Boolean).join(' ').slice(0,32000)
    const publish=()=>show(join(committed,final),interim)
    const quiet=(reset=true)=>{if(reset){clearTimeout(silence);silence=0}if(automatic&&!silence&&join(committed,final)&&accept(join(committed,final))&&!interim)silence=window.setTimeout(()=>stop(), /(?:[,;:]|\b(?:and|but|because|so|or|then|um|uh))\s*$/i.test(join(committed,final))?1500:850)}
    const close=(error?:Error)=>{
      if(closed)return
      closed=true
      clearTimeout(restart);clearTimeout(deadline);clearTimeout(stopTimer);clearTimeout(silence);clearTimeout(startup)
      signal.removeEventListener('abort',abort)
      try{rec?.abort()}catch{}
      const result=join(committed,final)
      if(error)reject(error)
      else if(!result)reject(Error('No speech detected. Check your microphone and try again.'))
      else resolve(result)
    }
    const abort=()=>close(new DOMException('Cancelled','AbortError'))
    const endCycle=()=>{
      if(closed)return
      clearTimeout(startup)
      if(finishing)return close()
      emptyCycles=final ? 0 : emptyCycles+1
      committed=join(committed,final);final='';interim='';rec=undefined;publish();quiet(false)
      if(emptyCycles>=maxEmptyCycles)return close(Error('No speech detected for several attempts. Check the microphone and try again.'))
      restart=window.setTimeout(begin,350)
    }
    const begin=()=>{
      if(closed||finishing||signal.aborted)return
      try{
        const instance=rec=new Native()
        instance.lang=navigator.language||'en-US'
        instance.continuous=true;instance.interimResults=true
        let ended=false
        const acceptedFinals = new Map<number,{raw:string; clean:string}>()
        const finishCycle=()=>{if(ended||closed||rec!==instance)return;ended=true;endCycle()}
        const started=()=>{
          if(ended||closed||rec!==instance)return
          clearTimeout(startup)
          if(!announced){announced=true;ready()}
        }
        instance.onstart=started
        instance.onspeechstart=()=>{if(ended||closed||rec!==instance)return;started();clearTimeout(silence);silence=0}
        instance.onresult=e=>{
          if(ended||closed||rec!==instance)return
          started()
          const results=Array.from(e.results)
          const finals = results.flatMap((result,index)=>{
            if(result.isFinal===false)return []
            const value = result[0]?.transcript || ''
            const cached = acceptedFinals.get(index)
            if (cached?.raw===value) return [cached.clean]
            const clean = filter(value)
            acceptedFinals.set(index,{raw:value,clean})
            return [clean]
          })
          final=join(...finals)
          interim=join(...results.filter(r=>r.isFinal===false).map(r=>filter(r[0]?.transcript||'')))
          publish();quiet()
        }
        instance.onend=finishCycle
        instance.onerror=e=>{
          if(ended||closed||rec!==instance)return
          if(e.error==='no-speech'){finishCycle();try{instance.abort()}catch{};return}
          if(e.error==='aborted'&&finishing)return close()
          close(Error(e.error==='not-allowed'||e.error==='service-not-allowed'?'Allow microphone and speech recognition in your browser settings.':
            'Browser transcription failed: '+e.error+'. Check your microphone or choose a transcription model in Settings.'))
        }
        startup=window.setTimeout(()=>close(Error('Browser speech recognition did not start. Check microphone permissions and retry.')),20000)
        if(track)instance.start(track)
        else instance.start()
      }catch(e){close(Error(problem(e)))}
    }
    stop=()=>{
      if(closed||finishing)return
      finishing=true;clearTimeout(restart);clearTimeout(silence);clearTimeout(startup);processing()
      if(!rec)return close()
      stopTimer=window.setTimeout(()=>close(),1200)
      try{rec.stop()}catch{close()}
    }
    if(signal.aborted)return abort()
    signal.addEventListener('abort',abort,{once:true})
    deadline=window.setTimeout(()=>close(Error('Dictation reached its five-minute limit. Review the text and start again.')),300000)
    begin()
  })
  return {text,stop:()=>stop()}
}
