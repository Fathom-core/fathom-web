import {describe,it,expect} from 'vitest'
import {webRoute} from './web-routes.mjs'
describe('Fathom page routing',()=>{
  it.each(['/','/login','/signup/','/app','/app/','/app/chat/abc','/app/history','/app/projects','/app/projects/project','/app/new/project','/app/explore/images','/app/explore/memory','/app/explore/skills','/app/library','/app/create-image','/app/temporary','/app/settings','/app/settings/profile','/app/settings/providers','/app/settings/privacy','/app/settings/notifications','/app/settings/appearance','/app/settings/chat','/cloud','/cloud/settings','/cloud/settings/','/cloud/plugins','/cloud/plugins/','/cloud/workspaces/123'])('serves valid route %s',path=>expect(webRoute.test(path)).toBe(true))
  it.each(['/foobar','/app/unknown','/app/explore/unknown','/app/settings/unknown','/application','/cloud/unknown','/cloud/plugins/unknown','/cloud/workspaces/a/b','/app/chat/a/b','/api/chats','/assets/missing.js'])('rejects unknown route %s',path=>expect(webRoute.test(path)).toBe(false))
})
