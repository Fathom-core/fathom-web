// A direct public lookup is limited to a short current message. Do not infer
// permission from history, local documents, quoted text or ordinary questions.
const sensitive=/[\r\n]|https?:\/\/|@|\b(?:password|secret|credential|api[ _-]?key|access[ _-]?token|private|phone number|home address|bank account)\b|\b(?:do not|don't|without|never)\s+(?:search|browse|look up|check online|look online)\b/i
export function automaticWebAllowed(text) {
  return typeof text==='string' && !/\b(?:do not|don't|without|never)\s+(?:search|browse|look up|check online|look online|use (?:the )?(?:web|internet))\b|(?:tvly-[\w-]{10,}|sk-[\w-]{14,}|gsk_\w+|AIza[\w-]{20,}|Bearer\s+\S{10,})/i.test(text)
}
const start='(?:please\\s+)?(?:(?:can|could|would|will) you\\s+)?(?:please\\s+)?'
const current="(?:what(?:'s| is| are)\\s+|give me (?:the )?|show me (?:the )?)?(?:current|latest|today(?:'s)?|recent)\\s+(?:news|headlines|updates|weather|prices|results|information|developments)\\b"
const currentFact=/^(?:who (?:is|are) (?:the )?(?:current|latest|present) (?:president|prime minister|governor|mayor|leader|ceo)\b|(?:what(?:'s| is| are)|how much is) (?:the )?(?:current|latest|today(?:'s)?) (?:exchange rate|stock price|price of|weather|temperature|score|standings|version of|release of|inflation rate)\b)/i
const publicLookup=new RegExp('^'+start+'(?:search (?:online|the (?:web|internet)|on the internet)\\b|(?:check|look|find) online\\b|look up\\b[^\\r\\n]{1,160}\\bonline\\b|browse the (?:web|internet)\\b|'+current+')','i')
const prefetch=new RegExp('^'+start+'(?:search\\b|look up\\b|(?:check|look|find) online\\b|browse the (?:web|internet)\\b|find (?:me )?(?:the )?(?:current|latest|recent|news|sources)\\b|'+current+')','i')
function safe(text){const query=typeof text==='string'?text.trim():'';return query&&query.length<=200&&automaticWebAllowed(query)&&!sensitive.test(query)?query:null}
export function explicitSearch(text){const query=safe(text);return query&&(prefetch.test(query)||currentFact.test(query))?query:null}
export function automaticPublicSearch(text){const query=safe(text);return query&&(publicLookup.test(query)||currentFact.test(query))?query:null}

// A single public HTTPS URL the user explicitly asks to inspect. Credentials,
// query strings, fragments, and multi-link prompts are not automatically read.
export function automaticPublicRead(text){
  if(!automaticWebAllowed(text)||text.length>800||/[\r\n]|\b(?:private|password|credential|secret|access token)\b/i.test(text))return null
  const match=text.trim().match(/^(?:please\s+)?(?:(?:can|could|would) you\s+)?(?:read|open|summari[sz]e|visit|inspect|check)\s+(?:this (?:page|website|link)\s*:?\s*)?(https:\/\/[^\s<>"'`?#]+)\s*[?.!]?$/i)
  if(!match)return null
  try{const url=new URL(match[1].replace(/[.!?,]+$/,''));if(url.username||url.password||url.search||url.hash||url.protocol!=='https:')return null;return url.href}catch{return null}
}
export function publicToolQuery(text){return !!safe(text)}
