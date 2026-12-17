# Fathom Voice Mode: service handoff

## What works without a service

In `/app` or an existing chat, select **Start voice mode**. When the draft already has files, the same action is available beside the composer attachment and dictation buttons. The microphone button requests local capture; its subsequent taps enable or disable the audio tracks without ending the session. A Web Audio analyser drives the orb without connecting to the device output. The speaker controls a separate playback element and has nothing to play until a service connects. The camera uses a separate video-only stream.

Images and files are prepared locally and shown in Voice Mode and the current chat's composer. The browser never sends them from Voice Mode in the current build. A file stays in that draft when Voice Mode closes; draft bytes are not persisted after a reload or when navigating away. Voice Mode uses the chat's model registry and leaves unconnected entries disabled. The current registry has one selectable model and does not imply access to an AI voice service. No synthetic reply, transcript or playback sample is generated here.

## Connect a real service

Implement `VoiceTransport` in `src/chat/voice-transport.ts` and inject it into `VoiceMode` from the authenticated chat route. The adapter needs to provide the following:

| Responsibility | Contract |
| --- | --- |
| Authenticate and establish media | Create a short-lived conversation-scoped session server-side. Use WebRTC or appropriately encoded secure duplex streaming. `connect` receives the local microphone and an abort signal. Never embed provider credentials in the frontend. Only send media when voice is requested and honor disabled audio tracks. |
| Recognize and generate speech | Run recognition, turn detection and speech synthesis through the real service. Emit listening, processing and speaking phases from actual events. Supply one playable remote audio stream with an `output` event; playback volume and mute stay client-side. |
| Switch model and send context | Apply `setContext` in order and acknowledge changes before the next turn. Preserve the conversation ID and history. Expose real capabilities and supported models through the existing shared registry; reject unsupported model changes without silently switching. |
| Handle attachments | Resolve local bytes via `getFile(attachment)`, not the private blob URL. Validate sizes, types, authorization and processing capabilities server-side. Deduplicate by attachment ID and preserve the attachment-to-turn relationship. Surface upload or processing failures; don't mark an attachment sent before acknowledgment. |
| Persist the conversation | Wire `onTurn` into the authoritative chat store. Give each confirmed turn a stable server ID and reconcile it against existing messages (including after recovery). Route temporary chat data through the project's temporary-session rules. |
| Interrupt and recover | Cancel generation and drain queued playback on `interrupt()`; emit the next true phase. Stop transmitting and release remote resources on abort or close. Reconnect using the latest context without resending acknowledged turns. Send a safe, user-facing failure message; distinguish offline, authentication expiry, rate limits and session closure. |

No paid providers, secrets, backend routes or production configuration are added by this change.
