import {describe,it,expect} from 'vitest'
import {athenaRef,effectiveVoice} from './athena'
import {defaults} from './domain'
describe('Athena voice preference',()=>{
  it('defaults to Athena only if the account is eligible and has no explicit choice',()=>{
    expect(effectiveVoice(defaults,true)).toMatchObject({synthesis:athenaRef,voice:'athena'})
    expect(effectiveVoice(defaults,false)).toEqual(defaults)
    expect(effectiveVoice({...defaults,synthesis:''},true).synthesis).toBe('')
    expect(effectiveVoice({...defaults,synthesis:'personal-voice',voice:'alloy'},true).synthesis).toBe('personal-voice')
  })
  it('keeps selected disconnected voice visible without silently changing provider',()=>{
    expect(effectiveVoice({...defaults,synthesis:athenaRef},false)).toMatchObject({synthesis:athenaRef,voice:'athena'})
  })
})
