// Match the server's text-routing rules when selecting a default.
export function canChat(model, provider) {
  const caps = model.capabilities || []
  const id = model.category || model.id
  const missing = (prefix, required) => caps.some(c => c.startsWith(prefix)) && !caps.includes(prefix + required)
  return !(provider === 'gemini' && (!/^[\w.-]+$/.test(id) || !caps.includes('generateContent'))) &&
    !missing('Input: ', 'text') && !missing('Output: ', 'text') &&
    !/(?:^|[/_-])(embedding[s]?|whisper|tts|moderation|rerank|imagen|veo|dall-e)(?:$|[-_])/i.test(id)
}
export function visionSupport(model, provider) {
  const caps = model.capabilities || []
  if (caps.includes('Input: image') || caps.some(c => /^(vision|image input|multimodal)$/i.test(c))) return 'yes'
  if (caps.some(c => c.startsWith('Input: '))) return 'no'
  // Gemini's text-generating models ordinarily accept inline images; unknown
  // OpenAI-compatible catalogs may omit modalities. Let the provider decide.
  if (provider === 'gemini' && caps.includes('generateContent')) return 'yes'
  return 'unknown'
}
export function chooseDefault(models, preferred, favorites = []) {
  return models.find(m => m.id === preferred)?.id ||
    favorites.map(ref => models.find(m => m.id === ref)).find(Boolean)?.id ||
    models[0]?.id || ''
}
