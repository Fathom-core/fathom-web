import {expect,it} from 'vitest'
import {automaticPublicSearch,explicitSearch,automaticPublicRead,automaticWebAllowed} from './explicit-search.mjs'
it('recognizes a direct online question, not an ordinary or private conversation',()=>{
  for(const text of ['Check online for someone called Example Person','Can you check online for jazz concerts','Search the web for a public article','current news with sources','Who is the current president of Nigeria?','What is the current exchange rate for USD to NGN?','look up a public recipe online']){
    expect(automaticPublicSearch(text)).toBe(text);expect(explicitSearch(text)).toBe(text)
  }
  for(const text of ['Search my project files','Explain search online in JavaScript','Don\'t search online','Check online for my private password','Search online for me@example.org','Check online for https://example.org/?token=abc','Check online for my home address','Search online\nprivate notes','Check online for '+ 'a'.repeat(205)])expect(automaticPublicSearch(text)).toBeNull()
})

it('only reads a single explicitly provided public HTTPS page',()=>{expect(automaticPublicRead('Read https://example.org/article')).toBe('https://example.org/article');expect(automaticPublicRead('Read https://example.org/?token=abc')).toBeNull();expect(automaticPublicRead('Explain CSS flexbox')).toBeNull()})

it('never enables automatic browsing for explicit no-web requests or obvious pasted credentials',()=>{expect(automaticWebAllowed("Don't use the web")).toBe(false);expect(automaticPublicSearch('Check online for sk-examplecredential12345')).toBeNull();expect(automaticWebAllowed('Explain CSS flexbox')).toBe(true)})
