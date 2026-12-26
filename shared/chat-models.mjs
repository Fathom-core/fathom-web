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
  const names = [model.category || model.id || '', model.name || ''].map(s => s.toLowerCase().replace(/_/g, '-'))
  // GLM-5.1 is text-in/text-out even when an aggregator omits modalities.
  // https://docs.z.ai/guides/llm/glm-5.1
  if (names.some(s => /(?:^|[\s/-])glm[\s-]*5[.-]1(?=$|[\s:/-])/.test(s))) return 'no'
  if (caps.includes('Input: image') || caps.some(c => /^(vision|image input|multimodal)$/i.test(c))) return 'yes'
  if (caps.some(c => c.startsWith('Input: '))) return 'no'
  // Documented vision variants can be advertised through aggregator aliases.
  // https://docs.z.ai/devpack/latest-model
  if (names.some(s => /(?:^|[\s/-])glm[\s-]*(?:5[.-]4|5[.-]3[\s-]+flash)(?=$|[\s:/-])/.test(s))) return 'yes'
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
