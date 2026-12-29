import {describe,it,expect,vi} from 'vitest'
import {randomUUID} from 'node:crypto'
import {Readable} from 'node:stream'
import {ariesConfig,reserveAries,synthesizeAries} from './aries-pilot.mjs'
const user=randomUUID(), account='a'.repeat(32), token='x'.repeat(40)
const env={FATHOM_ARIES_PILOT_ENABLED:'true',FATHOM_ARIES_USER_ID:user,CF_VOICE_ACCOUNT_ID:account,CF_VOICE_TOKEN:token,FATHOM_ARIES_DAILY_BYTES:'500',CF_WORKERS_AI_ACCOUNT_ID:'b'.repeat(32)}
const config=ariesConfig(user,undefined,env)
const audio=Buffer.concat([Buffer.from('ID3'),Buffer.alloc(80)])
function response(bytes,statusCode=200){return Object.assign(Readable.from([bytes]),{statusCode})}
const body={text:'Hello!',voice:'aries'}
describe('Aries private voice',()=>{
  it('fails closed for other accounts, disabled flags, shared key opt-out, identical image account and invalid limits',()=>{
    expect(config).toEqual({account,token,limit:500})
    expect(ariesConfig(randomUUID(),undefined,env)).toBeNull()
    expect(ariesConfig(user,{sharedKeysEnabled:false},env)).toBeNull()
    for(const extra of [{FATHOM_ARIES_PILOT_ENABLED:'false'},{CF_VOICE_ACCOUNT_ID:env.CF_WORKERS_AI_ACCOUNT_ID},{CF_VOICE_TOKEN:''},{FATHOM_ARIES_DAILY_BYTES:'3667'}])expect(ariesConfig(user,{}, {...env,...extra})).toBeNull()
  })
  it('reserves before sending, fixes provider and voice, returns real MP3 bytes',async()=>{
    const sql=vi.fn(async()=>[{reserved_bytes:6}]), send=vi.fn(async()=>response(audio))
    expect(await synthesizeAries(sql,config,body,new AbortController().signal,send)).toEqual(audio)
    expect(sql.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0])
    expect(send.mock.calls[0][0].href).toBe(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/deepgram/aura-2-en`)
    expect(send.mock.calls[0][1].Authorization).toBe('Bearer '+token)
    expect(JSON.parse(send.mock.calls[0][2])).toEqual({text:'Hello!',speaker:'aries',encoding:'mp3'})
    expect(sql.mock.calls[0][1]).toBe(6)
  })
  it('does not call provider if unauthorized, invalid data, exhausted, or cancelled',async()=>{
    const sql=vi.fn(async()=>[]),send=vi.fn()
    for(const [cfg,input] of [[null,body],[config,{...body,voice:'apollo'}],[config,{...body,endpoint:'https://example.com'}],[config,body]])await expect(synthesizeAries(sql,cfg,input,new AbortController().signal,send)).rejects.toThrow()
    const controller=new AbortController();controller.abort()
    await expect(synthesizeAries(sql,config,body,controller.signal,send)).rejects.toThrow()
    expect(send).not.toHaveBeenCalled()
    expect(await reserveAries(sql,500,501)).toBe(false)
  })
  it('never retries provider errors or non-audio responses; attempts remain reserved',async()=>{
    const sql=vi.fn(async()=>[{reserved_bytes:6}]),send=vi.fn(async()=>response(Buffer.from('bad'),429))
    await expect(synthesizeAries(sql,config,body,new AbortController().signal,send)).rejects.toThrow('quota')
    send.mockResolvedValueOnce(response(Buffer.alloc(64)))
    await expect(synthesizeAries(sql,config,body,new AbortController().signal,send)).rejects.toThrow('MP3')
    expect(sql).toHaveBeenCalledTimes(2);expect(send).toHaveBeenCalledTimes(2)
  })
})

it('enforces the cumulative database cap across overlapping requests',async()=>{
  const {PGlite}=await import('@electric-sql/pglite')
  const {readFile}=await import('node:fs/promises')
  const db=new PGlite()
  try{
    await db.exec('CREATE SCHEMA fathom_app')
    await db.exec(await readFile('migrations/018-aries-voice-pilot.sql','utf8'))
    const sql=async(strings,...values)=>(await db.query(strings.reduce((s,v,i)=>s+'$'+i+v),values)).rows
    expect(await Promise.all([reserveAries(sql,500,240),reserveAries(sql,500,240),reserveAries(sql,500,240)])).toEqual([true,true,false])
    expect(await reserveAries(sql,500,20)).toBe(true)
    expect(await reserveAries(sql,500,1)).toBe(false)
    expect((await db.query('SELECT reserved_bytes FROM fathom_app.aries_pilot_daily')).rows).toEqual([{reserved_bytes:500}])
  }finally{await db.close()}
},15000)
