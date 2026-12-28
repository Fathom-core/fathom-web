import { expect, it, vi } from 'vitest'
import express from 'express'
import { once } from 'node:events'

const database = vi.hoisted(() => vi.fn(() => { throw Error('Unexpected database call') }))
vi.mock('@neondatabase/serverless', () => ({ neon: () => database }))

it('authenticates every private API route before parsing a request or consulting data', async () => {
  vi.stubEnv('DATABASE_URL','postgres://unused.invalid/test')
  vi.stubEnv('NEON_AUTH_BASE_URL','https://auth.invalid')
  vi.stubEnv('NEON_AUTH_JWKS_URL','https://auth.invalid/jwks')
  const listen = express.application.listen
  let server
  vi.spyOn(express.application,'listen').mockImplementation(function(){
    server=listen.call(this,0,'127.0.0.1')
    return server
  })
  try {
    await import('./index.mjs')
    if(!server.listening)await once(server,'listening')
    const endpoints={
      GET:['account','providers','providers/usage','skills','memory','documents/id','documents/id/download',
        'artifacts','artifacts/id/1','artifacts/id/1?download=pdf','chats','chats/id/images/key','chats/id/source-icons/id'],
      POST:['providers','projects','documents','memory','skills','speech/transcribe/ref','speech/speak/ref','chats/id/stop','chats/id/turn','chats/temporary/turn'],
      PUT:['account/settings','account/profile/image'],
      PATCH:['account/web-settings','account/resource-settings','projects/id','artifacts/id','chats/id'],
      DELETE:['account/profile/image','projects/id','documents/id','artifacts/id','chats/id'],
    }
    for(const [method,paths] of Object.entries(endpoints))for(const path of paths){
      const url='http://127.0.0.1:'+server.address().port+'/api/'+path
      const result=await fetch(url,{method,headers:{'content-type':'application/json'},body:method==='GET'?undefined:'{'})
      expect.soft(result.status,method+' '+path).toBe(401)
      expect(result.headers.get('cache-control')).toContain('no-store')
      await result.text()
    }
    expect(database).not.toHaveBeenCalled()
  } finally {
    server?.close()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  }
})
