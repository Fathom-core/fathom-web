import { useCallback, useEffect, useRef, useState } from 'react'

export const stopTracks = (stream: MediaStream | null) => stream?.getTracks().forEach(track => track.stop())

export function mediaError(error: unknown, device: 'microphone' | 'camera') {
  const name = error instanceof Error || error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return `Allow ${device} access in your browser settings, then try again.`
  if (name === 'NotFoundError') return `No ${device} was found on this device.`
  if (name === 'NotReadableError') return `The ${device} is busy or unavailable. Close other apps using it and retry.`
  return `Could not start the ${device}. Try again.`
}

export function useVoiceMicrophone() {
  const [state, setState] = useState<'idle' | 'requesting' | 'live' | 'muted' | 'error'>('idle')
  const [error, setError] = useState('')
  const [speaking, setSpeaking] = useState(false)
  const stream = useRef<MediaStream | null>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const dispose = useRef<(() => void) | null>(null)
  const pending = useRef<AbortController | null>(null)
  const muted = useRef(false)

  const stop = useCallback(() => {
    pending.current?.abort()
    pending.current = null
    dispose.current?.()
    dispose.current = null
    stopTracks(stream.current)
    stream.current = null
    muted.current = false
  }, [])
  useEffect(() => stop, [stop])

  const start = async () => {
    if (pending.current || stream.current) return stream.current
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('error')
      setError('This browser cannot access a microphone. Use a supported browser over HTTPS.')
      return null
    }
    const attempt = new AbortController()
    pending.current = attempt
    setSpeaking(false)
    setState('requesting')
    setError('')
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false })
      if (attempt.signal.aborted) { stopTracks(media); return null }
      const tracks = media.getAudioTracks()
      if (!tracks.some(track => track.readyState === 'live')) { stopTracks(media); throw new DOMException('No microphone', 'NotFoundError') }
      stream.current = media
      const ended = () => {
        stop()
        setSpeaking(false)
        setState('error')
        setError('The microphone disconnected. Select the microphone to reconnect.')
      }
      tracks.forEach(track => {
        track.addEventListener('ended', ended)
      })
      let context: AudioContext | undefined
      let timer: number | undefined
      let source: MediaStreamAudioSourceNode | undefined
      let analyser: AnalyserNode | undefined
      dispose.current = () => {
        clearInterval(timer)
        source?.disconnect()
        analyser?.disconnect()
        void context?.close().catch(() => {})
        canvas.current?.style.removeProperty('--voice-level')
        tracks.forEach(track => {
          track.removeEventListener('ended', ended)
        })
      }
      // An unavailable Web Audio meter should not discard a working microphone.
      try {
        if (window.AudioContext) {
          const ctx = context = new AudioContext()
          source = ctx.createMediaStreamSource(media)
          const meter = analyser = ctx.createAnalyser()
          meter.fftSize = 512
          source.connect(meter) // Don't feed the local input back to the speakers.
          void ctx.resume().catch(() => {})
          let lastVoice = -Infinity
          let wasSpeaking = false
          let voicedSamples=0
          let smoothed = 0
          const samples = new Uint8Array(meter.fftSize)
          const levels = Array<number>(24).fill(0)
          timer = window.setInterval(() => {
            let amplitude = 0
            if(muted.current || document.hidden)voicedSamples=0
            if (!muted.current && !document.hidden && ctx.state === 'running') {
              meter.getByteTimeDomainData(samples)
              const rms = Math.sqrt(samples.reduce((sum, n) => sum + ((n - 128) / 128) ** 2, 0) / samples.length)
              voicedSamples = rms > 0.025 ? voicedSamples+1 : 0
              if (voicedSamples >= 3) lastVoice = performance.now()
              amplitude = Math.min(1, rms * 5)
            }
            const active = !muted.current && !document.hidden && performance.now() - lastVoice < 350
            if (active !== wasSpeaking) { wasSpeaking = active; setSpeaking(active) }
            smoothed = muted.current ? 0 : smoothed * .65 + amplitude * .35
            levels.shift()
            levels.push(amplitude)
            canvas.current?.querySelectorAll<HTMLElement>('.fv-wave i').forEach((bar,i)=>{
              bar.style.height = (3+levels[i]*26)+'px'
            })
            canvas.current?.style.setProperty('--voice-level', smoothed.toFixed(3))
          }, 65)
        }
      } catch { /* Media remains available even if visualization does not. */ }
      setState('live')
      return media
    } catch (reason) {
      if (!attempt.signal.aborted) { setState('error'); setError(mediaError(reason, 'microphone')) }
      return null
    } finally { if (pending.current === attempt) pending.current = null }
  }

  const timeout = () => {
    if (!pending.current) return
    stop()
    setState('error')
    setError('Microphone permission timed out. Check browser permissions and retry.')
  }
  const toggle = () => {
    if (!stream.current) return undefined
    muted.current = !muted.current
    stream.current.getAudioTracks().forEach(track => { track.enabled = !muted.current })
    if (muted.current) { setSpeaking(false); canvas.current?.style.removeProperty('--voice-level') }
    setState(muted.current ? 'muted' : 'live')
    return !muted.current
  }
  return { state, error, speaking, canvas, stream, start, stop, toggle, timeout }
}
