// @vitest-environment jsdom
import {it, expect, vi, afterEach} from 'vitest'
import {pipeline} from './speech'
import {fixtureClient} from './account-fixture'
import {ariesRef} from './aries'
import {initialState} from './domain'
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals()})
const sleep=(n:number)=>new Promise(resolve=>setTimeout(resolve,n))
it('measures voice turn stages against a delayed model and Aries fixture',async()=>{
  let rec!: {onresult:(e:unknown)=>void}
  vi.stubGlobal('SpeechRecognition',class {
    onresult=(_e:unknown)=>{}
    onend=()=>{}
    start(){rec=this}
    stop(){this.onend()}
    abort(){}
  })
  let started!:(ms:number)=>void
  const played=new Promise<number>(resolve=>{started=resolve})
  vi.stubGlobal('Audio',class {
    onended=()=>{}
    async play(){started(performance.now());setTimeout(()=>this.onended(),500)}
    pause(){} removeAttribute(){}
  })
  vi.stubGlobal('fetch',vi.fn(async()=>{await sleep(250);return new Response('mock audio')}))
  vi.stubGlobal('URL',class extends URL {static createObjectURL(){return 'blob:mock'} static revokeObjectURL(){}})
  const client=fixtureClient('voice')
  let cancelled=false
  let final=0,first=0,done=0
  const ask=async(_text:string,_signal:AbortSignal,delta?:(part:string,local:boolean,sensitive:boolean)=>void)=>{
    final=performance.now()
    await sleep(300)
    first=performance.now()
    delta?.('Here is ',false,false)
    await sleep(200)
    delta?.('the answer. ',false,false)
    await new Promise<void>(resolve=>{
      const timeout=setTimeout(resolve,1900)
      _signal.addEventListener('abort',()=>{cancelled=true;clearTimeout(timeout);resolve()},{once:true})
    })
    if(cancelled)throw new DOMException('Interrupted','AbortError')
    done=performance.now()
    delta?.('Thanks for asking.',false,false)
    return {text:'Here is the answer. Thanks for asking.',privateReply:false}
  }
  const t=pipeline(()=>({settings:{...initialState().settings,synthesis:ariesRef},client,ask,validate(){}}))
  const connection=await t.connect({context:{model:'test',messages:[],attachments:[]},microphone:null,signal:new AbortController().signal,onEvent(){},getFile:()=>undefined})
  connection.setMicrophoneEnabled(true)
  const end=performance.now()
  await sleep(120)
  rec.onresult({results:[Object.assign([{transcript:'Tell me something.'}],{isFinal:true})]})
  const play=await played
  console.log('stage ms', [final-end, first-final, play-first, play-end].map(Math.round))
  connection.interrupt()
  expect(cancelled).toBe(true)
  connection.close()
  expect(play).toBeGreaterThan(first)
  expect(done).toBe(0)
},10000)

it('prefetches one clip, preserves order and cancels pending audio on interruption',async()=>{
  const {playback}=await import('./speech')
  const requests:string[]=[]
  const clips:{onended:()=>void}[]=[]
  let cancelled=false
  vi.stubGlobal('Audio',class {
    onended=()=>{}
    async play(){clips.push(this)}
    pause(){} removeAttribute(){}
  })
  vi.stubGlobal('URL',class extends URL {static createObjectURL(){return 'blob:mock'} static revokeObjectURL(){}})
  vi.stubGlobal('fetch',vi.fn(async(_,init)=>{
    requests.push(JSON.parse(init.body).text)
    if(requests.length===3)await new Promise((_,reject)=>init.signal.addEventListener('abort',()=>{cancelled=true;reject(Error('cancelled'))}))
    return new Response('test')
  }))
  const client=fixtureClient('test')
  const token=vi.spyOn(client,'token')
  const job=playback('',{client,settings:{...initialState().settings,synthesis:ariesRef}},false,undefined,true)
  job.push('First sentence. Second sentence. Third sentence.',true)
  await vi.waitFor(()=>expect(clips).toHaveLength(1))
  expect(requests).toEqual(['First sentence.','Second sentence.'])
  clips[0].onended()
  await vi.waitFor(()=>expect(requests).toHaveLength(3))
  expect(clips).toHaveLength(2)
  expect(token).toHaveBeenCalledTimes(1)
  job.stop()
  await expect(job.done).rejects.toThrow()
  expect(cancelled).toBe(true)
})
