// @vitest-environment jsdom
import {fixtureClient} from './account-fixture'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ChatApp from './ChatApp'
import VoiceMode from './VoiceMode'
import { initialState, saveState } from './domain'
import type { VoiceContext, VoiceEvent, VoiceTransport } from './voice-transport'
import { stageAttachments, voiceAttachmentSource } from './voice-attachments'

const file = (name = 'note.txt', type = 'text/plain') => new File(['Voice context'], name, { type })
const track = () => Object.assign(new EventTarget(), { enabled: true, readyState: 'live', stop: vi.fn() })
const stream = (audio: ReturnType<typeof track>) => ({ getTracks: () => [audio], getAudioTracks: () => [audio] } as unknown as MediaStream)
const microphone = (handler = vi.fn()) => Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: handler } })
const button = (name: string) => screen.getByRole('button', { name })
const context: VoiceContext = { conversationId: 'existing', model: 'fathom-preview', attachments: [], messages: [] }
const props = () => ({ models: [
  { id: 'fathom-preview', name: 'Fathom Preview', provider: 'Test', providerId: 'custom', category: 'test', available: true, capabilities: [], context: '' },
  { id: 'disabled', name: 'Open model concept', provider: 'Test', providerId: 'custom', category: 'test', available: false, capabilities: [], context: '' },
], context, close: vi.fn(), selectModel: vi.fn(), favorites: [], reducedMotion: true, outputVolume: 70, online: true, addFiles: vi.fn(() => ''), removeFile: vi.fn() })

beforeEach(() => {
  localStorage.clear()
  history.replaceState(null, '', '/app')
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  Element.prototype.scrollTo = vi.fn()
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:voice-test') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
})
afterEach(() => { cleanup(); Reflect.deleteProperty(navigator, 'mediaDevices'); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Fathom Voice Mode', () => {
  it('opens from the real composer, stages attachments and preserves the existing conversation when closed', async () => {
    const saved = initialState()
    saved.conversations = [{ id: 'existing', title: 'Prior chat', messages: [{ id: 'prior', role: 'user', text: 'Keep this in history', at: 1 }], updated: 1, model: 'fathom-preview', reasoning: 'Fast', tools: [] }]
    saveState(saved)
    history.replaceState(null, '', '/app/chat/existing')
    const { container } = render(<ChatApp />)
    fireEvent.click(button('Start voice mode'))
    expect(screen.getByText(/AI voice isn’t connected/)).toBeTruthy()
    fireEvent.click(button('Add attachment'))
    expect(button('Upload picture')).toBeTruthy()
    fireEvent.click(button('Upload file'))
    const input = container.querySelector('input[aria-label="Select files"]')!
    fireEvent.change(input, { target: { files: [] } })
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.change(input, { target: { files: [file()] } })
    expect(button('Preview note.txt')).toBeTruthy()
    fireEvent.click(button('Preview note.txt'))
    await waitFor(() => expect(screen.getByText('Voice context')).toBeTruthy())
    fireEvent.keyDown(button('Close attachment preview'), { key: 'Escape' })
    fireEvent.click(button('End voice session'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('Keep this in history')).toBeTruthy()
    expect(screen.getByText('note.txt')).toBeTruthy()
    expect(location.pathname).toBe('/app/chat/existing')
    fireEvent.click(button('Start voice mode'))
    expect(button('Preview note.txt')).toBeTruthy()
  })

  it('uses the registry and active model, dismisses popovers, and keeps attachments during model selection', () => {
    const config = props()
    const attachment = stageAttachments([file()], 10).accepted[0]
    render(<VoiceMode {...config} context={{ ...context, attachments: [attachment] }} />)
    fireEvent.click(button('Voice model: Fathom Preview'))
    const picker = screen.getByLabelText('Voice models')
    expect(within(picker).getByText('Open model concept').closest('button')?.disabled).toBe(true)
    expect(within(picker).getByText('Fathom Preview').closest('button')?.getAttribute('aria-current')).toBe('true')
    fireEvent.change(screen.getByLabelText('Search models'), { target: { value: 'no match' } })
    expect(screen.getByText('No matching models.')).toBeTruthy()
    fireEvent.pointerDown(screen.getByText('Ready when you are'))
    expect(screen.queryByLabelText('Voice models')).toBeNull()
    fireEvent.click(button('Voice model: Fathom Preview'))
    fireEvent.click(within(screen.getByLabelText('Voice models')).getByRole('button', { name: /Fathom Preview/ }))
    expect(config.selectModel).toHaveBeenCalledWith('fathom-preview')
    expect(button('Preview note.txt')).toBeTruthy()
  })

  it('turns off the actual track repeatedly, without changing speaker mute; releases it on end', async () => {
    const input = track()
    microphone(vi.fn().mockResolvedValue(stream(input)))
    const config = props()
    render(<VoiceMode {...config} />)
    fireEvent.click(button('Enable microphone'))
    await screen.findByRole('button', { name: 'Mute microphone' })
    fireEvent.click(button('Mute speaker'))
    for (let i = 0; i < 3; i++) {
      fireEvent.click(button('Mute microphone'))
      expect(input.enabled).toBe(false)
      expect(button('Unmute speaker')).toBeTruthy()
      fireEvent.click(button('Unmute microphone'))
      expect(input.enabled).toBe(true)
    }
    fireEvent.click(button('End voice session'))
    expect(input.stop).toHaveBeenCalledTimes(1)
    expect(config.close).toHaveBeenCalledTimes(1)
  })

  it('releases a microphone that resolves after the dialog has already closed', async () => {
    const input = track()
    let resolve!: (s: MediaStream) => void
    microphone(vi.fn(() => new Promise<MediaStream>(done => { resolve = done })))
    const { unmount } = render(<VoiceMode {...props()} />)
    fireEvent.click(button('Enable microphone'))
    unmount()
    await act(async () => resolve(stream(input)))
    expect(input.stop).toHaveBeenCalledTimes(1)
  })

  it('handles unsupported and denied devices, and camera cancellation does not close voice', async () => {
    render(<VoiceMode {...props()} />)
    fireEvent.click(button('Enable microphone'))
    expect(screen.getByText(/browser cannot access a microphone/)).toBeTruthy()
    microphone(vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')))
    fireEvent.click(button('Retry microphone'))
    await screen.findByText(/Allow microphone access in your browser/)
    fireEvent.click(button('Add attachment'))
    fireEvent.click(button('Take picture'))
    await screen.findByText(/Allow camera access in your browser/)
    fireEvent.click(button('Close camera'))
    expect(screen.queryByRole('group', { name: 'Camera' })).toBeNull()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('does not touch the mic when muting a real adapter output, and closes the adapter offline', async () => {
    const input = track()
    microphone(vi.fn().mockResolvedValue(stream(input)))
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    const connection = { close: vi.fn(), interrupt: vi.fn(), setContext: vi.fn().mockResolvedValue(undefined), setMicrophoneEnabled: vi.fn() }
    let emit!: (event: VoiceEvent) => void
    const transport: VoiceTransport = { connect: vi.fn(async ({ onEvent }) => { emit = onEvent; return connection }) }
    const config = { ...props(), transport }
    const { container, rerender } = render(<VoiceMode {...config} />)
    fireEvent.click(button('Enable microphone'))
    await waitFor(() => expect(connection.setMicrophoneEnabled).toHaveBeenCalledWith(true))
    await act(async () => { emit({ type: 'output', stream: stream(track()) }); emit({ type: 'phase', phase: 'speaking' }) })
    expect(screen.getByText('Fathom is speaking')).toBeTruthy()
    fireEvent.click(button('Mute speaker'))
    expect(container.querySelector('audio')?.muted).toBe(true)
    expect(input.enabled).toBe(true)
    fireEvent.click(button('Interrupt response'))
    expect(connection.interrupt).toHaveBeenCalledOnce()
    const changed = { ...context, model: 'next-model', attachments: stageAttachments([file()], 10).accepted }
    rerender(<VoiceMode {...config} context={changed} />)
    await waitFor(() => expect(connection.setContext).toHaveBeenCalledWith(changed))
    expect(transport.connect).toHaveBeenCalledOnce()
    rerender(<VoiceMode {...config} context={changed} online={false} />)
    expect(connection.close).toHaveBeenCalledOnce()
    expect(container.querySelector('audio')?.srcObject).toBeNull()
    expect(screen.getByText(/You’re offline/)).toBeTruthy()
    expect(input.enabled).toBe(true)
    rerender(<VoiceMode {...config} context={changed} />)
    await waitFor(() => expect(transport.connect).toHaveBeenCalledTimes(2))
  })

  it('retains the typed source file without treating it as remotely uploaded and enforces limits', () => {
    const source = file()
    const result = stageAttachments([source, file('unsupported.exe', 'application/x-msdownload'), file('other.txt')], 1)
    expect(result.accepted).toHaveLength(1)
    expect(voiceAttachmentSource(result.accepted[0])).toBe(source)
    expect(result.errors.join(' ')).toMatch(/unsupported.*Maximum 10/)
    expect(stageAttachments([source], 1, true).accepted).toHaveLength(0)
  })
})

it('strips Markdown links, citations and formatting while keeping sentence boundaries',async()=>{
  const {speechParts} = await import('./speech')
  expect(speechParts('# Welcome\n\nRead **this** [link](https://example.org). [D1]\n\nThen continue!',30))
    .toEqual(['Welcome\n\nRead this link.', 'Then continue!'])
  expect(speechParts('One sentence. Another sentence.',20)).toEqual(['One sentence.','Another sentence.'])
})

it('cancels provider capture without submitting audio, even on a late recorder event',async()=>{
  const {capture} = await import('./speech')
  const fetcher = vi.fn()
  vi.stubGlobal('fetch',fetcher)
  const release = vi.fn()
  vi.stubGlobal('MediaRecorder',class {
    static isTypeSupported(){return true}
    state='recording'
    onstop=()=>{}
    start(){}
    stop(){release();this.onstop()}
  })
  const abort = new AbortController()
  const job = capture(stream(track()),{client:null,settings:{...initialState().settings,recognition:'explicit'}},abort.signal,vi.fn())
  abort.abort()
  await expect(job.text).rejects.toMatchObject({name:'AbortError'})
  expect(release).toHaveBeenCalledOnce()
  expect(fetcher).not.toHaveBeenCalled()
})

it('does not send or retry speech after a transcription failure', async()=>{
  const {pipeline} = await import('./speech')
  const ask = vi.fn()
  const notify = vi.fn()
  vi.stubGlobal('SpeechRecognition',class {
    onerror = (_event:unknown)=>{}
    start(){queueMicrotask(()=>this.onerror({error:'network'}))}
    abort(){}
  })
  const transport = pipeline(()=>({settings:initialState().settings,client:null,ask,validate:()=>{}}))
  const connection = await transport.connect({context,microphone:stream(track()),signal:new AbortController().signal,getFile:()=>undefined,onEvent:notify})
  connection.setMicrophoneEnabled(true)
  await waitFor(()=>expect(notify).toHaveBeenCalledWith({type:'failure',message:expect.stringMatching(/network/)}))
  expect(ask).not.toHaveBeenCalled()
  connection.close()
})

it('does not submit partial native transcripts if recognition ends before a final result', async()=>{
  const {capture} = await import('./speech')
  vi.stubGlobal('SpeechRecognition',class {
    onresult=(_event:unknown)=>{}
    onend=()=>{}
    start(){queueMicrotask(()=>{this.onresult({results:[Object.assign([{transcript:'partial'}],{isFinal:false})]});this.onend()})}
    abort(){}
  })
  const job=capture(null,{settings:initialState().settings,client:null},new AbortController().signal,vi.fn(),true)
  await expect(job.text).rejects.toThrow('No speech detected')
})

it('restarts quiet native dictation but never retries a denied microphone',async()=>{
  const {continuousDictation}=await import('./speech')
  const sessions:any[]=[]
  vi.stubGlobal('SpeechRecognition',class {
    onerror=(_event:unknown)=>{}
    onend=()=>{}
    start(){sessions.push(this)}
    abort(){}
  })
  const updates=vi.fn()
  const job=continuousDictation(new AbortController().signal,updates)
  sessions[0].onerror({error:'no-speech'})
  await waitFor(()=>expect(sessions.length).toBe(2),{timeout:1500})
  sessions[1].onerror({error:'not-allowed'})
  await expect(job.text).rejects.toThrow('Allow microphone')
  expect(sessions.length).toBe(2)
})

it('submits one finalized conversational utterance after a natural pause without Finish turn',async()=>{
  const {pipeline}=await import('./speech')
  const instances:any[]=[]
  vi.stubGlobal('SpeechRecognition',class {
    onerror=(_event:unknown)=>{}
    onend=()=>{}
    onresult=(_event:unknown)=>{}
    onspeechstart=()=>{}
    start(){instances.push(this)}
    stop(){this.onend()}
    abort(){}
  })
  const ask=vi.fn(async(_text:string)=> ({text:'answer',privateReply:false}))
  const transport=pipeline(()=>({settings:initialState().settings,client:null,ask,validate:()=>{}}))
  const notify=vi.fn()
  const connection=await transport.connect({context,microphone:null,signal:new AbortController().signal,getFile:()=>undefined,onEvent:notify})
  connection.setSpeakerMuted?.(true)
  connection.setMicrophoneEnabled(true)
  instances[0].onresult({results:[Object.assign([{transcript:'first word'}],{isFinal:true})]})
  instances[0].onend()
  await waitFor(()=>expect(instances.length).toBe(2),{timeout:1200})
  instances[1].onspeechstart()
  instances[1].onresult({results:[Object.assign([{transcript:'more words'}],{isFinal:false})]})
  expect(ask).not.toHaveBeenCalled()
  instances[1].onresult({results:[Object.assign([{transcript:'more words'}],{isFinal:true})]})
  await waitFor(()=>expect(ask).toHaveBeenCalledTimes(1),{timeout:2400})
  expect(ask.mock.calls[0][0]).toBe('first word more words')
  connection.close()
})

it('never automatically submits canceled or empty conversational turns',async()=>{
  const {pipeline}=await import('./speech')
  const instances:any[]=[]
  vi.stubGlobal('SpeechRecognition',class {
    onerror=(_event:unknown)=>{}
    onend=()=>{}
    onresult=(_event:unknown)=>{}
    start(){instances.push(this)}
    stop(){this.onend()}
    abort(){}
  })
  const ask=vi.fn()
  const transport=pipeline(()=>({settings:initialState().settings,client:null,ask,validate:()=>{}}))
  const connection=await transport.connect({context,microphone:null,signal:new AbortController().signal,getFile:()=>undefined,onEvent:()=>{}})
  connection.setMicrophoneEnabled(true)
  instances[0].onend()
  expect(ask).not.toHaveBeenCalled()
  await waitFor(()=>expect(instances.length).toBe(2),{timeout:1200})
  instances[1].onresult({results:[Object.assign([{transcript:'do not send'}],{isFinal:true})]})
  connection.setMicrophoneEnabled(false)
  await new Promise(r=>setTimeout(r,1700))
  expect(ask).not.toHaveBeenCalled()
  connection.close()
})

it('native microphone mute during a spoken response preserves the transport and speaker output',async()=>{
  const connection={setContext:vi.fn(async()=>{}),setMicrophoneEnabled:vi.fn(),setSpeakerMuted:vi.fn(),interrupt:vi.fn(),close:vi.fn()}
  let event!:(e:VoiceEvent)=>void
  let signal!:AbortSignal
  const transport:VoiceTransport={connect:vi.fn(async input=>{event=input.onEvent;signal=input.signal;return connection})}
  render(<VoiceMode {...props()} nativeRecognition transport={transport}/>)
  fireEvent.click(button('Enable microphone'))
  await waitFor(()=>expect(connection.setMicrophoneEnabled).toHaveBeenCalledWith(true))
  act(()=>event({type:'phase',phase:'speaking'}))
  fireEvent.click(button('Mute microphone'))
  await waitFor(()=>expect(connection.setMicrophoneEnabled).toHaveBeenLastCalledWith(false))
  expect(screen.getByText('Fathom is speaking')).toBeTruthy()
  expect(signal.aborted).toBe(false)
  expect(transport.connect).toHaveBeenCalledTimes(1)
  expect(connection.close).not.toHaveBeenCalled()
  fireEvent.click(button('Unmute microphone'))
  await waitFor(()=>expect(connection.setMicrophoneEnabled).toHaveBeenLastCalledWith(true))
  expect(transport.connect).toHaveBeenCalledTimes(1)
})

it('replays the same paid-provider audio after autoplay denial without another request and revokes on finish',async()=>{
  const {playback}=await import('./speech')
  const fetcher=vi.fn(async()=>new Response(new Uint8Array([1,2,3]),{headers:{'content-type':'audio/mpeg'}}))
  vi.stubGlobal('fetch',fetcher)
  const audioInstances:any[]=[]
  vi.stubGlobal('Audio',class {
    onended=()=>{}
    onerror=()=>{}
    src=''
    volume=1
    play=vi.fn().mockRejectedValueOnce(new DOMException('Tap to play','NotAllowedError')).mockResolvedValue(undefined)
    pause=vi.fn()
    removeAttribute=vi.fn()
    constructor(){audioInstances.push(this)}
  })
  const notify=vi.fn()
  const client=fixtureClient('voice-test')
  const job=playback('Test response.',{client,settings:{...initialState().settings,synthesis:'test:model'}},false,notify)
  await waitFor(()=>expect(notify).toHaveBeenCalledWith(true))
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(URL.revokeObjectURL).not.toHaveBeenCalled()
  job.pause(false)
  await waitFor(()=>expect(notify).toHaveBeenLastCalledWith(false))
  expect(audioInstances[0].play).toHaveBeenCalledTimes(2)
  expect(fetcher).toHaveBeenCalledTimes(1)
  audioInstances[0].onended()
  await job.done
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)
})

it('cancels audio blocked by autoplay and revokes its object URL without refetch',async()=>{
  const {playback}=await import('./speech')
  const fetcher=vi.fn(async()=>new Response(new Uint8Array([1]),{headers:{'content-type':'audio/mpeg'}}))
  vi.stubGlobal('fetch',fetcher)
  vi.stubGlobal('Audio',class {
    play=vi.fn().mockRejectedValue(new DOMException('Tap to play','NotAllowedError'))
    pause=vi.fn()
    removeAttribute=vi.fn()
  })
  const notify=vi.fn()
  const client=fixtureClient('voice-test')
  const job=playback('Test response.',{client,settings:{...initialState().settings,synthesis:'test:model'}},false,notify)
  await waitFor(()=>expect(notify).toHaveBeenCalledWith(true))
  job.stop()
  await expect(job.done).rejects.toThrow('Playback stopped')
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('offers a specific manual playback action in voice mode without reconnecting',async()=>{
  const connection={setContext:vi.fn(async()=>{}),setMicrophoneEnabled:vi.fn(),setSpeakerMuted:vi.fn(),interrupt:vi.fn(),close:vi.fn(),resumeOutput:vi.fn()}
  let event!:(e:VoiceEvent)=>void
  const transport:VoiceTransport={connect:vi.fn(async input=>{event=input.onEvent;return connection})}
  render(<VoiceMode {...props()} nativeRecognition transport={transport}/>)
  fireEvent.click(button('Enable microphone'))
  await waitFor(()=>expect(connection.setMicrophoneEnabled).toHaveBeenCalledWith(true))
  act(()=>event({type:'phase',phase:'playback-blocked'}))
  expect(screen.getByText('Audio ready to play')).toBeTruthy()
  fireEvent.click(button('Enable playback'))
  expect(connection.resumeOutput).toHaveBeenCalledTimes(1)
  expect(transport.connect).toHaveBeenCalledTimes(1)
})

it('read-aloud shows Enable playback for blocked audio and uses the same downloaded result',async()=>{
  const {useReader}=await import('./SpeechControls')
  const fetcher=vi.fn(async()=>new Response(new Uint8Array([1]),{headers:{'content-type':'audio/mpeg'}}))
  vi.stubGlobal('fetch',fetcher)
  let audio:any
  vi.stubGlobal('Audio',class {
    onended=()=>{}
    play=vi.fn().mockRejectedValueOnce(new DOMException('Tap to play','NotAllowedError')).mockResolvedValue(undefined)
    pause=vi.fn()
    removeAttribute=vi.fn()
    constructor(){audio=this}
  })
  const client=fixtureClient('voice-test')
  const fail=vi.fn()
  function Reader(){
    const reader=useReader({client,settings:{...initialState().settings,synthesis:'test:model'}},'/app',fail)
    return <>{reader.controls('message','A short response')}</>
  }
  render(<Reader/>)
  fireEvent.click(button('Read aloud'))
  await screen.findByRole('button',{name:'Enable playback'})
  fireEvent.click(button('Enable playback'))
  await screen.findByRole('button',{name:'Pause reading'})
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(audio.play).toHaveBeenCalledTimes(2)
  fireEvent.click(button('Stop reading'))
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)
  expect(fail).not.toHaveBeenCalled()
})

it('bounds stalled recognition startup without looping permission prompts or accepting stale callbacks',async()=>{
  const {continuousDictation}=await import('./speech')
  vi.useFakeTimers()
  const sessions:any[]=[]
  vi.stubGlobal('SpeechRecognition',class {
    onstart=()=>{}
    onspeechstart=()=>{}
    onend=()=>{}
    onresult=(_event:unknown)=>{}
    start(){sessions.push(this)}
    abort=vi.fn()
  })
  try {
    const ready=vi.fn()
    const show=vi.fn()
    const job=continuousDictation(new AbortController().signal,show,false,()=>{},ready)
    const result=job.text.catch(e=>e)
    await vi.advanceTimersByTimeAsync(19000)
    expect(ready).not.toHaveBeenCalled()
    sessions[0].onstart()
    expect(ready).toHaveBeenCalledOnce()
    sessions[0].onresult({results:[Object.assign([{transcript:'confirmed first segment'}],{isFinal:true})]})
    sessions[0].onend()
    await vi.advanceTimersByTimeAsync(350)
    expect(sessions).toHaveLength(2)
    // Old engine start/speech callbacks must not clear the new engine watchdog.
    sessions[0].onspeechstart()
    sessions[0].onstart()
    await vi.advanceTimersByTimeAsync(20000)
    expect((await result).message).toMatch(/did not start/)
    expect(sessions[1].abort).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(30000)
    expect(sessions).toHaveLength(2)
    expect(ready).toHaveBeenCalledOnce()
    expect(show).toHaveBeenLastCalledWith('confirmed first segment','')
  } finally {vi.useRealTimers()}
})

it('keeps obvious speaker echo out of the interruption transcript',async()=>{
  const {discardPlaybackEcho}=await import('./speech')
  const spoken='Here is the answer. We can build a website today.'
  expect(discardPlaybackEcho('we can build a website today',spoken)).toBe('')
  expect(discardPlaybackEcho('Here is the answer, actually hold on',spoken)).toBe('actually hold on')
  expect(discardPlaybackEcho('Wait what about mobile?',spoken)).toBe('Wait what about mobile?')
  expect(discardPlaybackEcho('we can bill a website today',spoken)).toBe('')
  expect(discardPlaybackEcho('we can build website today',spoken)).toBe('')
  expect(discardPlaybackEcho('website today',spoken)).toBe('')
  expect(discardPlaybackEcho('first dancer','First answer.')).toBe('first dancer')
  expect(discardPlaybackEcho('good knight','Good night.')).toBe('')
})

it('shows a live transcript without a Finish turn control',async()=>{
  const connection={setContext:vi.fn(async()=>{}),setMicrophoneEnabled:vi.fn(),interrupt:vi.fn(),close:vi.fn(),finishInput:vi.fn()}
  let event!:(e:VoiceEvent)=>void
  const transport:VoiceTransport={connect:vi.fn(async input=>{event=input.onEvent;return connection})}
  render(<VoiceMode {...props()} nativeRecognition transport={transport}/>)
  fireEvent.click(button('Enable microphone'))
  await waitFor(()=>expect(connection.setMicrophoneEnabled).toHaveBeenCalledWith(true))
  act(()=>{event({type:'phase',phase:'listening'});event({type:'transcript',final:'Hello',interim:'Fathom'})})
  expect(screen.getByLabelText('Live transcript').textContent).toBe('Hello Fathom')
  expect(screen.queryByRole('button',{name:'Finish turn'})).toBeNull()
  expect(screen.queryByText(/Tap Interrupt to speak again/)).toBeNull()
  act(()=>event({type:'transcript',final:'Hello Fathom',interim:'how are you'}))
  expect(screen.getByLabelText('Live transcript').textContent).toBe('Hello Fathom how are you')
})

it('interrupts native playback for novel speech without losing the beginning of the next turn',async()=>{
  const {pipeline}=await import('./speech')
  vi.spyOn(navigator,'userAgent','get').mockReturnValue('Mozilla/5.0 Chrome/140.0.0.0')
  const mic = Object.assign(track(),{getSettings:()=>({echoCancellation:true})})
  const recs:any[]=[]
  vi.stubGlobal('SpeechRecognition',class {
    start(audioTrack?:MediaStreamTrack){recs.push(this);this.audioTrack=audioTrack}
    audioTrack?:MediaStreamTrack; stop(){this.onend()} abort(){}
    onend=()=>{}; onresult=(_e:unknown)=>{}
  })
  const utterances:any[]=[]
  const synth={getVoices:()=>[],speak:vi.fn(u=>{utterances.push(u);u.onstart()}),cancel:vi.fn(),resume:vi.fn(),pause:vi.fn()}
  vi.stubGlobal('speechSynthesis',synth)
  vi.stubGlobal('SpeechSynthesisUtterance',class {constructor(public text:string){}})
  const ask=vi.fn(async(_text:string)=>({text:'Here is the first answer.',privateReply:false}))
  const event=vi.fn()
  const transport=pipeline(()=>({settings:initialState().settings,client:null,ask,validate:()=>{}}))
  const connection=await transport.connect({context,microphone:stream(mic),signal:new AbortController().signal,getFile:()=>undefined,onEvent:event})
  const emit=(r:any,text:string,isFinal:boolean)=>r.onresult({results:[Object.assign([{transcript:text}],{isFinal})]})
  connection.setMicrophoneEnabled(true)
  emit(recs[0],'First question',true)
  await waitFor(()=>expect(utterances.length).toBe(1),{timeout:2500})
  expect(recs).toHaveLength(2)
  expect(recs[1].audioTrack).toBe(mic)
  const canceled=synth.cancel.mock.calls.length
  emit(recs[1],'Here is the first answer',true)
  expect(ask).toHaveBeenCalledTimes(1)
  expect(synth.cancel.mock.calls).toHaveLength(canceled)
  emit(recs[1],'Here is a first answer',true)
  emit(recs[1],'Wait another question',false)
  expect(synth.cancel.mock.calls).toHaveLength(canceled)
  expect(ask).toHaveBeenCalledOnce()
  emit(recs[1],'Wait another question',true)
  expect(synth.cancel.mock.calls.length).toBeGreaterThan(canceled)
  expect(event).toHaveBeenCalledWith({type:'transcript',final:'Wait another question',interim:''})
  await waitFor(()=>expect(ask).toHaveBeenCalledTimes(2),{timeout:2500})
  expect(ask.mock.calls[1][0]).toBe('Wait another question')
  connection.close()
})

it('uses manual interrupt for provider STT and ignores loud playback activity',async()=>{
  const {pipeline}=await import('./speech')
  const records:any[]=[]
  vi.stubGlobal('MediaRecorder',class {
    static isTypeSupported(){return true}
    state='inactive';ondataavailable=(_e:unknown)=>{};onstop=()=>{}
    start(){this.state='recording';records.push(this)}
    stop(){if(this.state==='inactive')return;this.state='inactive';this.ondataavailable({data:new Blob(['synthetic speech'])});this.onstop()}
  })
  const fetcher=vi.fn(async()=>new Response(JSON.stringify({text:'User utterance'}),{headers:{'content-type':'application/json'}}))
  vi.stubGlobal('fetch',fetcher)
  const utterances:any[]=[]
  const synth={getVoices:()=>[],speak:vi.fn(u=>{utterances.push(u);u.onstart()}),cancel:vi.fn(),resume:vi.fn(),pause:vi.fn()}
  vi.stubGlobal('speechSynthesis',synth)
  vi.stubGlobal('SpeechSynthesisUtterance',class {constructor(public text:string){}})
  const ask=vi.fn(async(_text:string)=>({text:'A spoken answer.',privateReply:false}))
  const transport=pipeline(()=>({settings:{...initialState().settings,recognition:'test:model'},client:fixtureClient('voice-test'),ask,validate:()=>{}}))
  const connection=await transport.connect({context,microphone:stream(track()),signal:new AbortController().signal,getFile:()=>undefined,onEvent:()=>{}})
  connection.setMicrophoneEnabled(true)
  expect(records).toHaveLength(1)
  connection.finishInput?.()
  await waitFor(()=>expect(utterances).toHaveLength(1))
  expect(records).toHaveLength(1)
  expect(fetcher).toHaveBeenCalledTimes(1)
  const canceled=synth.cancel.mock.calls.length
  connection.speechActivity?.(true)
  expect(synth.cancel.mock.calls).toHaveLength(canceled)
  expect(records).toHaveLength(1)
  connection.interrupt()
  expect(synth.cancel.mock.calls.length).toBeGreaterThan(canceled)
  expect(records).toHaveLength(1)
  await waitFor(()=>expect(records).toHaveLength(2))
  expect(fetcher).toHaveBeenCalledTimes(1)
  connection.finishInput?.()
  await waitFor(()=>expect(ask).toHaveBeenCalledTimes(2))
  expect(fetcher).toHaveBeenCalledTimes(2)
  connection.close()
})
