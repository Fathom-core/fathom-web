import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { createAuthClient } from '@neon/neon-js/auth'
import type { Preferences } from './domain'
import FathomLoader from './FathomLoader'
import { prepareProfilePhoto, profilePhotoAccepted, type PhotoUpdate } from './profile-photo'

const makeClient = (url: string) => createAuthClient(url)
type Client = ReturnType<typeof makeClient>
type AccountUser = { id: string; name: string; email: string; emailVerified?: boolean; createdAt?: Date | string }
type Account = { client: Client | null; user: AccountUser | null; preferences: Preferences | null; profileImage?: string | null; photoUpdate?: PhotoUpdate; updateProfileImage?: (file?:File)=>Promise<void>; error?: string }
const guest: Account = { client: null, user: null, preferences: null }
const AccountContext = createContext<Account>(guest)
export const useAccount = () => useContext(AccountContext)

// The SDK can refresh its session after a login or logout in another
// tab. Keep every request tied to the account whose private UI is mounted.
// The server still verifies the JWT signature and claims; this decode is
// solely a client-side continuity check, never an authorization decision.
type Binding = { userId:string|null; onChanged?:()=>void }
const bindings = new WeakMap<Client,Binding>()
const changed = 'Your sign-in changed. Reload your account before continuing.'
export function bindAccountClient(client:Client,userId:string|null,onChanged?:()=>void) {
  const binding:Binding={userId,onChanged}
  bindings.set(client,binding)
  return ()=>{
    if(bindings.get(client)===binding)bindings.set(client,{userId:null})
  }
}
function subject(token:string):string|undefined {
  try{
    const parts=token.split('.')
    if(parts.length!==3||parts.some(p=>!p))return
    const encoded=parts[1].replace(/-/g,'+').replace(/_/g,'/')
    const claims=JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length/4)*4,'=')))
    if(typeof claims.sub==='string')return claims.sub
  }catch{/* An opaque or malformed token cannot establish continuity. */}
}
export async function accountCredential(client:Client) {
  const binding=bindings.get(client)
  if(!binding?.userId)throw Error('Sign in again before continuing.')
  const assertCurrent=()=>{if(bindings.get(client)!==binding)throw Error(changed)}
  const { data,error }=await client.token()
  assertCurrent()
  if(error||!data?.token)throw Error('Your session expired. Sign in again.')
  if(subject(data.token)!==binding.userId){
    bindings.set(client,{userId:null})
    binding.onChanged?.()
    throw Error(changed)
  }
  return {token:data.token,assertCurrent}
}
export async function accountFetch(client: Client, path: string, options?: RequestInit, session?:Awaited<ReturnType<typeof accountCredential>>) {
  if(!path.startsWith('/api/')||path.includes('\\'))throw Error('Invalid account request.')
  const credential=session ?? await accountCredential(client)
  credential.assertCurrent()
  const response = await fetch(path, { ...options, headers: { 'Content-Type': options?.body instanceof Blob ? 'application/octet-stream' : 'application/json', Authorization: 'Bearer ' + credential.token }, cache: 'no-store',redirect:'error' })
  try{credential.assertCurrent()}catch(err){void response.body?.cancel().catch(()=>{});throw err}
  return response
}

// Render only bounded, server-normalized raster data, never external profile URLs.
export function validProfileImage(value:unknown):value is string {
  return typeof value==='string'&&value.length<=131072&&/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
}

export async function accountRequest(client: Client, path: string, options?: RequestInit) {
  const response = await accountFetch(client, path, options)
  if (path === '/api/providers' && [409, 422, 503].includes(response.status)) {
    const body = await response.json().catch(() => null)
    throw new Error(body?.error || 'Provider service unavailable.')
  }
  if (!response.ok) throw new Error(response.status === 401 ? 'Your session expired. Sign in again.' : 'Account service unavailable. Please retry.')
  return response.json()
}

export async function saveAccountPreferences(client: Client, preferences: Omit<Preferences, 'appearance'>) {
  return accountRequest(client, '/api/account/settings', { method: 'PUT', body: JSON.stringify(preferences) })
}

export async function saveAccountAppearance(client: Client, appearance: Preferences['appearance']) {
  return accountRequest(client, '/api/account/profile/appearance', { method: 'PATCH', body: JSON.stringify({ appearance }) })
}

export async function saveResourceSettings(client: Client, key: import('../../shared/tool-permissions.mjs').ResourceKey, enabled: boolean) {
  return accountRequest(client, '/api/account/resource-settings', {method:'PATCH',body:JSON.stringify({[key]: enabled})})
}

export async function saveWebSettings(client:Client,settings:{webSearch:boolean;webRead:boolean}) {
  return accountRequest(client,'/api/account/web-settings',{method:'PATCH',body:JSON.stringify(settings)})
}

export function AccountBoundary({ children, background = false }: { children: ReactNode; background?: boolean }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [account, setAccount] = useState<Account>(guest)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    let release = ()=>{}
    let removeSessionListeners = ()=>{}
    let preview: string | undefined
    const clearPreview = () => { if(preview) { URL.revokeObjectURL(preview); preview=undefined } }
    const changedAccount=()=>{
      release();removeSessionListeners();clearPreview()
      if(active){setAccount({...guest,error:changed});setStatus('failed')}
    }
    async function load() {
      try {
        const config = await fetch('/api/config', { cache: 'no-store' })
        if (config.status === 404 || !config.headers.get('content-type')?.includes('application/json')) {
          if (active) { setAccount(guest); setStatus('ready') }
          return
        }
        if (!config.ok) throw new Error('Configuration unavailable')
        const { authUrl, authEnabled } = await config.json()
        if (!authEnabled || typeof authUrl !== 'string') throw new Error('Account service not configured')
        const client = makeClient(authUrl)
        release=bindAccountClient(client,null)
        const session = await client.getSession()
        if(!active)return
        if (session.error) throw new Error('Could not restore your session')
        const user = session.data?.user ?? null
        let preferences: Preferences | null = null
        let profileImage: string | null | undefined
        if (user) {
          release=bindAccountClient(client,user.id,changedAccount)
          const data = await accountRequest(client, '/api/account')
          if (data.userId !== user.id) throw new Error('Account mismatch')
          preferences = data.preferences
          profileImage = data.profileImage === null ? null : validProfileImage(data.profileImage) ? data.profileImage : undefined
        }
        if (active) {
          let updatingPhoto=false
          const updatePhotoState=(update:PhotoUpdate, image?:string|null)=>{
            if(active)setAccount(previous=>previous.client===client&&previous.user?.id===user?.id
              ? {...previous,photoUpdate:update,...(image!==undefined?{profileImage:image}:{})}:previous)
          }
          const updateProfileImage=async(file?:File)=>{
            if(!active||!user||updatingPhoto)return
            if(file&&!profilePhotoAccepted(file)){
              updatePhotoState({busy:false,message:'Choose a PNG, JPEG or WebP up to 4 MiB.',failed:true})
              return
            }
            updatingPhoto=true
            if(file&&typeof URL.createObjectURL==='function'){
              try{preview=URL.createObjectURL(file)}catch{/* Upload still works without a preview. */}
            }
            updatePhotoState({busy:true,preview,message:file?'Uploading profile picture…':'Removing profile picture…'})
            try{
              const [credential,body]=await Promise.all([accountCredential(client),file?prepareProfilePhoto(file):Promise.resolve(undefined)])
              credential.assertCurrent()
              const response=await accountFetch(client,'/api/account/profile/image',file?{method:'PUT',body}:{method:'DELETE'},credential)
              const data=await response.json().catch(()=>null)
              credential.assertCurrent()
              if(!response.ok)throw Error(response.status===400?'Choose a valid, still PNG, JPEG or WebP (up to 16 megapixels).'
                :response.status===413?'Choose a picture up to 4 MiB.'
                :response.status===429?'Image processing busy. Try again shortly.'
                :response.status===401?'Sign in again to update your picture.'
                :'Could not update your picture. Please retry.')
              if(file?!validProfileImage(data?.image):data?.image!==null)throw Error('Could not confirm the picture update. Please retry.')
              updatePhotoState({busy:false,message:file?'Profile picture updated.':'Profile picture removed.'},data.image)
            }catch(error){
              updatePhotoState({busy:false,message:error instanceof Error?error.message:'Could not update the picture.',failed:true})
            }finally{
              clearPreview()
              updatingPhoto=false
            }
          }
          setAccount({client,user,preferences,profileImage,updateProfileImage}); setStatus('ready')
          if(user){
            let checking=false
            const verify=async()=>{
              if(!active||checking||document.hidden)return
              checking=true
              try{
                const latest=await client.getSession({query:{disableCookieCache:true}})
                if(active&&((!latest.error&&latest.data?.user?.id!==user.id)||[401,403].includes(latest.error?.status ?? 0))){
                  release();changedAccount()
                }
              }catch{/* Network failures do not silently sign out the account. */}
              finally{checking=false}
            }
            const visible=()=>{if(!document.hidden)void verify()}
            window.addEventListener('focus',visible)
            document.addEventListener('visibilitychange',visible)
            removeSessionListeners=()=>{window.removeEventListener('focus',visible);document.removeEventListener('visibilitychange',visible)}
          }
        }
      } catch (error) {
        release();removeSessionListeners()
        if (active) { setAccount({ ...guest, error: error instanceof Error && error.message===changed ? changed : 'Account service temporarily unavailable.' }); setStatus('failed') }
      }
    }
    void load()
    return () => { active = false;release();removeSessionListeners();clearPreview() }
  }, [attempt])
  if (!background && status === 'loading') return <FathomLoader />
  if (!background && status === 'failed') return <main className="fc-app fc-auth-main" style={{ padding: '2rem' }}><h1>Could not connect to your account.</h1><p>{account.error || 'Check your connection or try again.'} Your saved data has not been changed.</p><button className="fc-button" onClick={() => { setStatus('loading'); setAttempt(x => x + 1) }}>Retry connection</button><a href="/">Return home</a></main>
  return <AccountContext.Provider value={account}>{children}</AccountContext.Provider>
}
