// Capability metadata is preferred over model-family hints. Keep image input
// separate from native image output and never infer support from key prefixes.
const namesOf = model => [model.category || model.id || '', model.name || ''].map(s => s.toLowerCase().replace(/[\s_]+/g, '-'))
const matches = (model, pattern) => namesOf(model).some(name => pattern.test(name))
const capsOf = model => (model.capabilities || []).map(c => c.toLowerCase())
const imageFamily = model => matches(model, /(?:^|[/-])(?:gemini-[\w.-]+-image(?:-|$)|nano-banana(?:-|$)|imagen(?:-|$)|gpt-image(?:-|$)|chatgpt-image(?:-|$)|dall-e(?:-|$)|qwen-image(?:-|$)|flux(?:[.\d-]|$)|stable-diffusion(?:-|$)|seedream(?:-|$))/i)
const glm51 = model => matches(model, /(?:^|[/-])glm-?5[.-]1(?=$|[:/-])/)
const glmVision = model => matches(model, /(?:^|[/-])glm-?(?:5[.-]4|5[.-]3-flash|4[.-][56]v)(?=$|[:/-])/)
const geminiChat = model => !imageFamily(model) && matches(model, /(?:^|[/-])gemini-(?:1[.-]5|2[.-][05]|3(?:[.-][0-9]+)?)-(?:flash|pro)(?=$|[:/-])/)
const claude = model => matches(model, /(?:^|[/-])claude-(?:3[.-]|4[.-]|opus-|sonnet-|haiku-|fable-)/)
const gptChat = model => matches(model, /(?:^|[/-])gpt-(?:4o|4[.-]1|5(?:[.-][0-9]+)?|6(?:[.-][0-9]+)?)(?=$|[:/-])/) &&
  !matches(model, /(?:^|[/-])(?:audio|realtime|transcribe|tts)(?=$|[:/-])/)
// Groq's published model pages and Alibaba's model catalog document these
// particular multimodal/text-only families (not every model with the brand).
const qwenVision = model => matches(model, /(?:^|[/-])qwen(?:3[.-][5-8]|4)(?:-|$)|(?:^|[/-])qwen[\d.-]*-(?:vl|vision)(?:-|$)/) && !imageFamily(model) && !matches(model, /(?:^|[/-])(?:coder|embedding|rerank|tts|asr)(?:-|$)/)
const llamaVision = model => matches(model, /(?:^|[/-])llama-4-(?:scout|maverick)(?:-|$)|(?:^|[/-])llama-3[.-]2-(?:11b|90b)-vision(?:-|$)/)
const llamaText = model => matches(model, /(?:^|[/-])llama-3[.-][13](?:-|$)/)
const gptOss = model => matches(model, /(?:^|[/-])gpt-oss-(?:20b|120b)(?:-|$)/)
const grokVision = model => matches(model, /(?:^|[/-])grok-4[.-]20(?:-|$)/)
const pixtral = model => matches(model, /(?:^|[/-])pixtral(?:-|$)/)
const deepseek = model => matches(model, /(?:^|[/-])deepseek(?:-|$)/)

export function canChat(model, provider) {
  const caps = capsOf(model)
  const id = model.category || model.id || ''
  const missing = (prefix, required) => caps.some(c => c.startsWith(prefix)) && !caps.includes(prefix + required)
  return !caps.includes('no inference access') && !imageFamily(model) &&
    !(caps.includes('endpoint: /images/edits') && !caps.includes('output: text')) &&
    !(imageGenerationSupport(model) === 'yes' && !caps.includes('output: text')) &&
    !(provider === 'gemini' && (!/^[\w.-]+$/.test(id) || !caps.includes('generatecontent'))) &&
    !missing('input: ', 'text') && !missing('output: ', 'text') &&
    !/(?:^|[/_-])(embedding[s]?|whisper|tts|moderation|rerank|imagen|veo|dall-e|transcribe)(?:$|[-_])/i.test(id)
}

export function visionSupport(model, provider) {
  const caps = capsOf(model)
  // This exact text-only model has been verified against the manufacturer's
  // documentation and an aggregator that silently ignored image content.
  // https://docs.z.ai/guides/llm/glm-5.1
  if (glm51(model)) return 'no'
  if (caps.includes('input: image')) return 'yes'
  if (caps.some(c => c.startsWith('input: '))) return 'no'
  if (caps.some(c => /^(vision|image input|multimodal)$/.test(c))) return 'yes'
  if (caps.includes('no image input')) return 'no'
  if (glmVision(model) || geminiChat(model) || claude(model) || gptChat(model) || qwenVision(model) || llamaVision(model) || grokVision(model) || pixtral(model)) return 'yes'
  if (llamaText(model) || gptOss(model)) return 'no'
  if (matches(model, /(?:^|[/-])deepseek-v4[.-]1-flash(?:-|$)|(?:^|[/-])deepseek-v4-flash-vision-exp(?:-|$)/)) return 'yes'
  // Gemini's Nano Banana accepts image references. This is not a promise of
  // conversational analysis by a dedicated image generator.
  if (imageFamily(model) && matches(model, /gemini|nano-banana|gpt-image|chatgpt-image|qwen-image/)) return 'yes'
  if (provider === 'gemini' && caps.includes('generatecontent') && !imageFamily(model)) return 'yes'
  return 'unknown'
}

export function imageGenerationSupport(model) {
  const caps = capsOf(model)
  if (caps.includes('no image generation')) return 'no'
  if (caps.includes('output: image')) return 'yes'
  if (caps.some(c => c.startsWith('output: '))) return 'no'
  if (caps.some(c => /^(generateimages|image generation|image_generation|image-generation)$/.test(c))) return 'yes'
  if (caps.includes('endpoint: /images/generations')) return 'yes'
  if (imageFamily(model)) return 'yes'
  if (glm51(model) || glmVision(model) || geminiChat(model) || claude(model) || gptChat(model) || qwenVision(model) || llamaVision(model) || llamaText(model) || gptOss(model) || grokVision(model) || pixtral(model) || matches(model, /(?:^|[/-])deepseek-(?:flash|chat|reasoner|v[34](?:[.\d]+)?)(?=$|[:/-])/)) return 'no'
  return 'unknown'
}

// Only emit a small, fixed vocabulary from arbitrary provider descriptions.
// No raw descriptions, instructions, credentials or benchmark claims escape.
const focusRules = [
  ['Coding', /\b(?:cod(?:e|ing|er)|programming|software engineering|debugging|developer tools)\b/i],
  ['Reasoning', /\b(?:reasoning|thinking|reasoner|math(?:ematics)?)\b/i],
  ['Planning', /\b(?:planning|long[- ]horizon|multi[- ]step|agentic)\b/i],
  ['Writing', /\b(?:writing|creative text|copywriting|summari[sz](?:e|ation|ing)|storytelling)\b/i],
  ['Fast responses', /\b(?:low[- ]latency|high[- ]throughput|fast responses|high volume|high-volume)\b/i],
  ['Data analysis', /\b(?:data analysis|scientific analysis|analytics)\b/i],
  ['Image creation', /\b(?:image generation|text[- ]to[- ]image|generate images|image-generation)\b/i],
  ['Image editing', /\b(?:image editing|image[- ]to[- ]image)\b/i],
  ['Tool use', /\b(?:tools|tool[-_ ]calling|function[-_ ]calling|tool[-_ ]use)\b/i],
  ['Translation', /\b(?:translation|multilingual)\b/i],
  ['Transcription', /\b(?:transcription|speech[- ]to[- ]text)\b/i],
  ['Speech', /\b(?:text[- ]to[- ]speech|speech synthesis)\b/i],
  ['Embeddings', /\b(?:embedding|embeddings|vector representation)\b/i],
  ['Video creation', /\b(?:video generation|text[- ]to[- ]video)\b/i],
  ['Reranking', /\b(?:rerank|reranking)\b/i],
]
export function focusFromMetadata(...values) {
  const words = values.flat().filter(v => typeof v === 'string').map(v => v.slice(0, 3000)).join(' ').slice(0,12000).replace(/_/g, ' ')
  return focusRules.filter(([, pattern]) => pattern.test(words)).map(([label]) => label)
}

// The original EvoMap API Management playground documents a Chat Completions
// request for its Gemini image model catalog. Do not infer the same transport
// for TokenHub, other gateways, or arbitrary models.
export function evomapImageChat(model, provider) {
  return provider === 'evomap_gateway' &&
    /^gemini-(?:2\.5-flash-image|3-pro-image|3\.1-flash-image)(?:-preview)?$/.test(model.category || model.id || '')
}

// A model's modalities alone cannot establish a gateway's HTTP routes.
export function imageOperations(model, provider) {
  const caps = capsOf(model)
  const id = model.category || model.id
  const native = provider === 'fathom_image_pilot'
    ? id === '@cf/black-forest-labs/flux-1-schnell'
    : provider === 'gemini'
    ? caps.includes('generatecontent') && /^gemini-(?:[\w.-]+-image(?:-[\w.-]+)?|nano-banana-[\w.-]+)$/.test(id)
    : provider === 'openai' && /^gpt-image-\d[\w.-]*$/.test(id)
  const compatible = !['openai', 'gemini'].includes(provider)
  const endpoint = path => compatible && caps.includes('endpoint: /images/' + path)
  const output = !caps.includes('no image generation') && !caps.includes('no inference access') && imageGenerationSupport(model) !== 'no'
  const generate = output && (native || endpoint('generations') || evomapImageChat(model, provider)) &&
    (!caps.some(c => c.startsWith('input: ')) || caps.includes('input: text'))
  const edit = output && provider !== 'fathom_image_pilot' && (native || endpoint('edits')) && !caps.includes('no image editing') &&
    !caps.includes('no image input') && visionSupport(model, provider) !== 'no'
  return { generate, edit }
}

export function describeModel(model, provider) {
  const caps = capsOf(model)
  const vision = visionSupport(model, provider)
  const imageGeneration = imageGenerationSupport(model)
  const available = canChat(model, provider)
  const known = focusRules.map(([tag]) => tag)
  const focus = new Set([...(Array.isArray(model.focus) ? model.focus.filter(t => known.includes(t)) : []), ...focusFromMetadata(model.capabilities || [])])
  // First-party model families: use only broad, documented use cases, not
  // unverifiable scores or claims that a gateway offers a given feature.
  if (imageGeneration === 'yes') focus.add('Image creation')
  else if (imageGeneration === 'no') focus.delete('Image creation')
  const operations = imageOperations(model, provider)
  if (operations.edit) focus.add('Image editing')
  else focus.delete('Image editing')
  if (glm51(model) || glmVision(model)) ['Coding','Reasoning','Planning','Writing'].forEach(x => focus.add(x))
  if (geminiChat(model)) ['Reasoning','Coding','Data analysis','Writing'].forEach(x => focus.add(x))
  if (gptChat(model)) ['Coding','Reasoning','Planning','Writing'].forEach(x => focus.add(x))
  if (claude(model)) ['Writing','Coding','Reasoning','Planning'].forEach(x => focus.add(x))
  // DeepSeek's Flash alias changes between gateways, so retain unknown
  // modalities unless the actual provider states them.
  if (qwenVision(model) || grokVision(model)) ['Coding','Reasoning','Writing'].forEach(x => focus.add(x))
  if (gptOss(model)) ['Reasoning','Coding','Tool use'].forEach(x => focus.add(x))
  if (llamaText(model)) ['Writing','Data analysis'].forEach(x => focus.add(x))
  if (llamaVision(model) || pixtral(model)) ['Image analysis','Writing'].forEach(x => focus.add(x))
  if (deepseek(model)) ['Coding','Reasoning'].forEach(x => focus.add(x))
  if (matches(model, /(?:^|[/-])(?:coder|codex)(?:-|$)/)) focus.add('Coding')
  if (matches(model, /(?:^|[/-])(?:reasoner|thinking)(?:-|$)/)) focus.add('Reasoning')
  if (vision === 'yes' && available) focus.add('Image analysis')
  else focus.delete('Image analysis')
  if (caps.includes('output: embeddings') || matches(model, /(?:embedding|embed)(?:s|-|$)/)) focus.add('Embeddings')
  if (caps.includes('output: video') || matches(model, /(?:^|[/-])veo(?:-|$)/)) focus.add('Video creation')
  if (caps.includes('output: speech') || matches(model, /(?:^|[/-])tts(?:-|$)/)) focus.add('Speech')
  if (caps.includes('output: transcription') || matches(model, /whisper|transcribe/)) focus.add('Transcription')
  if (!focus.size && available) focus.add('General chat')
  return { available, vision, imageGeneration, operations, focus: [...focus].slice(0, 5), specialtiesReported: focus.size > 0 && !focus.has('General chat') }
}
export function chooseDefault(models, preferred, favorites = []) {
  const eligible = models.filter(m => m.available !== false)
  return eligible.find(m => m.id === preferred)?.id ||
    favorites.map(ref => eligible.find(m => m.id === ref)).find(Boolean)?.id ||
    eligible[0]?.id || ''
}

// Prefer explicit support metadata. A model's name alone cannot establish
// whether a third-party gateway implements the native tool-call protocol.
export function toolSupport(model, provider) {
  const caps = capsOf(model)
  if (!canChat(model, provider) || (caps.includes('no tools') || caps.includes('no native tools'))) return 'no'
  if (caps.some(c => /^(tools|tool use|tool[_ -]calling|function[_ -]calling|functioncalling)$/.test(c))) return 'yes'
  if ((provider === 'gemini' && geminiChat(model)) || (provider === 'openai' && gptChat(model)) ||
      (provider === 'groq' && (gptOss(model) || llamaText(model) || llamaVision(model)))) return 'yes'
  return 'unknown'
}
