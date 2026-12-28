import type { Attachment, Message } from './domain'

export type VoiceContext = {
  conversationId?: string
  messages: readonly Message[]
  model: string
  attachments: readonly Attachment[]
}
export type VoiceTurn = { id: string; user: string; assistant: string; attachmentIds?: readonly string[] }
export type VoiceEvent =
  | { type: 'phase'; phase: 'connecting' | 'listening' | 'transcribing' | 'processing' | 'speaking' | 'playback-blocked' }
  | { type: 'transcript'; final: string; interim: string }
  | { type: 'output'; stream: MediaStream | null }
  | { type: 'turn'; turn: VoiceTurn }
  | { type: 'failure'; message: string }

export type VoiceConnection = {
  // Must replace the applied context in order before the next turn.
  setContext(context: VoiceContext): Promise<void>
  setMicrophoneEnabled(enabled: boolean): void
  finishInput?():void
  speechActivity?(speaking:boolean):void
  resumeOutput?():void
  setSpeakerMuted?(value:boolean):void
  interrupt(): void
  close(): void
}

export type VoiceTransport = {
  connect(input: {
    context: VoiceContext
    microphone: MediaStream | null
    signal: AbortSignal
    getFile(attachment: Attachment): File | undefined
    onEvent(event: VoiceEvent): void
  }): Promise<VoiceConnection>
}
