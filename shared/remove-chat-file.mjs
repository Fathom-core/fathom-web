// Remove the original file and its references only from the selected chat.
// Keep source citation positions stable so [D2] never points at [D1].
export function removeChatFile(chat, file) {
  const field = file.kind === 'document' ? 'documents' : 'attachments'
  if (!chat.messages.some(message => message[field]?.some(item => item.id === file.id))) return null
  // Replies after the first use can repeat an excerpt even when they have
  // no citation of their own. Retain the transcript for display only.
  let affected = false
  return { ...chat, messages: chat.messages.map(message => {
    const next = { ...message }
    if (message[field]?.some(item => item.id === file.id)) {
      affected = true
      const retained = message[field].filter(item => item.id !== file.id)
      if (retained.length) next[field] = retained
      else delete next[field]
      if (next.role === 'user' && !next.text && !next.attachments?.length && !next.documents?.length) next.text = '[File deleted]'
    }
    if (file.kind === 'document' && next.documentSources?.some(source => source.id === file.id)) {
      next.documentSources = next.documentSources.map(source => source.id === file.id
        ? {id:source.id,name:'Deleted file',label:'Unavailable',index:0,deleted:true} : source)
    }
    if (affected && next.role === 'assistant') next.removedFileContext = true
    return next
  }) }
}
