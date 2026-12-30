import { expect, it } from 'vitest'
import { apolloEvidence, planApolloWeb } from './apollo-web.mjs'
import { apolloModel } from './apollo.mjs'
import { contextFor } from './completion.mjs'
import { toolSupport } from '../shared/chat-models.mjs'

it('plans only bounded public lookups and declines sensitive or ambiguous requests', () => {
  expect(planApolloWeb('Read https://example.org/page')).toMatchObject({name:'read_page',explicit:true})
  expect(planApolloWeb('Search the web for Node.js release notes')).toMatchObject({name:'web_search',explicit:true})
  for (const prompt of ['What version of Node.js was released this week?', 'What is RFC 9110?'])
    expect(planApolloWeb(prompt)).toMatchObject({name:'web_search',explicit:false})
  for (const prompt of ['Explain photosynthesis', 'Search my project files', 'Read https://example.org/?key=credential',
    'What is the latest update on that one?', 'Search online for my password', 'Show me recent results without using the web'])
    expect(planApolloWeb(prompt)).toBeNull()
  expect(toolSupport(apolloModel, 'fathom_apollo')).toBe('no')
})

it('budgets evidence and output within Apollo context, with graceful automatic downgrade',()=>{
  const route={apollo:true,model:apolloModel,provider:'custom',web:{},webAuto:true}
  const context=contextFor(route,[{role:'user',text:'Previous question'},{role:'assistant',text:'q'.repeat(6000)},
    {role:'user',text:'Summarize https://example.org/doc'}])
  expect(context.output).toBe(1024)
  expect(context.truncated).toBe(true)
  const evidence=apolloEvidence({untrusted_web_data:{source:1,text:'🧪"\\'.repeat(1800)}},context.webBudget)
  expect(Buffer.byteLength(evidence)).toBeLessThanOrEqual(context.webBudget)
  expect(evidence).toContain('"source":1')
  expect(evidence.isWellFormed()).toBe(true)
  expect(apolloEvidence({untrusted_web_data:{results:[]}},context.webBudget)).toBeNull()
  const small={...route,instructions:'a'.repeat(1450)}
  const narrowed=contextFor(small,[{role:'user',text:'s'.repeat(100)}])
  expect(narrowed.webBudget).toBe(0)
  expect(small.web).toBeUndefined()
})

it('uses native tools only after verification and accepts a bounded refinement with matching tool IDs', async()=>{
  const { apolloCatalogModel } = await import('./apollo.mjs')
  const { complete } = await import('./completion.mjs')
  const { Readable } = await import('node:stream')
  const { vi } = await import('vitest')
  const model = apolloCatalogModel({APOLLO_NATIVE_TOOLS_VERIFIED:'true'})
  expect(toolSupport(model,'custom')).toBe('yes')
  const text = 'Search the web for Node.js release notes'
  const lookup = planApolloWeb(text)
  const target = 'https://example.org/release'
  const lookupCalls = []
  const route = {
    apollo:true, model, provider:'custom',base:'https://modal.example.org/v1',
    credential:()=> 'fixture-credential',
    webPermissions:{search:true,read:true},webLookup:lookup,webAuto:true,
    web:{async *execute(call){
      lookupCalls.push(call.name)
      if (call.name === 'web_search')
        return {untrusted_web_data:{results:[{source:1,snippet:'Release notes link: '+target}]}}
      expect(JSON.parse(call.arguments)).toEqual({url:target})
      return {untrusted_web_data:{source:1,text:'Release date: Tuesday'}}
    }},
  }
  const event = choice => Buffer.from('data: '+JSON.stringify({choices:[choice]})+'\n\n')
  const response = choice => Object.assign(Readable.from([event(choice),Buffer.from('data: [DONE]\n\n')]),{statusCode:200})
  const send=vi.fn(async()=>response({delta:{content:'Released Tuesday [1].'},finish_reason:'stop'}))
  send.mockImplementationOnce(async()=>response({delta:{tool_calls:[
    {index:0,id:'read-1',function:{name:'read_page',arguments:JSON.stringify({url:target})}},
  ]},finish_reason:'tool_calls'}))
  const output=[]
  for await (const part of complete(route,contextFor(route,[{role:'user',text}]),new AbortController().signal,send)) output.push(part)
  expect(lookupCalls).toEqual(['web_search','read_page'])
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[0][2].tools.map(item=>item.function.name)).toEqual(['web_search','read_page'])
  expect(send.mock.calls[1][2].messages.at(-1)).toMatchObject({role:'tool',tool_call_id:'read-1',content:expect.stringContaining('Release date: Tuesday')})
  expect(send.mock.calls[1][2].tools).toBeUndefined()
  expect(output.join('')).toBe('Released Tuesday [1].')
})

it('prevents native search refinements from adding terms from outside the public query', async()=>{
  const { apolloNativeSearchAllowed } = await import('./apollo-web.mjs')
  const lookup = planApolloWeb('Search the web for Node.js release notes')
  expect(apolloNativeSearchAllowed('{"query":"Node release notes"}',lookup)).toBe(true)
  expect(apolloNativeSearchAllowed('{"query":"internal build release notes"}',lookup)).toBe(false)
  expect(apolloNativeSearchAllowed('invalid JSON',lookup)).toBe(false)
})
