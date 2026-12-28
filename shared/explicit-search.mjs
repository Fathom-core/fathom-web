// A direct public lookup is limited to a short current message. Do not infer
// permission from history, local documents, quoted text or ordinary questions.
const sensitive=/[\r\n]|https?:\/\/|@|\b(?:password|secret|credential|api[ _-]?key|access[ _-]?token|private|phone number|home address|bank account)\b|\b(?:do not|don't|without|never)\s+(?:search|browse|look up|check online|look online)\b/i
const start='(?:please\\s+)?(?:(?:can|could|would|will) you\\s+)?(?:please\\s+)?'
const current="(?:what(?:'s| is| are)\\s+|give me (?:the )?|show me (?:the )?)?(?:current|latest|today(?:'s)?|recent)\\s+(?:news|headlines|updates|weather|prices|results|information|developments)\\b"
const publicLookup=new RegExp('^'+start+'(?:search (?:online|the (?:web|internet)|on the internet)\\b|(?:check|look|find) online\\b|look up\\b[^\\r\\n]{1,160}\\bonline\\b|browse the (?:web|internet)\\b|'+current+')','i')
const prefetch=new RegExp('^'+start+'(?:search\\b|look up\\b|(?:check|look|find) online\\b|browse the (?:web|internet)\\b|find (?:me )?(?:the )?(?:current|latest|recent|news|sources)\\b|'+current+')','i')
function safe(text){const query=typeof text==='string'?text.trim():'';return query&&query.length<=200&&!sensitive.test(query)?query:null}
export function explicitSearch(text){const query=safe(text);return query&&prefetch.test(query)?query:null}
export function automaticPublicSearch(text){const query=safe(text);return query&&publicLookup.test(query)?query:null}
