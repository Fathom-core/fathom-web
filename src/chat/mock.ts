import type { Conversation } from './domain'

/** Explicit offline demonstration adapter. No network or inference is used. */
export async function* mockStream(conversation: Conversation, signal: AbortSignal): AsyncGenerator<string> {
  const last = conversation.messages.filter(m => m.role === 'user').at(-1)
  const response = last?.attachments?.length
    ? `**AI service not connected**\n\nI can see the file names you attached: ${last.attachments.map(a => a.name).join(', ')}. File analysis requires a connected model service. No file contents were analyzed.\n\nWhat would you like to do with these files?`
    : `**AI service not connected**\n\nYou asked: “${(last?.text || 'Hello').slice(0, 180)}”\n\nYour message was saved on this device; it has not been sent to an AI model. Connect a model service to receive live responses.\n\nYou can continue organizing chats, projects, and files in the meantime.`
  for (const piece of response.match(/.{1,12}/gs) || []) {
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError')
    await new Promise(resolve => setTimeout(resolve, 34))
    yield piece
  }
}
