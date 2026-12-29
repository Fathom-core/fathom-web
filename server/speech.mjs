import express from 'express'
import { z } from 'zod'
import { ChatError, postBytes } from './completion.mjs'
import { unseal } from './providers.mjs'
import { recordProviderUsage, reportedTokens } from './provider-usage.mjs'
import { baseFor } from './discovery.mjs'
import { athenaConfig, athenaRef, synthesizeAthena } from './athena-pilot.mjs'
import { speechCapability, voices } from '../shared/speech.mjs'

const formats = [
  ['webm','audio/webm', b => b.readUInt32BE() === 0x1a45dfa3],
  ['mp4','audio/mp4', b => b.toString('ascii',4,8) === 'ftyp'],
  ['wav','audio/wav', b => b.toString('ascii',0,4) === 'RIFF' && b.toString('ascii',8,12) === 'WAVE'],
]

async function audioRequest(model, bytes) {
  const format = Buffer.isBuffer(bytes) && bytes.length > 32 && formats.find(([, , matches]) => matches(bytes))
  if (!format) throw new ChatError('Recording is empty or unsupported. Use WebM, MP4 or WAV.')
  const form = new FormData()
  form.set('model',model)
  form.set('file',new Blob([bytes],{type:format[1]}),'recording.'+format[0])
  const encoded = new Response(form)
  return [encoded.headers.get('content-type'),Buffer.from(await encoded.arrayBuffer())]
}

export function speechRouter(sql, send = postBytes) {
  const router = express.Router()
  const active = new Set()
  router.use((req,res,next) => req.accountId ? next() : res.sendStatus(401))
  router.get('/athena', async (req,res)=>{
    const [row]=await sql`SELECT registry FROM fathom_app.provider_accounts WHERE user_id=${req.accountId}`
    res.set('Cache-Control','no-store').json({available:!!athenaConfig(req.accountId,row?.registry)})
  })
  router.post('/:operation/:ref', express.raw({type:'application/octet-stream',limit:'4mb',inflate:false}),
    express.json({limit:'16kb'}), async (req,res) => {
      const user = req.accountId
      const { operation, ref } = req.params
      if (!['transcribe','speak'].includes(operation) || !/^[\w-]{43}$/.test(ref)) throw new ChatError('Invalid speech request.',400)
      const lock = user + ':' + operation
      if (active.has(lock)) throw new ChatError('A speech request is already running.',429)
      active.add(lock)
      const controller = new AbortController()
      res.once('close',()=>controller.abort())
      const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(45000)])
      try {
        const [row] = await sql`SELECT registry FROM fathom_app.provider_accounts WHERE user_id=${user}`
        if(ref===athenaRef){
          if(operation!=='speak')throw new ChatError('Athena is a spoken-response voice, not transcription.',400)
          const bytes=await synthesizeAthena(sql,athenaConfig(user,row?.registry),req.body,signal,send)
          if(!res.destroyed)res.set('Cache-Control','no-store').type('audio/mpeg').send(bytes)
          return
        }
        const connection = row?.registry.connections.find(c=>c.models.some(m=>m.ref===ref))
        const model = connection?.models.find(m=>m.ref===ref)
        if (!model || speechCapability(connection.provider,model.id,model.capabilities)!==operation)
          throw new ChatError('Speech model unavailable. Refresh your provider and check Voice settings.')
        const input = operation==='transcribe'
        let type, body
        if (input) [type,body] = await audioRequest(model.id,req.body)
        else {
          const parsed = z.strictObject({text:z.string().trim().min(1).max(1500),voice:z.enum(voices)}).safeParse(req.body)
          if (!parsed.success) throw new ChatError('Check the selected voice and text length.',400)
          type = 'application/json'
          body = JSON.stringify({model:model.id,voice:parsed.data.voice,input:parsed.data.text,response_format:'mp3'})
        }
        if (res.destroyed) return
        signal.throwIfAborted()
        const url = new URL(baseFor(connection.provider,connection.endpoint) + (input ? '/audio/transcriptions' : '/audio/speech'))
        const response = await send(url,{'Content-Type':type,Authorization:'Bearer '+unseal(user,connection)},body,signal)
        const status = response.statusCode
        if (status !== 200) {
          response.destroy()
          throw new ChatError([402,429].includes(status) ? 'Speech quota or rate limit reached.'
            : [401,403].includes(status) ? 'Speech provider denied access. Check your key and model permissions.'
            : 'Speech provider rejected the request (HTTP '+status+'). Check model availability and format.')
        }
        let tokens
        try {
          const chunks = []
          let size = 0
          for await (const chunk of response) {
            signal.throwIfAborted()
            if ((size+=chunk.length) > (input ? 65536 : 8000000)) throw new ChatError('Speech response too large.')
            chunks.push(chunk)
          }
          const bytes = Buffer.concat(chunks)
          if (input) {
            let text
            try { const parsed = JSON.parse(bytes.toString()); text = parsed.text; tokens = reportedTokens(parsed) } catch { /* invalid upstream response */ }
            if (typeof text!=='string' || !text.trim() || text.length>32000) throw new ChatError('No usable transcript. Try a shorter recording.')
            res.json({text:text.trim()})
          } else {
            if (bytes.length<32 || !(bytes.toString('ascii',0,3)==='ID3' || (bytes[0]===255 && (bytes[1]&224)===224)))
              throw new ChatError('The speech provider did not return MP3 audio.')
            res.type('audio/mpeg').send(bytes)
          }
        } finally { await recordProviderUsage(sql,user,connection.usageId??connection.id,'speech',tokens) }
      } catch (err) {
        if (signal.aborted) throw new ChatError('Speech request interrupted or timed out.')
        throw err
      } finally { active.delete(lock) }
    })
  router.use((err,_req,res,_next)=>{
    if (err instanceof ChatError) return res.status(err.status).json({error:err.message})
    if (err.status===413) return res.status(413).json({error:'Recording too large. Try a shorter clip.'})
    res.status(503).json({error:'Speech service unavailable. Check your connection.'})
  })
  return router
}
