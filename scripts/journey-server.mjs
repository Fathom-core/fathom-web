// Disposable loopback fixture for journey.py. No hosted identity, database,
// bucket, discovery, web retrieval or inference is used by this process.
import express from 'express'
import { once } from 'node:events'
import { Readable } from 'node:stream'
import { randomBytes, randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { generateKeyPair, SignJWT } from 'jose'
import { PGlite } from '@electric-sql/pglite'
import sharp from 'sharp'
import { accountMiddleware } from '../server/auth.mjs'
import { chatRouter } from '../server/chats.mjs'
import { complete } from '../server/completion.mjs'
import { providerRouter } from '../server/providers.mjs'
import { documentRouter } from '../server/documents.mjs'
import { artifactRouter } from '../server/artifacts.mjs'
import { projectRouter } from '../server/projects.mjs'
import { memoryRouter } from '../server/memory.mjs'
import { skillsRouter } from '../server/skills.mjs'

process.env.PROVIDER_ENCRYPTION_KEY = randomBytes(32).toString('base64')
const db = new PGlite()
const sql = async (strings,...args) =>
  (await db.query(strings.reduce((s,v,i)=>s+'$'+i+v),args)).rows
await db.exec('CREATE SCHEMA neon_auth; CREATE TABLE neon_auth."user"(id uuid PRIMARY KEY)')
for (const name of (await readdir('migrations')).filter(n=>n.endsWith('.sql')).sort())
  await db.exec(await readFile('migrations/'+name,'utf8'))
const auth = new URL('https://test.invalid')
const {publicKey, privateKey} = await generateKeyPair('EdDSA')
async function session(id=randomUUID()) {
  await sql`INSERT INTO neon_auth."user" VALUES(${id}) ON CONFLICT DO NOTHING`
  const token = await new SignJWT({}).setProtectedHeader({alg:'EdDSA'}).setSubject(id)
    .setJti(randomUUID()).setIssuer(auth.origin).setAudience(auth.origin)
    .setIssuedAt().setExpirationTime('5m').sign(privateKey)
  return {id,token}
}
const owner = await session()
const objects = new Map()
async function store(method,key,signal,bytes) {
  signal.throwIfAborted()
  if(method==='PUT') objects.set(key,bytes)
  else if(method==='GET' && objects.has(key)) return objects.get(key)
  else if(method==='DELETE') objects.delete(key)
  else if(method!=='HEAD') throw Error('Unexpected storage operation')
}
async function render(route,text,source) {
  const background=source?'#eb9032':'#23509b'
  const bytes=await sharp({create:{width:80,height:64,channels:3,background}}).png().toBuffer()
  return {mime:'image/png',bytes}
}
let calls=0
async function upstream(url,headers,body) {
  const prompt=body.messages.at(-1).content
  calls++
  let reply='Fixture response '+calls
  if(prompt.includes('Artifact output contract:'))
    reply=JSON.stringify({title:'Trip notes',format:'md',content:'# Itinerary\nStart at dawn.'})
  else if(prompt.includes('Cedar 426'))reply='Cedar 426 [D1]'
  else if(JSON.stringify(body.messages).includes('Cedar 426')) reply='Unexpected replay'
  const data=text=>'data: '+JSON.stringify({choices:[{delta:{content:text}}]})+'\n\n'
  return Object.assign(Readable.from([data(reply.slice(0,4)),data(reply.slice(4)),'data: [DONE]\n\n'].map(s=>Buffer.from(s))),{statusCode:200})
}
const app=express()
app.get('/api/config',(_,res)=>res.json({authEnabled:true,authUrl:auth.href}))
app.use('/api',accountMiddleware(auth,publicKey))
app.get('/api/account',(req,res)=>res.json({userId:req.accountId,preferences:null}))
app.use('/api/documents',documentRouter(sql,()=>store))
app.use('/api',express.json({limit:'512kb'}))
app.use('/api/providers',providerRouter(sql,async()=>[
  {id:'chat',name:'Local QA',context:'',capabilities:['Input: text','Output: text','No tools']},
  {id:'creator',name:'Fixture image',context:'',capabilities:['Endpoint: /images/generations','Endpoint: /images/edits']}
]))
app.use('/api/artifacts',artifactRouter(sql,()=>store))
app.use('/api/projects',projectRouter(sql))
app.use('/api/memory',memoryRouter(sql))
app.use('/api/skills',skillsRouter(sql))
app.use('/api/chats',chatRouter(sql,(route,context,signal)=>complete(route,context,signal,upstream),
  ()=>{throw Error('Unexpected retrieval')},async()=>({}),()=>store,render))
app.use(express.static('dist'))
app.get(/^\/app(\/.*)?$/,(_,res)=>res.sendFile('index.html',{root:'dist'}))
const server=app.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
async function provider(body) {
  const res=await fetch(origin+'/api/providers',{method:'POST',body:JSON.stringify(body),
    headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'}})
  if(!res.ok)throw Error('Fixture catalog unavailable')
  return res.json()
}
const catalog=await provider({action:'connect',provider:'evomap_gateway',key:randomUUID()})
await provider({action:'default',model:catalog.connections[0].models[0].ref})
// Credentials are short-lived and returned only over the parent process pipe.
process.stdout.write(JSON.stringify({origin,owner,second:await session(owner.id),other:await session()})+'\n')
