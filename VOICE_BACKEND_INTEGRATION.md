# Phase 7 · Voice interaction

## Using voice

- **Dictate message** starts microphone capture with a timer and live level history. Stop to review and edit the transcript before sending. Cancel discards it. Browser recognition may finalize a phrase automatically.
- **Read aloud** on a completed assistant reply supports pause, resume and stop. Markdown is parsed into readable text and split at paragraph and sentence boundaries. Long replies may require multiple synthesis calls.
- **Start voice mode** opens the full voice panel. Sign in, select a chat model and enable the microphone. Pause after speaking or tap **Finish turn**. Voice mode submits each transcript automatically. The normal chat endpoint persists turns and returns the actual assistant reply. Playback finishes before listening restarts. Tap **Interrupt response** to cut playback short. Microphone mute discards the current recording. Speaker mute skips synthesis. **End** closes the session and returns to the saved chat. Backgrounding ends the session. The guest panel only provides local controls.
- **Settings → Voice & audio** separates speech recognition, spoken responses, voice and volume. Save account settings to sync. Browser voices are device-specific. New attachments in the panel stay local to the composer. Send attachments through text chat. Existing conversation context still applies.

## Render and credentials

No new Render secrets, database migration, separate speech server, native audio packages or WebSockets are required. Use the existing Node 24 backend, Neon account settings, provider encryption key and HTTPS origin. Permit microphone access for the app origin. Forward authenticated POST requests under /api/speech including binary bodies up to 4 MiB, 45-second provider calls and binary MP3 responses. Avoid logging request bodies or authorization headers.

Browser recognition and speech synthesis are the defaults where supported. Browser speech services may process data online. If unavailable, explicitly choose a compatible connected model in Settings. Existing API keys stay encrypted in the provider registry. Refresh the model catalog if necessary. Speech operations resolve opaque references against the authenticated account on every call.

| Operation | Supported connections | Request |
| --- | --- | --- |
| Recognition | OpenAI whisper-1, gpt-4o-transcribe, gpt-4o-mini-transcribe and dated variants of the GPT models. Groq whisper-large-v3 and whisper-large-v3-turbo | POST /api/speech/transcribe/:ref with application/octet-stream. The server uses multipart /audio/transcriptions. |
| Synthesis | OpenAI tts-1, tts-1-hd and gpt-4o-mini-tts including dated mini variants | POST /api/speech/speak/:ref with JSON text and voice. The server requests MP3 from /audio/speech. |
| Conversation | Selected text-capable chat model | Existing authenticated chat turn and stop endpoints |

Connected speech providers and chat models may charge separately. There are no paid discovery probes, automatic retries or automatic provider substitutions. Provider processing may already have started when cancelled. Fathom retains conversation text, without storing voice recordings or synthesized audio. Provider retention policies apply.

## Limits and checks

- Recording requires HTTPS or localhost, microphone permission and either browser recognition or MediaRecorder supporting WebM or MP4. The server also accepts WAV. Silence detection uses Web Audio. Use Finish turn when metering is unavailable. Individual recordings are limited to 60 seconds. An unattended voice-mode timeout discards the clip.
- One concurrent request per operation per account on each backend instance. Synthesis requests are limited to 1,500 characters and 8 MB of output. Check browser playback permissions if the OS blocks automatic audio. Use Read aloud on the saved reply after enabling playback.
- Run `npm ci`, `npm test`, `npm run build` and `node --check server/index.mjs`. Set `TEST_VOICE_WAV` to an absolute local WAV path to exercise multipart byte preservation with a recorded clip. The suite uses mock provider responses and test accounts. It does not measure transcription accuracy.
- For browser verification, run Chromium with a fake audio capture device backed by a recorded WAV. Mock auth, provider catalog, speech and chat responses locally. Verify an editable transcript, automatic end of turn, saved chat ID, MP3 playback and return to listening. Test permission denial, disconnect, mute, interruption and exit on target hardware before release.

Provider references include [OpenAI transcription](https://developers.openai.com/api/docs/guides/speech-to-text), [OpenAI synthesis](https://developers.openai.com/api/docs/guides/text-to-speech) and [Groq transcription](https://console.groq.com/docs/speech-to-text).

## Aries private voice trial (Aura-2 English)

Aries is a built-in *spoken response* option, not a chat model or transcription engine. When available for the one approved account, it defaults on only if that account has not explicitly chosen a speech provider. Existing Browser and BYOK choices are preserved. Voice mode and read-aloud use the same authenticated speech route; ordinary text is sent to Cloudflare. Memory, skill, document and project context uses a local installed voice instead of Aries. The existing microphone capture and interruption controls are unchanged; continuous speech streaming and physical-device verification are separate work.

Deployment (private trial only, disabled by default):
- Apply `migrations/018-aries-voice-pilot.sql` in the Fathom database; grant runtime SELECT/INSERT/UPDATE only on the new table. Revoke any extra default privileges; keep existing data unchanged.
- Configure `CF_VOICE_ACCOUNT_ID` and `CF_VOICE_TOKEN` on Render with an independently authorized Workers AI Free account. **Do not reuse the image account/credential.** Confirm the account's billing plan and allowance first.
- Configure `FATHOM_ARIES_USER_ID` with the single verified Fathom user UUID; `FATHOM_ARIES_DAILY_BYTES=3666` (conservative UTF-8 byte allowance matching the published free allocation; default 500; apply migration 019 before raising the cap above 1000); `FATHOM_ARIES_PILOT_ENABLED=true` only after approval.
- The API pins `@cf/deepgram/aura-2-en`, `speaker: aries`, MP3 output. At most 240 characters in one request. It reserves usage globally before every call, including failed attempts, resets at midnight UTC, never retries or falls back to another provider, and does not store audio or the voice text. No public rollout mode.
- Verify Settings → Voice & audio, Aries selection and one benign read-aloud response. Confirm another account cannot access the route and the usage table records only the reserved bytes. No out-of-pocket spend, no public release until separately reviewed. Disable flag to roll back; personal models remain unchanged.

Provider model: https://developers.cloudflare.com/workers-ai/models/aura-2-en/ and pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/.
