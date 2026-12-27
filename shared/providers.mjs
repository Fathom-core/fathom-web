export const providers = {
  gemini: 'Google Gemini',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  evomap: 'EvoMap (TokenHub)',
  evomap_gateway: 'EvoMap (API Management)',
  agentrouter: 'AgentRouter',
  freeai: 'FreeAI (www.freeai.com)',
  openai: 'OpenAI',
  venice: 'Venice AI',
  malibu: 'Malibu',
  kitani: 'Kitani',
  clod: 'CLōD',
  custom: 'Custom · OpenAI-compatible',
}

// Generic sk- tokens and Google Cloud AIza keys can belong to many services.
export function identify(key) {
  if (/^clod_[A-Za-z0-9_-]+$/.test(key)) return 'clod'
  if (/^sk-evomap-/.test(key)) return 'evomap'
  if (/^sk-or-v1-/.test(key)) return 'openrouter'
  if (/^gsk_[a-zA-Z0-9]{48,}$/.test(key)) return 'groq'
  if (/^sk-(proj|svcacct)-/.test(key)) return 'openai'
  return ''
}
