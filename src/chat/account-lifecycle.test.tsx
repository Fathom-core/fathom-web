// @vitest-environment jsdom
import { afterEach,expect,it,vi } from 'vitest'
import { act,cleanup,render,screen,waitFor } from '@testing-library/react'
import { AccountBoundary,accountCredential,accountFetch,bindAccountClient,useAccount } from './account'
import { fixtureToken } from './account-fixture'
const factory=vi.hoisted(()=>vi.fn())
vi.mock('@neon/neon-js/auth',()=>({createAuthClient:factory}))
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();factory.mockReset()})
const idA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',idB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
function sdk(token:string) {
  return {token:vi.fn(async()=>({data:{token}}))} as unknown as NonNullable<ReturnType<typeof useAccount>['client']>
}
it('does not transmit a new account token through an old mounted account',async()=>{
  const client=sdk(fixtureToken(idA))
  const changed=vi.fn()
  bindAccountClient(client,idA,changed)
  const fetcher=vi.fn(async()=>Response.json({ok:true}))
  vi.stubGlobal('fetch',fetcher)
  await accountFetch(client,'/api/account')
  vi.mocked(client.token).mockResolvedValue({data:{token:fixtureToken(idB)},error:null} as never)
  await expect(accountFetch(client,'/api/account/settings',{method:'PUT',body:'{}'})).rejects.toThrow('sign-in changed')
  expect(changed).toHaveBeenCalledOnce()
  expect(fetcher).toHaveBeenCalledOnce()
  await expect(accountCredential(client)).rejects.toThrow('Sign in again')
})
it('rejects unbound, guest, opaque or malformed credentials, without API requests',async()=>{
  const client=sdk('opaque')
  const fetcher=vi.fn()
  vi.stubGlobal('fetch',fetcher)
  await expect(accountCredential(client)).rejects.toThrow('Sign in again')
  bindAccountClient(client,null)
  await expect(accountCredential(client)).rejects.toThrow('Sign in again')
  bindAccountClient(client,idA)
  await expect(accountFetch(client,'/api/account')).rejects.toThrow('sign-in changed')
  expect(fetcher).not.toHaveBeenCalled()
})
it('blocks token races after a session is invalidated while token is pending',async()=>{
  const client=sdk(fixtureToken(idA))
  let resolve!:(value:unknown)=>void
  vi.mocked(client.token).mockImplementation(()=>new Promise(done=>{resolve=done}) as never)
  const release=bindAccountClient(client,idA)
  const fetcher=vi.fn()
  vi.stubGlobal('fetch',fetcher)
  const pending=accountFetch(client,'/api/account/settings',{method:'PUT',body:'{}'})
  release()
  resolve({data:{token:fixtureToken(idB)}})
  await expect(pending).rejects.toThrow('sign-in changed')
  expect(fetcher).not.toHaveBeenCalled()
})
it('discards a response if the account was invalidated during the request',async()=>{
  const client=sdk(fixtureToken(idA))
  const release=bindAccountClient(client,idA)
  let resolve!:(value:Response)=>void
  const fetcher=vi.fn(()=>new Promise<Response>(done=>{resolve=done}))
  vi.stubGlobal('fetch',fetcher)
  const pending=accountFetch(client,'/api/account')
  await waitFor(()=>expect(fetcher).toHaveBeenCalledOnce())
  release()
  resolve(Response.json({privateFixture:'must not render'}))
  await expect(pending).rejects.toThrow('sign-in changed')
})
it('hides stale private workspace after a browser focus reveals another account and requires explicit retry',async()=>{
  const original={id:idA,name:'Account A',email:'a@example.test'}
  const other={id:idB,name:'Account B',email:'b@example.test'}
  const getSession=vi.fn().mockResolvedValueOnce({data:{user:original,session:{}},error:null}).mockResolvedValueOnce({data:{user:other,session:{}},error:null})
  const token=vi.fn(async()=>({data:{token:fixtureToken(idA)},error:null}))
  factory.mockReturnValue({getSession,token})
  const fetcher=vi.fn(async (path:string)=>path==='/api/config'?Response.json({authEnabled:true,authUrl:'https://auth.example.test'}):Response.json({userId:idA,preferences:null}))
  vi.stubGlobal('fetch',fetcher)
  function Probe(){const account=useAccount();return <p>{account.user?.name||'Guest'}</p>}
  render(<AccountBoundary><Probe/></AccountBoundary>)
  await screen.findByText('Account A')
  act(()=>window.dispatchEvent(new Event('focus')))
  await screen.findByText(/Your sign-in changed/)
  expect(screen.queryByText('Account A')).toBeNull()
  expect(screen.queryByText('Account B')).toBeNull()
  expect(screen.getByRole('button',{name:'Retry connection'})).toBeTruthy()
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('permits a legitimate same-account refreshed token after a temporary expiration error',async()=>{
  const client=sdk(fixtureToken(idA))
  bindAccountClient(client,idA)
  const fetcher=vi.fn(async()=>Response.json({ok:true}))
  vi.stubGlobal('fetch',fetcher)
  vi.mocked(client.token).mockResolvedValueOnce({data:null,error:{message:'expired'}} as never)
  await expect(accountFetch(client,'/api/account')).rejects.toThrow('session expired')
  expect(fetcher).not.toHaveBeenCalled()
  const refreshed=fixtureToken(idA).replace(/fixture$/,'refreshed')
  vi.mocked(client.token).mockResolvedValue({data:{token:refreshed},error:null} as never)
  await accountFetch(client,'/api/account')
  expect(fetcher).toHaveBeenCalledWith('/api/account',expect.objectContaining({headers:expect.objectContaining({Authorization:'Bearer '+refreshed})}))
})

it('handles explicit session denial on focus but preserves the mounted account during transient validation failures',async()=>{
  const original={id:idA,name:'Account A',email:'a@example.test'}
  const getSession=vi.fn()
    .mockResolvedValueOnce({data:{user:original,session:{}},error:null})
    .mockResolvedValueOnce({data:null,error:{status:503,message:'temporary'}})
    .mockResolvedValueOnce({data:null,error:{status:401,message:'signed out'}})
  factory.mockReturnValue({getSession,token:async()=>({data:{token:fixtureToken(idA)}})})
  vi.stubGlobal('fetch',vi.fn(async(path:string)=>path==='/api/config'?Response.json({authEnabled:true,authUrl:'https://auth.example.test'}):Response.json({userId:idA,preferences:null})))
  function Probe(){return <p>{useAccount().user?.name||'Guest'}</p>}
  render(<AccountBoundary><Probe/></AccountBoundary>)
  await screen.findByText('Account A')
  await act(async()=>{window.dispatchEvent(new Event('focus'));await Promise.resolve()})
  expect(screen.getByText('Account A')).toBeTruthy()
  await act(async()=>{window.dispatchEvent(new Event('focus'));await Promise.resolve()})
  await screen.findByText(/Your sign-in changed/)
  expect(screen.queryByText('Account A')).toBeNull()
})
