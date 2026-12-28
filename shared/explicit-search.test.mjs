import {expect,it} from 'vitest'
import {automaticPublicSearch,explicitSearch} from './explicit-search.mjs'
it('recognizes a direct online question, not an ordinary or private conversation',()=>{
  for(const text of ['Check online for someone called Example Person','Can you check online for jazz concerts','Search the web for a public article','current news with sources','look up a public recipe online']){
    expect(automaticPublicSearch(text)).toBe(text);expect(explicitSearch(text)).toBe(text)
  }
  for(const text of ['Search my project files','Explain search online in JavaScript','Don\'t search online','Check online for my private password','Search online for me@example.org','Check online for https://example.org/?token=abc','Check online for my home address','Search online\nprivate notes','Check online for '+ 'a'.repeat(205)])expect(automaticPublicSearch(text)).toBeNull()
})
