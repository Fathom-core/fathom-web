// Account-scoped, quota-capped candidate voice. Deliberately not a public route.
import { z } from 'zod'
import { ChatError } from './completion.mjs'
export const ariesRef = 'zu_HKKTP4vEkPE7XeZcJUJcl_sGaY3duI29fPqd-uFU'
const userId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const model = '@cf/deepgram/aura-2-en'
export function ariesConfig(user,registry,env=process.env) {
  if (env.FATHOM_ARIES_PILOT_ENABLED!=='true'||registry?.sharedKeysEnabled===false) return null
  const account=env.CF_VOICE_ACCOUNT_ID||'', token=env.CF_VOICE_TOKEN||'', allowed=env.FATHOM_ARIES_USER_ID||''
  // At 2727.27 neurons/1000 characters, 3666 conservative UTF-8 bytes
  // fit inside a 10,000-neuron free account allocation.
  const limit=env.FATHOM_ARIES_DAILY_BYTES||'500'
  if (!userId.test(allowed)||allowed!==user||!/^[0-9a-f]{32}$/i.test(account)||account.toLowerCase()===(env.CF_WORKERS_AI_ACCOUNT_ID||'').toLowerCase()||!/^[!-~]{20,200}$/.test(token)||!/^\d{1,4}$/.test(limit)||+limit<1||+limit>3666) return null
  return { account,token,limit:+limit }
}
export async function reserveAries(sql,limit,size) {
  if (!Number.isSafeInteger(size)||size<1||size>limit) return false
  const rows=await sql`INSERT INTO fathom_app.aries_pilot_daily(day,reserved_bytes)
    VALUES ((now() AT TIME ZONE 'UTC')::date,${size})
    ON CONFLICT(day) DO UPDATE SET reserved_bytes=fathom_app.aries_pilot_daily.reserved_bytes+${size}
    WHERE fathom_app.aries_pilot_daily.reserved_bytes+${size}<=${limit}
    RETURNING reserved_bytes`
  return rows.length===1
}
const speech=z.strictObject({text:z.string().trim().min(1).max(240),voice:z.literal('aries')})
export async function synthesizeAries(sql,config,body,signal,send) {
  if(!config)throw new ChatError('Aries private voice pilot is unavailable.',403)
  const parsed=speech.safeParse(body)
  if(!parsed.success)throw new ChatError('Aries requires a short text segment and the Aries voice.',400)
  const {text}=parsed.data
  signal.throwIfAborted()
  // Conservative UTF-8 byte reservation covers Unicode and failed attempts.
  if(!await reserveAries(sql,config.limit,Buffer.byteLength(text)))throw new ChatError('Aries daily voice allowance reached. Choose Browser voice or try tomorrow.',429)
  signal.throwIfAborted()
  const url=new URL(`https://api.cloudflare.com/client/v4/accounts/${config.account}/ai/run/${model}`)
  const response=await send(url,{'Content-Type':'application/json',Authorization:'Bearer '+config.token,Accept:'audio/mpeg'},JSON.stringify({text,speaker:'aries',encoding:'mp3'}),signal)
  if(response.statusCode!==200){response.destroy();throw new ChatError([402,429].includes(response.statusCode)?'Aries quota or rate limit reached.':'Aries voice service rejected the request.',[402,429].includes(response.statusCode)?429:502)}
  const chunks=[];let size=0
  try {
    for await(const chunk of response){signal.throwIfAborted();size+=chunk.length;if(size>2_000_000)throw new ChatError('Aries audio response too large.',502);chunks.push(chunk)}
    const bytes=Buffer.concat(chunks)
    if(bytes.length<32||!(bytes.toString('ascii',0,3)==='ID3'||(bytes[0]===255&&(bytes[1]&224)===224)))throw new ChatError('Aries did not return MP3 audio.',502)
    return bytes
  } finally { response.destroy() }
}
