import { describe, expect, it } from 'vitest'
import { describeModel, chooseDefault, focusFromMetadata } from './chat-models.mjs'

describe('universal model catalog', () => {
  it('classifies completely unfamiliar catalog models from advertised modalities and use cases', () => {
    const profile = describeModel({id:'new-private-model',capabilities:['Input: text','Input: image','Output: text','reasoning_effort'],focus:['Coding','Writing']},'custom')
    expect(profile).toMatchObject({available:true,vision:'yes',imageGeneration:'no',focus:expect.arrayContaining(['Coding','Writing','Reasoning','Image analysis'])})
  })
  it('does not equate image generation with image input', () => {
    const generator = describeModel({id:'new-private-creator',capabilities:['Input: text','Output: image']},'custom')
    expect(generator).toMatchObject({available:false,vision:'no',imageGeneration:'yes',focus:['Image creation']})
    expect(describeModel({id:'newer',capabilities:['Image generation']},'custom')).toMatchObject({available:false,imageGeneration:'yes'})
    const analysis = describeModel({id:'new-private-reader',capabilities:['Input: text','Input: image','Output: text']},'custom')
    expect(analysis).toMatchObject({available:true,vision:'yes',imageGeneration:'no'})
  })
  it('interprets catalog aliases and never routes image generators to text chat', () => {
    expect(describeModel({id:'gemini-3.1-flash-image',capabilities:[]},'evomap_gateway')).toMatchObject({available:false,vision:'yes',imageGeneration:'yes'})
    expect(describeModel({id:'evomap-glm-5.1',capabilities:[]},'evomap_gateway')).toMatchObject({available:true,vision:'no',imageGeneration:'no',focus:['Coding','Reasoning','Planning','Writing']})
    expect(describeModel({id:'google/gemini-3.1-flash-lite',capabilities:[]},'openrouter')).toMatchObject({available:true,vision:'yes',imageGeneration:'no'})
    expect(describeModel({id:'evomap-deepseek-flash',capabilities:[]},'evomap_gateway')).toMatchObject({available:true,vision:'unknown',imageGeneration:'no',focus:['Coding','Reasoning']})
  })
  it('keeps Venice models with unavailable inference disabled until refreshed', () => {
    expect(describeModel({id:'demo-text',capabilities:['Output: text','Vision','Tool use','No inference access']},'venice')).toMatchObject({available:false,vision:'yes',imageGeneration:'no'})
  })
  it('labels unknown capabilities honestly and avoids raw provider data in focus tags', () => {
    expect(describeModel({id:'mystery-9000',capabilities:[]},'custom')).toMatchObject({vision:'unknown',imageGeneration:'unknown',specialtiesReported:false})
    expect(focusFromMetadata('Well suited to coding, low latency, step-by-step reasoning. Secret abcdef.')).toEqual(['Coding','Reasoning','Fast responses'])
    expect(chooseDefault([{id:'image',available:false,capabilities:[]},{id:'chat',available:true,capabilities:[]}],'image',['image'])).toBe('chat')
  })
})
