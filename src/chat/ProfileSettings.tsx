import { useRef, useState } from 'react'
import { Camera, LogOut, Trash2, UserRound } from 'lucide-react'
import { accountCredential, accountFetch, bindAccountClient, useAccount, validProfileImage } from './account'
import type { Preferences } from './domain'
import './profile-settings.css'

export function ProfileAvatar({image,name,large=false}:{image?:string|null;name:string;large?:boolean}) {
  const initial=Array.from(name.trim())[0]?.toUpperCase()
  return <span className={'fc-avatar fc-profile-avatar'+(large?' large':'')} aria-hidden="true">
    {validProfileImage(image)?<img src={image} alt="" referrerPolicy="no-referrer"/>:initial||<UserRound size={large?28:17}/>}
  </span>
}

function joinDate(value:Date|string|undefined) {
  if(!value)return 'Unavailable'
  const date=new Date(value)
  return Number.isNaN(date.getTime())?'Unavailable':new Intl.DateTimeFormat(undefined,{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(date)
}
function clearAccountLocalData(userId:string) {
  const scope='fathom-chat-v1:account:'+userId
  try{
    for(let i=localStorage.length-1;i>=0;i--){
      const key=localStorage.key(i)
      if(key===scope||key?.startsWith(scope+':draft:'))localStorage.removeItem(key)
    }
  }catch{/* Browser storage can be disabled. */}
}
export async function verifyAccountSession(client:NonNullable<ReturnType<typeof useAccount>['client']>,userId:string) {
  const credential=await accountCredential(client)
  const {data,error}=await client.getSession({query:{disableCookieCache:true}})
  credential.assertCurrent()
  if(error||data?.user?.id!==userId)throw Error('Your session changed. Sign in again before continuing.')
  return credential.assertCurrent
}

export default function ProfileSettings({name,theme,onName,onTheme,retryTheme,saving=false,clearDrafts}:{name:string;theme:Preferences['appearance'];onName:(value:string)=>void;onTheme:(value:Preferences['appearance'])=>void;retryTheme?:()=>void;saving?:boolean;clearDrafts?:()=>void}) {
  const account=useAccount(),{client,user}=account
  const photo=useRef<HTMLInputElement>(null)
  const pending=useRef(false)
  const [busy,setBusy]=useState<'photo'|'logout'|'delete'|null>(null)
  const [photoResult, setPhotoResult] = useState<{ message:string; failed?:boolean }>()
  const [status,setStatus]=useState('')
  const [error,setError]=useState(false)
  const [confirming,setConfirming]=useState(false)
  const [confirmation,setConfirmation]=useState('')
  const [password,setPassword]=useState('')
  const disabled=!!busy||saving
  const report=(message:string,failed=false)=>{setStatus(message);setError(failed)}
  const updatePhoto=async(file?:File)=>{
    if(!client||!user||disabled||pending.current)return
    if (file) {
      // Some mobile file pickers omit the MIME type. The server validates the bytes.
      const supported = file.type && file.type !== 'application/octet-stream' ? ['image/png','image/jpeg','image/webp'].includes(file.type)
        : /\.(png|jpe?g|webp)$/i.test(file.name)
      if (!supported || !file.size || file.size > 4 * 1024 * 1024) {
        setPhotoResult({ message:'Choose a PNG, JPEG or WebP up to 4 MiB.', failed:true })
        return
      }
    }
    pending.current = true
    setBusy('photo')
    setPhotoResult(undefined)
    try {
      const response = await accountFetch(client, '/api/account/profile/image', file ? { method:'PUT', body:file } : { method:'DELETE' })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw Error(response.status === 400 ? 'Choose a valid, still PNG, JPEG or WebP (up to 16 megapixels).'
        : response.status === 413 ? 'Choose a picture up to 4 MiB.'
        : response.status === 429 ? 'Image processing busy. Try again shortly.'
        : response.status === 401 ? 'Sign in again to update your picture.'
        : 'Could not update your picture. Please retry.')
      if (file ? !validProfileImage(data?.image) : data?.image !== null) throw Error('Could not confirm the picture update. Please retry.')
      account.setProfileImage?.(data.image)
      setPhotoResult({ message:file ? 'Profile picture updated.' : 'Profile picture removed.' })
    } catch (error) {
      setPhotoResult({ message:error instanceof Error ? error.message : 'Could not update the picture.', failed:true })
    } finally {
      pending.current = false
      setBusy(null)
    }
  }
  const signOut=async()=>{
    if(!client||!user||pending.current)return
    pending.current=true;setBusy('logout');report('')
    try{
      const current=await verifyAccountSession(client,user.id);current()
      const result=await client.signOut()
      if(result.error)throw Error('Could not sign out. Try again.')
      bindAccountClient(client,null);location.assign('/login')
    }catch(e){report(e instanceof Error?e.message:'Could not sign out.',true);pending.current=false;setBusy(null)}
  }
  const deleteAccount=async()=>{
    if(!client||!user||confirmation!=='DELETE'||!confirming||disabled||pending.current||account.profileImage===undefined)return
    pending.current=true;setBusy('delete');report('')
    try{
      const current=await verifyAccountSession(client,user.id);current()
      const result=await client.deleteUser({callbackURL:location.origin+'/login',...(password?{password}:{})})
      setPassword('')
      if(result.error){
        throw Error(result.error.status===404?'Account deletion is unavailable. No account changes were made.':result.error.status===400||result.error.status===401||result.error.status===403?'Check your password, or sign in again to confirm your identity, then retry account deletion.':'Account deletion could not be confirmed. Check your account and retry.')
      }
      if(result.data?.success!==true)throw Error('Account deletion could not be confirmed.')
      if(result.data.message==='Verification email sent'){
        setConfirming(false);setConfirmation('');report('Check your email for the account deletion confirmation. Your account has not been deleted yet.')
        pending.current=false;setBusy(null);return
      }
      if(result.data.message!=='User deleted')throw Error('Account deletion is pending. Check your account before trying again.')
      bindAccountClient(client,null)
      clearDrafts?.()
      clearAccountLocalData(user.id)
      location.assign('/login')
    }catch(e){setPassword('');report(e instanceof Error?e.message:'Could not delete account.',true);pending.current=false;setBusy(null)}
  }
  return <>
    <div className="fc-settings-group fc-profile-settings">
      <h2>Profile</h2>
      {user&&client?<><div className="fc-profile-photo">
        <ProfileAvatar name={name||user.name} image={account.profileImage} large/>
        <div><strong>Profile picture</strong><small>PNG, JPEG or WebP · up to 4 MiB</small>
          <div className="fc-inline-actions">
            <input ref={photo} aria-label="Upload profile picture" type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" hidden onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void updatePhoto(file)}}/>
            <button disabled={disabled} onClick={()=>photo.current?.click()}><Camera size={15}/> {busy==='photo'?'Updating…':'Change picture'}</button>
            {account.profileImage&&<button disabled={disabled} onClick={()=>void updatePhoto()}>Remove</button>}
          </div>
          {photoResult && <p role={photoResult.failed ? 'alert' : 'status'} className="fc-profile-status">{photoResult.message}</p>}
        </div></div>
        <dl className="fc-profile-details"><div><dt>Email</dt><dd>{user.email}</dd></div><div><dt>Member since</dt><dd>{joinDate(user.createdAt)}</dd></div></dl>
      </>:<p>You are exploring Fathom on this device. Sign in to manage your account and picture.</p>}
      <label className="fc-setting-line"><span>Display name</span><input value={name} maxLength={80} onChange={e=>onName(e.target.value)} placeholder="Fathom explorer"/></label>
    </div>
    <div className="fc-settings-group">
      <h2>Appearance</h2>
      <label className="fc-setting-line"><span>Theme</span><select value={theme} onChange={e=>onTheme(e.target.value as Preferences['appearance'])}><option value="dark">Dark</option><option value="light">Light</option><option value="system">System</option></select></label>
      {retryTheme && <div className="fc-inline-actions"><p role="status">Theme saved on this device. Account sync failed.</p><button type="button" onClick={retryTheme}>Retry sync</button></div>}
    </div>
    <div className="fc-settings-group fc-account-settings">
      <h2>Account</h2>
      {user&&client?<><div className="fc-inline-actions"><button disabled={disabled} onClick={()=>void signOut()}><LogOut size={16}/> {busy==='logout'?'Signing out…':'Sign out'}</button></div>
        <div className="fc-profile-danger"><strong>Delete account</strong><p>Permanently delete your account, chats, projects, memories, skills, saved provider keys and stored files. This cannot be undone. Data retained by external providers is not controlled by Fathom.</p>
          {!confirming?<button className="fc-profile-delete" disabled={disabled||account.profileImage===undefined} onClick={()=>{setConfirming(true);report('')}}><Trash2 size={16}/> Delete account</button>:<div className="fc-profile-confirm">
            <label>Type DELETE to confirm<input aria-label="Confirm account deletion" autoComplete="off" spellCheck={false} value={confirmation} disabled={disabled} onChange={e=>setConfirmation(e.target.value)}/></label>
            <label>Password (if you sign in with a password)<input aria-label="Account password (optional)" type="password" autoComplete="current-password" value={password} maxLength={256} disabled={disabled} onChange={e=>setPassword(e.target.value)}/></label><small>If you use Google or another sign-in provider, leave this blank and sign in again if requested.</small>
            <div className="fc-inline-actions"><button disabled={disabled} onClick={()=>{setConfirming(false);setConfirmation('');setPassword('')}}>Cancel</button><button className="fc-profile-delete" disabled={disabled||confirmation!=='DELETE'} onClick={()=>void deleteAccount()}>{busy==='delete'?'Deleting…':'Permanently delete account'}</button></div>
          </div>}
          {account.profileImage===undefined&&<small>Account deletion requires a current account service connection.</small>}
        </div>
      </>:<div className="fc-inline-actions"><a className="fc-button" href="/login">Log in</a><a className="fc-account-signup" href="/signup">Create account</a></div>}
      {status&&<p role={error?'alert':'status'} className="fc-profile-status">{status}</p>}
    </div>
  </>
}
