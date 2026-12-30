import express from 'express'
import sharp from 'sharp'
import { z } from 'zod'
import { imageStore, objectKey } from './images.mjs'

// Don't process multiple untrusted images simultaneously on small instances.
let processing = false
let sweeping = false
const invalid = () => new Error('Choose a still PNG, JPEG or WebP image up to 4 MiB.')

export async function normalizedProfileImage(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 4 * 1024 * 1024) throw invalid()
  const raster = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a','hex')) ||
    (bytes[0]===255 && bytes[1]===216 && bytes[2]===255) ||
    (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP')
  if (!raster) throw invalid()
  try {
    const decoder = sharp(bytes,{limitInputPixels:16000000,failOn:'warning'})
    const {format,pages}=await decoder.metadata()
    if(!['png','jpeg','webp'].includes(format)||pages>1) throw invalid()
    const photo=await decoder.rotate().resize(256,256,{fit:'cover',position:'centre'}).webp({quality:78}).toBuffer()
    const data='data:image/webp;base64,'+photo.toString('base64')
    if(data.length>131072) throw invalid()
    return data
  } catch { throw invalid() }
}

export function profileRouter(sql) {
  const router=express.Router()
  router.use((req,res,next)=>req.accountId?next():res.sendStatus(401))
  router.patch('/appearance', express.json({ limit:'1kb' }), async (req, res) => {
    const validation = z.strictObject({ appearance:z.enum(['dark', 'light', 'system']) }).safeParse(req.body)
    if (!validation.success) return res.status(400).json({ error:'Invalid theme.' })
    const [row] = await sql`INSERT INTO fathom_app.user_preferences AS prefs(user_id, preferences)
      VALUES (${req.accountId}, ${JSON.stringify(validation.data)}::jsonb)
      ON CONFLICT (user_id) DO UPDATE SET preferences = prefs.preferences || excluded.preferences, updated_at = now()
      RETURNING preferences->>'appearance' AS appearance`
    res.json(row)
  })
  router.put('/image',express.raw({type:'application/octet-stream',limit:'4mb',inflate:false}),async(req,res)=>{
    if(processing)return res.status(429).json({error:'Image processing busy. Try again shortly.'})
    processing=true
    try{
      let image
      try{image=await normalizedProfileImage(req.body)}catch(err){return res.status(400).json({error:err.message})}
      await sql`INSERT INTO fathom_app.account_profiles(user_id,image) VALUES(${req.accountId},${image})
        ON CONFLICT(user_id) DO UPDATE SET image=excluded.image,updated_at=now()`
      res.json({image})
    }finally{processing=false}
  })
  router.delete('/image',async(req,res)=>{
    await sql`DELETE FROM fathom_app.account_profiles WHERE user_id=${req.accountId}`
    res.json({image:null})
  })
  return router
}

export async function sweepImages(sql,storage=imageStore) {
  if(sweeping)return
  sweeping=true
  try{
    const rows=await sql`SELECT user_id,chat_id,id FROM fathom_app.image_deletions LIMIT 30`
    if(!rows.length)return
    const store=storage()
    let failed=false
    for(const row of rows){
      try{
        await store('DELETE',objectKey(row.user_id,row.chat_id,row.id),AbortSignal.timeout(10000))
        await sql`DELETE FROM fathom_app.image_deletions WHERE user_id=${row.user_id} AND chat_id=${row.chat_id} AND id=${row.id}`
      }catch{failed=true}
    }
    if(failed)throw Error('Image cleanup pending.')
  }finally{sweeping=false}
}
