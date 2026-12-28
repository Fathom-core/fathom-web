import type { Conversation } from '../src/chat/domain'
export type ChatFile = {kind:'document'|'attachment';id:string}
export function removeChatFile(chat:Conversation,file:ChatFile):Conversation|null
