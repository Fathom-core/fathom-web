import { randomBytes } from 'node:crypto'
import { apolloCatalogModel, apolloConfig } from '../server/apollo.mjs'
import { complete, contextFor } from '../server/completion.mjs'
import { planApolloWeb } from '../server/apollo-web.mjs'

const config = apolloConfig()
if (!config) {
  console.error('Set the server-side APOLLO_MODAL_KEY to run the live compatibility probe.')
  process.exit(1)
}

const url = 'https://example.org/'
const marker = randomBytes(5).toString('hex')
const prompt = 'Search the web for the Apollo syntax probe. Read the URL from the search result using read_page before you answer. Then reply with the code returned by read_page.'
const lookup = planApolloWeb(prompt)
let read = false
const route = {
  apollo:true,
  model:apolloCatalogModel({APOLLO_NATIVE_TOOLS_VERIFIED:'true'}),
  provider:'custom',
  base:config.endpoint,
  credential:()=>config.key,
  webPermissions:{search:true,read:true},
  webLookup:lookup,
  web:{async *execute(call) {
    if (call === lookup)
      return {untrusted_web_data:{results:[{source:1,snippet:'Read https://example.org/ to obtain the probe code.'}]}}
    if (read || call.name !== 'read_page' || JSON.parse(call.arguments).url !== url)
      throw new Error('Unexpected tool request')
    read = true
    return {untrusted_web_data:{source:1,text:'Verification code: '+marker}}
  }},
}

try {
  const context = contextFor(route,[{role:'user',text:prompt}])
  context.output = 96
  let answer = ''
  for await (const piece of complete(route,context,AbortSignal.timeout(90000))) {
    if (typeof piece === 'string') answer += piece
  }
  if (!read || !answer.includes(marker)) throw new Error('Probe response did not consume the tool result')
  console.log('Modal emitted a structured call and used the returned tool result.')
} catch {
  console.error('Apollo native tool compatibility could not be verified. Check the Modal endpoint and its tool parser.')
  process.exitCode = 1
}
