import { useEffect, useRef, useState } from 'react'
import type { VoiceConnection, VoiceContext, VoiceEvent, VoiceTransport, VoiceTurn } from './voice-transport'
import { voiceAttachmentSource } from './voice-attachments'

type Phase = 'connecting' | 'listening' | 'transcribing' | 'processing' | 'speaking' | 'playback-blocked' | 'error' | 'offline' | 'unavailable'

export default function useVoiceConnection(transport: VoiceTransport | undefined, microphone: MediaStream | null, online: boolean, context: VoiceContext, onTurn?: (turn: VoiceTurn) => void, nativeEnabled = false, nativeStarted = nativeEnabled) {
  const [phase, setPhase] = useState<Phase>('unavailable')
  const [error, setError] = useState('')
  const [transcript, setTranscript] = useState({final:'',interim:''})
  const [output, setOutput] = useState<MediaStream | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const working = useRef<VoiceConnection | null>(null)
  const nativeInput = useRef(nativeEnabled)
  nativeInput.current = nativeEnabled
  const notify = useRef(onTurn)
  const latest = useRef(context)
  const update = useRef<(() => void) | null>(null)
  notify.current = onTurn
  latest.current = context

  useEffect(() => {
    setOutput(null)
    setError('')
    setTranscript({final:'',interim:''})
    if (!transport || (!microphone && !nativeStarted) || !online) {
      setPhase(!online ? 'offline' : 'unavailable')
      return
    }
    const abort = new AbortController()
    let connection: VoiceConnection | undefined
    let pending = false
    const disconnect = () => {
      abort.abort()
      update.current = null
      working.current = null
      connection?.close()
      connection = undefined
    }
    const fail = (message: string) => {
      disconnect()
      setOutput(null)
      setError(message)
      setPhase('error')
    }
    const onEvent = (event: VoiceEvent) => {
      if (abort.signal.aborted) return
      if (event.type === 'phase') setPhase(event.phase)
      if (event.type === 'transcript') setTranscript({final:event.final,interim:event.interim})
      if (event.type === 'output') setOutput(event.stream)
      if (event.type === 'turn') notify.current?.(event.turn)
      if (event.type === 'failure') fail(event.message)
    }
    setPhase('connecting')
    void (async () => {
      const initial = latest.current
      try {
        const next = await transport.connect({ context: initial, microphone, signal: abort.signal, getFile: voiceAttachmentSource, onEvent })
        if (abort.signal.aborted) { next.close(); return }
        working.current = connection = next
        let applied = initial
        update.current = () => {
          if (pending || abort.signal.aborted) return
          pending = true
          void (async () => {
            try {
              while (!abort.signal.aborted && latest.current !== applied) {
                const target = latest.current
                await next.setContext(target)
                applied = target
              }
            } catch { if (!abort.signal.aborted) fail('The voice service could not update your conversation. Retry to reconnect.') }
            finally { pending = false }
          })()
        }
        next.setMicrophoneEnabled(nativeStarted ? nativeInput.current : !!microphone?.getAudioTracks().some(track => track.enabled))
        update.current()
      } catch { if (!abort.signal.aborted) fail('Could not connect to the voice service. Try again.') }
    })()
    return disconnect
  }, [transport, microphone, online, retryKey, nativeStarted])

  useEffect(() => { if (nativeStarted) working.current?.setMicrophoneEnabled(nativeEnabled) }, [nativeStarted,nativeEnabled])
  useEffect(() => { update.current?.() }, [context])
  return { phase, error, output, transcript, working, retry: () => setRetryKey(n => n + 1) }
}
