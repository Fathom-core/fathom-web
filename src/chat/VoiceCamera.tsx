import { useEffect, useRef, useState } from 'react'
import { Camera, X } from 'lucide-react'
import { mediaError, stopTracks } from './useVoiceMicrophone'

export default function VoiceCamera({ close, capture }: { close: () => void; capture: (file: File) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const active = useRef(true)
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    active.current = true
    const element = video.current
    let cancelled = false
    let stream: MediaStream | null = null
    if (!navigator.mediaDevices?.getUserMedia) setError('Camera access is unavailable in this browser. Upload a picture instead.')
    else void (async () => {
      try {
        await Promise.resolve() // Skip Strict Mode’s discarded effect before asking for camera access.
        if (cancelled) return
        const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (cancelled) { stopTracks(media); return }
        stream = media
        if (!element || !media.getVideoTracks().length) throw new DOMException('No camera', 'NotFoundError')
        element.srcObject = media
        await element.play()
      } catch (reason) {
        stopTracks(stream)
        if (!cancelled) setError(mediaError(reason, 'camera'))
      }
    })()
    return () => { cancelled = true; active.current = false; stopTracks(stream); if (element) element.srcObject = null }
  }, [])

  const takePhoto = () => {
    const frame = video.current
    if (saving || !frame?.videoWidth || !frame.videoHeight) return
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1920 / Math.max(frame.videoWidth, frame.videoHeight))
    canvas.width = Math.round(frame.videoWidth * scale)
    canvas.height = Math.round(frame.videoHeight * scale)
    const context = canvas.getContext('2d')
    if (!context) { setError('This browser could not prepare the photo. Upload a picture instead.'); return }
    setSaving(true)
    try {
      context.drawImage(frame, 0, 0, canvas.width, canvas.height)
      canvas.toBlob(blob => {
        if (!active.current) return
        setSaving(false)
        if (!blob) { setError('The picture could not be saved. Try again.'); return }
        capture(new File([blob], `Fathom-photo-${Date.now()}.jpg`, { type: blob.type }))
      }, 'image/jpeg', .87)
    } catch { setSaving(false); setError('The picture could not be saved. Try again.') }
  }

  return <div className="fv-inspector" role="group" aria-label="Camera">
    <div className="fv-inspector-head"><strong>Take a picture</strong><button type="button" autoFocus aria-label="Close camera" onClick={close}><X size={17} /></button></div>
    {error && <p role="status">{error}</p>}
    {!ready && !error && <p role="status">Waiting for camera…</p>}
    <video ref={video} data-ready={ready && !error} aria-label="Camera preview" muted playsInline onCanPlay={() => setReady(true)} />
    {ready && !error && <button type="button" className="fv-capture" onClick={takePhoto} disabled={saving}><Camera size={17} /> {saving ? 'Saving…' : 'Capture photo'}</button>}
  </div>
}
