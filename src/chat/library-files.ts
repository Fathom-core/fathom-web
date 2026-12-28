import type { Attachment, State } from './domain'
import type { ChatFile } from '../../shared/remove-chat-file.mjs'

export type LibraryFile = Attachment & {
  key: string
  ownerId: string
  ownerName: string
  kind: ChatFile['kind'] | 'project'
  archived?: boolean
}

export function libraryFiles(state:State): LibraryFile[] {
  const entries = new Map<string,LibraryFile>()
  for (const chat of state.conversations) {
    if (chat.temporary) continue
    for (const message of chat.messages) {
      for (const attachment of message.attachments || []) {
        const key='chat:'+chat.id+':attachment:'+attachment.id
        entries.set(key,{...attachment,key,kind:'attachment',ownerId:chat.id,ownerName:chat.title})
      }
      for (const document of message.documents || []) {
        const key='chat:'+chat.id+':document:'+document.id
        entries.set(key,{id:document.id,name:document.name,size:document.bytes,type:'application/octet-stream',key,kind:'document',ownerId:chat.id,ownerName:chat.title})
      }
    }
  }
  for (const project of state.projects) for (const file of project.files) {
    const key='project:'+project.id+':'+file.id
    entries.set(key,{...file,key,kind:'project',ownerId:project.id,ownerName:project.name,archived:project.archived})
  }
  return [...entries.values()]
}
