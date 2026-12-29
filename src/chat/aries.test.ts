import {describe,it,expect} from 'vitest'
import {ariesRef,effectiveVoice} from './aries'
import {defaults} from './domain'
describe('Aries voice preference',()=>{
  it('defaults to Aries only if the account is eligible and has no explicit choice',()=>{
    expect(effectiveVoice(defaults,true)).toMatchObject({synthesis:ariesRef,voice:'aries'})
    expect(effectiveVoice(defaults,false)).toEqual(defaults)
    expect(effectiveVoice({...defaults,synthesis:''},true).synthesis).toBe('')
    expect(effectiveVoice({...defaults,synthesis:'personal-voice',voice:'alloy'},true).synthesis).toBe('personal-voice')
  })
  it('keeps selected disconnected voice visible without silently changing provider',()=>{
    expect(effectiveVoice({...defaults,synthesis:ariesRef},false)).toMatchObject({synthesis:ariesRef,voice:'aries'})
  })
})
