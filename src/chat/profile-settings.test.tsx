// @vitest-environment jsdom
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {afterEach,expect,it,vi} from 'vitest'
import {AccountBoundary,useAccount} from './account'
import {fixtureToken} from './account-fixture'
import ProfileSettings,{ProfileAvatar} from './ProfileSettings'
import {useState} from 'react'

const factory=vi.hoisted(()=>vi.fn())
vi.mock('@neon/neon-js/auth',()=>({createAuthClient:factory}))
const accountId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const user={id:accountId,name:'Ada',email:'ada@example.test',createdAt:'2025-06-15T11:00:00Z'}
const avatar='data:image/webp;base64,AAAA'
afterEach(()=>{cleanup();vi.unstubAllGlobals();factory.mockReset()})

function setup({other=false,deleted=false}:{other?:boolean;deleted?:boolean}={}){
  const session={data:{user,session:{}},error:null}
  const getSession=vi.fn().mockResolvedValueOnce(session).mockResolvedValue({data:{user:other?{...user,id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}:user,session:{}},error:null})
  const deleteUser=vi.fn(async()=>({data:{success:true,message:deleted?'User deleted':'Verification email sent'},error:null}))
  factory.mockReturnValue({getSession,deleteUser,token:async()=>({data:{token:fixtureToken(accountId)},error:null})})
  const fetcher=vi.fn(async(path:string,opts?:RequestInit)=>path==='/api/config'?Response.json({authEnabled:true,authUrl:'https://auth.example.test'}):path==='/api/account'?Response.json({userId:accountId,preferences:null,profileImage:null}):Response.json({image:opts?.method==='DELETE'?null:avatar}))
  vi.stubGlobal('fetch',fetcher)
  function Probe(){
    const account=useAccount()
    const[name,setName]=useState('Ada')
    const[theme,setTheme]=useState<'dark'|'light'|'system'>('dark')
    return <><div data-testid="sidebar"><ProfileAvatar name={name} image={account.profileImage}/></div><ProfileSettings name={name} theme={theme} onName={setName} onTheme={setTheme}/></>
  }
  render(<AccountBoundary><Probe/></AccountBoundary>)
  return {fetcher,deleteUser,getSession}
}
it('shows actual identity fields and preserves editable name/theme',async()=>{
  setup()
  expect(await screen.findByText('ada@example.test')).toBeTruthy()
  expect(screen.getByText(new Intl.DateTimeFormat(undefined,{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(user.createdAt)))).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Display name'),{target:{value:'New name'}})
  expect((screen.getByLabelText('Display name') as HTMLInputElement).value).toBe('New name')
  fireEvent.change(screen.getByLabelText('Theme'),{target:{value:'system'}})
  expect((screen.getByLabelText('Theme') as HTMLSelectElement).value).toBe('system')
})
it('updates sidebar picture only after authenticated upload succeeds and removes it',async()=>{
  const {fetcher}=setup()
  await screen.findByText('ada@example.test')
  fireEvent.change(screen.getByLabelText('Upload profile picture'),{target:{files:[new File(['x'],'avatar.svg',{type:'image/svg+xml'})]}})
  expect((await screen.findByRole('alert')).closest('.fc-profile-photo')).toBeTruthy()
  expect(screen.getByRole('alert').textContent).toContain('PNG')
  expect(fetcher).toHaveBeenCalledTimes(2)
  fireEvent.change(screen.getByLabelText('Upload profile picture'),{target:{files:[new File(['x'],'avatar.webp')]}})
  expect((await screen.findByText('Profile picture updated.')).closest('.fc-profile-photo')).toBeTruthy()
  expect(screen.getByTestId('sidebar').querySelector('img')?.getAttribute('src')).toBe(avatar)
  fireEvent.click(screen.getByRole('button',{name:'Remove'}))
  await screen.findByText('Profile picture removed.')
  expect(screen.getByTestId('sidebar').querySelector('img')).toBeNull()
})
it('requires typed confirmation and new session verification before requesting deletion',async()=>{
  const{deleteUser,getSession}=setup()
  await screen.findByText('ada@example.test')
  fireEvent.click(screen.getByRole('button',{name:'Delete account'}))
  const button=screen.getByRole('button',{name:'Permanently delete account'}) as HTMLButtonElement
  expect(button.disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Confirm account deletion'),{target:{value:'DELETE'}})
  fireEvent.change(screen.getByLabelText('Account password (optional)'),{target:{value:'fixture-password'}})
  fireEvent.click(button)
  await screen.findByText(/Check your email/)
  expect(getSession).toHaveBeenCalledWith({query:{disableCookieCache:true}})
  expect(deleteUser).toHaveBeenCalledOnce()
  expect(deleteUser).toHaveBeenCalledWith({callbackURL:location.origin+'/login',password:'fixture-password'})
  expect(screen.getByText('ada@example.test')).toBeTruthy()
})
it('does not delete a different account if the identity session changed',async()=>{
  const{deleteUser}=setup({other:true})
  await screen.findByText('ada@example.test')
  fireEvent.click(screen.getByRole('button',{name:'Delete account'}))
  fireEvent.change(screen.getByLabelText('Confirm account deletion'),{target:{value:'DELETE'}})
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Permanently delete account'})))
  await waitFor(()=>expect(screen.getByRole('alert').textContent).toContain('session changed'))
  expect(deleteUser).not.toHaveBeenCalled()
})
