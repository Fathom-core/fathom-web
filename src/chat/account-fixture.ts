import {bindAccountClient} from './account'
import type {useAccount} from './account'
type Client=NonNullable<ReturnType<typeof useAccount>['client']>
export const fixtureToken=(sub:string)=>'fixture.'+btoa(JSON.stringify({sub})).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_')+'.fixture'
export function fixtureClient(id:string) {
  const client={token:async()=>({data:{token:fixtureToken(id)}})} as unknown as Client
  bindAccountClient(client,id)
  return client
}
