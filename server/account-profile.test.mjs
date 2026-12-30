import { afterAll,beforeAll,expect,it,vi } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import express from 'express'
import sharp from 'sharp'
import { accountMiddleware } from './auth.mjs'
import { generateKeyPair,SignJWT } from 'jose'
import { profileRouter,normalizedProfileImage,sweepImages } from './account-profile.mjs'
import { sweepDocuments } from './documents.mjs'
import { sweepArtifacts } from './artifacts.mjs'

const db=new PGlite()
const alice=randomUUID(),bob=randomUUID()
const chat=randomUUID(),image=randomUUID(),doc=randomUUID(),project=randomUUID()
const origin=new URL('https://auth.example.test')
let server,authA,authB
const sql=async(strings,...args)=>(await db.query(strings.reduce((s,v,i)=>s+'$'+i+v),args)).rows
const png=await sharp({create:{width:512,height:350,channels:3,background:'#4b82d0'}}).png().toBuffer()
beforeAll(async()=>{
  await db.exec('CREATE SCHEMA neon_auth; CREATE TABLE neon_auth."user"(id uuid PRIMARY KEY)')
  await db.query('INSERT INTO neon_auth."user" VALUES($1),($2)',[alice,bob])
  for(const migration of ['001-account-preferences','002-provider-engine','003-text-chat','004-web-tools','005-images','006-documents','007-memory','008-projects','009-account-skills','010-account-profile','013-artifacts'])
    await db.exec(await readFile('migrations/'+migration+'.sql','utf8'))
  const {publicKey,privateKey}=await generateKeyPair('EdDSA')
  const token=id=>new SignJWT({}).setProtectedHeader({alg:'EdDSA'}).setSubject(id).setIssuedAt().setExpirationTime('5m').setIssuer(origin.origin).setAudience(origin.origin).sign(privateKey)
  authA=await token(alice);authB=await token(bob)
  const app=express()
  app.use('/profile',accountMiddleware(origin,publicKey,async id=>(await sql`SELECT fathom_app.account_exists(${id}::uuid) AS present`)[0].present),profileRouter(sql))
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))})
})
afterAll(async()=>{await new Promise(resolve=>server?.close(resolve));await db.close()})
const request=(token,method,body)=>fetch('http://127.0.0.1:'+server.address().port+'/profile/image',{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},body})
it('normalizes accepted raster data, rejects active content and oversized input',async()=>{
  const uri=await normalizedProfileImage(png)
  expect(uri).toMatch(/^data:image\/webp;base64,/)
  const meta=await sharp(Buffer.from(uri.split(',')[1],'base64')).metadata()
  expect(meta).toMatchObject({width:256,height:256,format:'webp'})
  await expect(normalizedProfileImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).rejects.toThrow('still PNG')
  await expect(normalizedProfileImage(Buffer.alloc(4*1024*1024+1))).rejects.toThrow('still PNG')
})
it('persists avatars only for the verified account and allows removal',async()=>{
  expect((await request('invalid','PUT',png)).status).toBe(401)
  const response=await request(authA,'PUT',png)
  expect(response.status).toBe(200)
  const data=await response.json()
  expect((await sql`SELECT image FROM fathom_app.account_profiles WHERE user_id=${alice}`)[0].image).toBe(data.image)
  expect(await sql`SELECT image FROM fathom_app.account_profiles WHERE user_id=${bob}`).toEqual([])
  expect((await request(authB,'DELETE')).status).toBe(200)
  expect(await sql`SELECT image FROM fathom_app.account_profiles WHERE user_id=${alice}`).toHaveLength(1)
  expect((await request(authA,'PUT',Buffer.from('fake image'))).status).toBe(400)
  expect((await request(authA,'DELETE')).status).toBe(200)
  expect(await sql`SELECT image FROM fathom_app.account_profiles WHERE user_id=${alice}`).toEqual([])
})
it('patches only the verified account theme and preserves other preferences', async () => {
  const change = (token, body) => fetch('http://127.0.0.1:'+server.address().port+'/profile/appearance', {
    method:'PATCH', headers:{ Authorization:'Bearer '+token, 'Content-Type':'application/json' }, body:JSON.stringify(body),
  })
  await sql`INSERT INTO fathom_app.user_preferences(user_id, preferences)
    VALUES (${alice}, '{"instructions":"Keep this"}'::jsonb)`
  try {
    expect((await change('invalid', { appearance:'light' })).status).toBe(401)
    expect((await change(authA, { appearance:'light', name:'Invalid extra field' })).status).toBe(400)
    const changed = await change(authA, { appearance:'light' })
    expect(changed.status).toBe(200)
    expect(await changed.json()).toEqual({ appearance:'light' })
    expect(await sql`SELECT preferences FROM fathom_app.user_preferences WHERE user_id=${alice}`)
      .toEqual([{ preferences:{ instructions:'Keep this', appearance:'light' } }])
    expect(await sql`SELECT preferences FROM fathom_app.user_preferences WHERE user_id=${bob}`).toEqual([])
  } finally {
    await sql`DELETE FROM fathom_app.user_preferences WHERE user_id=${alice}`
  }
})
it('identity deletion cascades app rows, queues private objects, rejects stale JWT and leaves other users untouched',async()=>{
  await request(authA,'PUT',png);await request(authB,'PUT',png)
  await sql`INSERT INTO fathom_app.user_preferences(user_id) VALUES(${alice}),(${bob})`
  await sql`INSERT INTO fathom_app.projects(user_id,id,name) VALUES(${alice},${project},'fixture')`
  const rev=randomUUID(), artifact=randomUUID(), object='artifacts/'+alice+'/'+artifact+'/'+randomUUID()
  await sql`INSERT INTO fathom_app.conversations(user_id,id,revision,document,project_id) VALUES(${alice},${chat},${rev},${JSON.stringify({id:chat,revision:rev,messages:[]})}::jsonb,${project})`
  await sql`INSERT INTO fathom_app.images(user_id,chat_id,id,model_ref,mime,bytes) VALUES(${alice},${chat},${image},'fixture','image/webp',20)`
  await sql`INSERT INTO fathom_app.documents(user_id,id,project_id,name,bytes,chunks) VALUES(${alice},${doc},${project},'file.txt',10,'[]'::jsonb)`
  await sql`INSERT INTO fathom_app.artifacts(user_id,id,chat_id,project_id,title,snippet,format,version) VALUES(${alice},${artifact},${chat},${project},'fixture','artifact','txt',1)`
  await sql`INSERT INTO fathom_app.artifact_versions(user_id,artifact_id,version,object_key) VALUES(${alice},${artifact},1,${object})`
  // Auth service has rights on identity only, not on Fathom app tables.
  await db.exec('CREATE ROLE fixture_auth; GRANT USAGE ON SCHEMA neon_auth TO fixture_auth; GRANT SELECT, DELETE ON neon_auth."user" TO fixture_auth; SET ROLE fixture_auth')
  await db.query('DELETE FROM neon_auth."user" WHERE id=$1',[alice])
  await db.exec('RESET ROLE; CREATE ROLE fixture_runtime; GRANT USAGE ON SCHEMA fathom_app TO fixture_runtime; GRANT EXECUTE ON FUNCTION fathom_app.account_exists(uuid) TO fixture_runtime; SET ROLE fixture_runtime')
  expect((await sql`SELECT fathom_app.account_exists(${alice}::uuid) AS present`)[0].present).toBe(false)
  expect((await sql`SELECT fathom_app.account_exists(${bob}::uuid) AS present`)[0].present).toBe(true)
  await db.exec('RESET ROLE')
  for(const table of ['account_profiles','user_preferences','conversations','images','documents','projects','artifacts','artifact_versions']){
    expect((await db.query('SELECT count(*)::int AS count FROM fathom_app.'+table+' WHERE user_id=$1',[alice])).rows[0].count).toBe(0)
  }
  expect((await request(authA,'PUT',png)).status).toBe(401)
  expect(await sql`SELECT user_id FROM fathom_app.account_profiles`).toEqual([{user_id:bob}])
  expect(await sql`SELECT user_id,chat_id,id FROM fathom_app.image_deletions`).toEqual([{user_id:alice,chat_id:chat,id:image}])
  expect(await sql`SELECT user_id,id FROM fathom_app.document_deletions`).toEqual([{user_id:alice,id:doc}])
  expect(await sql`SELECT object_key FROM fathom_app.artifact_cleanup`).toEqual([{object_key:object}])
  const failing=vi.fn(async()=>{throw Error('temporary storage outage')})
  await expect(sweepImages(sql,()=>failing)).rejects.toThrow('pending')
  expect(await sql`SELECT id FROM fathom_app.image_deletions`).toHaveLength(1)
  const storage=vi.fn(async()=>{})
  await sweepImages(sql,()=>storage);await sweepDocuments(sql,()=>storage);await sweepArtifacts(sql,()=>storage)
  expect(storage.mock.calls.map(x=>x[1])).toEqual(['images/'+alice+'/'+chat+'/'+image,'documents/'+alice+'/'+doc,object])
  expect(await sql`SELECT id FROM fathom_app.image_deletions`).toEqual([])
  expect(await sql`SELECT id FROM fathom_app.document_deletions`).toEqual([])
  expect(await sql`SELECT object_key FROM fathom_app.artifact_cleanup`).toEqual([])
})
