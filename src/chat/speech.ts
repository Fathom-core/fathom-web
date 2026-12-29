import { ariesRef } from './aries'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { accountCredential, accountFetch, type useAccount } from './account'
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

export function playback(text:string, config:SpeechConfig, privateReply=false, onBlocked?:(blocked:boolean)=>void, streaming=false) {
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
        let ended = false, elapsed = 0, blocked=false
        const report=(value:boolean)=>{if(blocked!==value){blocked=value;onBlocked?.(value)}}
        const timer = window.setInterval(()=>{ if (!paused && ++elapsed>180) finish('Playback timed out.') },1000)
        function finish(error?:string) {
          if (ended) return
          ended = true
          clearInterval(timer)
          signal.removeEventListener('abort',cancel)
          toggle = ()=>{}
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
            clean = ()=>{ audio.onended=null; audio.onerror=null; audio.pause(); audio.removeAttribute('src'); URL.revokeObjectURL(url) }
            audio.onended = ()=>finish()
            audio.onerror = ()=>finish('Could not decode provider audio.')
            audio.volume = volume/100
            audio.src = url
            let generation=0
            toggle = pause=>{
              const attempt=++generation
              if(pause){audio.pause();return}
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

// Native recognition can hear the device speaker. Ignore exact/near-exact
// playback phrases and remove any echoed prefix before showing or submitting
// speech. This is a conservative gate, not acoustic echo cancellation.
export function discardPlaybackEcho(text:string, played:string) {
  const words = (value:string) => [...value.matchAll(/[\p{L}\p{N}]+/gu)]
  const source = words(text), output = words(played).map(w=>w[0].toLocaleLowerCase())
  if(!source.length || !output.length) return text
  const normalized = source.map(w=>w[0].toLocaleLowerCase())
  let matched=0
  for(let i=0;i<output.length;i++) {
    if(output[i]!==normalized[0]) continue
    let n=0
    while(n<normalized.length && output[i+n]===normalized[n]) n++
    matched=Math.max(matched,n)
  }
  if(matched===normalized.length) return ''
  // Recognition often alters punctuation or one word of the output. Do not
  // treat a nearly identical speech fragment as another user turn.
  if(normalized.length>=4 && normalized.length<=64){
    for(let i=0;i+normalized.length<=output.length;i++){
      let same=0
      for(let j=0;j<normalized.length;j++)if(normalized[j]===output[i+j])same++
      if(same/normalized.length>=.85)return ''
    }
  }
  if(matched>=2) return text.slice(source[matched].index).trim()
  return text
}

export function pipeline(get:()=>ConversationSpeech):VoiceTransport {
  type Result = {text:string} | {error:unknown}
  type Input = {controller:AbortController; job?:ReturnType<typeof capture>; result?:Promise<Result>;
    monitoring:boolean; heard:boolean; settled?:Result}
  return {async connect({microphone,signal,onEvent}) {
    let active=false, muted=false, closed=false, running=false
    let input:Input|undefined, turn:AbortController|undefined
    let player:ReturnType<typeof playback>|undefined
    let playing:{config:ConversationSpeech; text:string; sensitive:boolean}|undefined
    let interrupted=false
    const phase=(value:'connecting'|'listening'|'transcribing'|'processing'|'speaking'|'playback-blocked')=>{if(!closed)onEvent({type:'phase',phase:value})}
    const transcript=(final='',interim='')=>{if(!closed)onEvent({type:'transcript',final,interim})}
    const stopInput=()=>{const old=input;input=undefined;old?.controller.abort()}
    const interrupt=()=>{interrupted=true;turn?.abort();player?.stop()}
    const startInput=(config:ConversationSpeech, echo?:string)=>{
      const entry:Input={controller:new AbortController(),monitoring:echo!==undefined,heard:false}
      input=entry
      const current=()=>input===entry && active && !closed && !entry.controller.signal.aborted
      const show=(final:string,interim:string)=>{
        if(!current())return
        if(entry.monitoring){
          if(!final.trim()&&!interim.trim())return
          const partialWords=interim.trim().split(/\s+/).filter(Boolean)
          if(!final.trim()&&partialWords.length===1&&!/^(wait|stop|no|hey|actually|pause)[.!?]?$/i.test(interim.trim()))return
          // Keep this recognition instance: words that triggered the
          // interruption are the first words of the next conversation turn.
          entry.heard=true;entry.monitoring=false
          interrupt();phase('listening')
        }
        transcript(final,interim)
      }
      if(!entry.monitoring){transcript();phase(config.settings.recognition?'listening':'connecting')}
      const busy=()=>{if(current()&&!entry.monitoring)phase('transcribing')}
      entry.job=config.settings.recognition
        ? capture(microphone,config,entry.controller.signal,busy,true)
        : continuousDictation(entry.controller.signal,show,true,busy,()=>{if(current()&&!entry.monitoring)phase('listening')},
          echo===undefined?undefined:text=>discardPlaybackEcho(text,playing?.text??echo),echo===undefined?5:60)
      entry.result=entry.job.text.then(text=>entry.settled={text},error=>entry.settled={error})
      return entry
    }
    // The local mic meter is already echo-cancelled for provider STT. Stop
    // playback before recording the next question; no speaker audio is sent
    // to a separate transcription provider just to detect an interruption.
    const speechActivity=(speaking:boolean)=>{
      if(!speaking||!active||closed||!player||!playing?.config.settings.recognition||input)return
      interrupt()
      startInput(get())
    }
    const armNative=()=>{
      if(active&&!closed&&player&&playing&&!playing.sensitive&&!playing.config.settings.recognition&&!input)
        startInput(playing.config,playing.text)
    }
    const listen=async()=>{
      if(closed||!active||running||signal.aborted)return
      running=true
      try{
        while(active&&!closed&&!signal.aborted){
          const config=get();config.validate()
          const entry=input??startInput(config)
          const result=await entry.result!
          if(input!==entry)continue
          input=undefined
          if(!active||closed)break
          if('error' in result)throw result.error
          const text=result.text.trim()
          if(!text)throw Error('No speech detected. Try again.')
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
              playing={config,text:'',sensitive:local||sensitive}
              player=playback('',config,local||(config.settings.synthesis===ariesRef&&sensitive),
                blocked=>{if(!closed&&!interrupted)phase(blocked?'playback-blocked':'speaking')},true)
              void player.done.catch(()=>{}) // observed below when the text stream completes
              armNative()
            }
            if(playing)playing.text+=chunk
            player.push(chunk)
          }
          try{
            const reply=await config.ask(text,current.signal,append)
            if(closed||interrupted)continue
            turn=undefined
            if(!received)append(reply.text,reply.privateReply,!!reply.sensitiveReply)
            player?.push('',true)
            await player?.done
            if(reply.privateReply && active && !input && !closed)await new Promise(resolve=>window.setTimeout(resolve,200))
          }catch(error){
            if(!closed&&!interrupted)throw error
          }finally{
            player?.stop()
            player=undefined;playing=undefined;turn=undefined
            if((input as Input|undefined)?.monitoring)stopInput()
          }
          if(!active&&!closed){transcript();phase('listening')}
        }
      }catch(error){
        if(!closed&&!signal.aborted){closed=true;stopInput();onEvent({type:'failure',message:problem(error)})}
      }finally{
        turn=undefined;player=undefined;playing=undefined;running=false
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
        else if(player)armNative()
        else void listen()
      },
      finishInput:()=>input?.job?.stop(),speechActivity,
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
export function continuousDictation(signal:AbortSignal, show:(final:string,interim:string)=>void, automatic=false, processing=()=>{}, ready=()=>{}, filter:(text:string)=>string=(text)=>text, maxEmptyCycles=5) {
  let stop=()=>{}
  const text=new Promise<string>((resolve,reject)=>{
    const Native=recognitionAPI()
    if(!Native){reject(Error('Browser recognition unavailable. Choose a transcription model in Settings.'));return}
    let rec:Recognition|undefined
    let committed='', final='', interim='', closed=false, finishing=false, emptyCycles=0, restart=0, deadline=0, stopTimer=0, silence=0, startup=0, announced=false
    const join=(...parts:string[])=>parts.map(x=>x.trim()).filter(Boolean).join(' ').slice(0,32000)
    const publish=()=>show(join(committed,final),interim)
    const quiet=(reset=true)=>{if(reset){clearTimeout(silence);silence=0}if(automatic&&!silence&&join(committed,final)&&!interim)silence=window.setTimeout(()=>stop(), /(?:[,;:]|\b(?:and|but|because|so|or|then|um|uh))\s*$/i.test(join(committed,final))?1500:850)}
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
          final=join(...results.filter(r=>r.isFinal!==false).map(r=>filter(r[0]?.transcript||'')))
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
        instance.start()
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
