import {it,expect} from 'vitest'
import {randomUUID} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import {readFile} from 'node:fs/promises'
import {fluxConfig,claimFlux} from './flux-pilot.mjs'
import {ariesConfig,reserveAries} from './aries-pilot.mjs'
const user=randomUUID(),account='a'.repeat(32),token='x'.repeat(40)
const imageEnv={CF_WORKERS_AI_ACCOUNT_ID:account,CF_WORKERS_AI_TOKEN:token,FATHOM_IMAGE_PILOT_ENABLED:'true',FATHOM_IMAGE_PILOT_USER_IDS:user,FATHOM_IMAGE_PILOT_DAILY_LIMIT:'173'}
const voiceEnv={CF_VOICE_ACCOUNT_ID:'b'.repeat(32),CF_VOICE_TOKEN:token,FATHOM_ARIES_PILOT_ENABLED:'true',FATHOM_ARIES_USER_ID:user,FATHOM_ARIES_DAILY_BYTES:'3666',CF_WORKERS_AI_ACCOUNT_ID:account}
it('accepts maximum private free ceilings, rejects over-limit and unauthorized routes and preserves public image cap',()=>{
  expect(fluxConfig(user,imageEnv)?.dailyLimit).toBe(173)
  expect(fluxConfig(randomUUID(),imageEnv)).toBeNull()
  expect(fluxConfig(user,{...imageEnv,FATHOM_IMAGE_PILOT_DAILY_LIMIT:'174'})).toBeNull()
  const published={APOLLO_VISION_PUBLIC:'true',APOLLO_VISION_PUBLIC_VERIFIED:'true',APOLLO_MODERATION_KEY:'sk-example-moderation-key'}
  expect(fluxConfig(user,{...imageEnv,...published})).toBeNull()
  expect(fluxConfig(user,{...imageEnv,...published,FATHOM_IMAGE_PILOT_DAILY_LIMIT:'10'})?.dailyLimit).toBe(10)
  expect(ariesConfig(user,undefined,voiceEnv)?.limit).toBe(3666)
  expect(ariesConfig(user,undefined,{...voiceEnv,FATHOM_ARIES_DAILY_BYTES:'3667'})).toBeNull()
  expect(ariesConfig(randomUUID(),undefined,voiceEnv)).toBeNull()
})
it('widens database constraints without resetting today’s reservations and enforces the new ceilings',async()=>{
  const db=new PGlite()
  try{
    await db.exec('CREATE SCHEMA fathom_app')
    for(const f of ['016-flux-pilot','018-aries-voice-pilot'])await db.exec(await readFile('migrations/'+f+'.sql','utf8'))
    await db.exec("INSERT INTO fathom_app.flux_pilot_daily VALUES ((now() AT TIME ZONE 'UTC')::date,10); INSERT INTO fathom_app.aries_pilot_daily VALUES ((now() AT TIME ZONE 'UTC')::date,1000)")
    await db.exec(await readFile('migrations/019-private-provider-ceilings.sql','utf8'))
    expect((await db.query('SELECT reserved FROM fathom_app.flux_pilot_daily')).rows).toEqual([{reserved:10}])
    expect((await db.query('SELECT reserved_bytes FROM fathom_app.aries_pilot_daily')).rows).toEqual([{reserved_bytes:1000}])
    const sql=async(strings,...values)=>(await db.query(strings.reduce((s,v,i)=>s+'$'+i+v),values)).rows
    // Move to the last reservation using fixture-only SQL, then exercise real claims.
    await db.exec('UPDATE fathom_app.flux_pilot_daily SET reserved=172')
    expect(await claimFlux(sql,{dailyLimit:173})).toBe(true)
    expect(await claimFlux(sql,{dailyLimit:173})).toBe(false)
    expect(await reserveAries(sql,3666,2666)).toBe(true)
    expect(await reserveAries(sql,3666,1)).toBe(false)
  }finally{await db.close()}
},15000)
