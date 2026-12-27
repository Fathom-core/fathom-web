// Only enable models with a known, implemented endpoint and voice vocabulary.
export const voices = ['alloy','ash','coral','echo','fable','nova','onyx','sage','shimmer']
export function speechCapability(provider, id, capabilities = []) {
  if (capabilities.includes('No inference access')) return
  if (provider === 'groq' && /^whisper-large-v3(-turbo)?$/.test(id)) return 'transcribe'
  if (provider !== 'openai') return
  if (/^(whisper-1|gpt-4o(-mini)?-transcribe(-\d{4}-\d\d-\d\d)?)$/.test(id)) return 'transcribe'
  if (/^(tts-1(-hd)?|gpt-4o-mini-tts(-\d{4}-\d\d-\d\d)?)$/.test(id)) return 'speak'
}
