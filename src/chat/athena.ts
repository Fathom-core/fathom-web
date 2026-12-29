import { useEffect, useState } from 'react'
import { accountFetch, type useAccount } from './account'
import type { Preferences } from './domain'

export const athenaRef='7QYw9jmdhArV4tqii8Pm5NAeU-_kpUMqycNT7QdEdNM'
// Only the verified signed-in account receives the option. A changed account
// never inherits a previous availability result. Explicit Browser preference wins.
export function useAthena(account:ReturnType<typeof useAccount>,sharedKeysEnabled:boolean) {
  const [state,setState]=useState<{user:string;available:boolean}|null>(null)
  const user=account.user?.id, client=account.client
  useEffect(()=>{
    if(!user||!client||!sharedKeysEnabled)return
    const controller=new AbortController()
    void accountFetch(client,'/api/speech/athena',{signal:controller.signal}).then(async response=>{
      const data=response.ok?await response.json():null
      if(!controller.signal.aborted)setState({user,available:data?.available===true})
    }).catch(()=>{if(!controller.signal.aborted)setState({user,available:false})})
    return ()=>controller.abort()
  },[user,client,sharedKeysEnabled])
  return !!(sharedKeysEnabled&&user&&state?.user===user&&state.available)
}
export function effectiveVoice(settings:Preferences,available:boolean):Preferences {
  if(available&&settings.synthesis===undefined)return {...settings,synthesis:athenaRef,voice:'athena'}
  return settings.synthesis===athenaRef?{...settings,voice:'athena'}:settings
}
