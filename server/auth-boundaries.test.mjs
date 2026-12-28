import { randomUUID } from 'node:crypto'
import { generateKeyPair, SignJWT } from 'jose'
import { expect, it } from 'vitest'
import { accountMiddleware } from './auth.mjs'

it('authenticates only fresh, signed tokens with the exact trust origin and UUID subject', async () => {
  const origin = new URL('https://auth.example.test')
  const {publicKey,privateKey}=await generateKeyPair('EdDSA')
  const other=await generateKeyPair('EdDSA')
  const subject=randomUUID()
  const now=Math.floor(Date.now()/1000)
  const make=({iss=origin.origin,aud=origin.origin,sub=subject,iat=now,exp=now+300,sign=privateKey}={})=>new SignJWT({})
    .setProtectedHeader({alg:'EdDSA'}).setIssuer(iss).setAudience(aud).setSubject(sub)
    .setIssuedAt(iat).setExpirationTime(exp).sign(sign)
  const check=async token=>{
    const req={headers:{authorization:token?'Bearer '+token:''}}
    let status=200,body,next=false
    const res={status(code){status=code;return this},json(result){body=result;return this}}
    await accountMiddleware(origin,publicKey)(req,res,()=>{next=true})
    return {status,body,next,account:req.accountId}
  }
  expect(await check(await make())).toMatchObject({status:200,next:true,account:subject})
  for(const token of [null,await make({iss:'https://auth.other.test'}),await make({aud:'https://auth.other.test'}),
    await make({sub:'not-an-account'}),await make({iat:now-1100,exp:now+100}),await make({exp:now-1}),
    await make({iat:now+100}),await make({sign:other.privateKey}), 'not-a-token']){
    const result=await check(token)
    expect(result).toMatchObject({status:401,next:false,account:undefined})
    expect(Object.keys(result.body)).toEqual(['error'])
  }
})
