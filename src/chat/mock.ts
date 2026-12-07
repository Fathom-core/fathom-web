import type { Conversation } from './domain'

/** Explicit offline demonstration adapter. No network or inference is used. */
export async function* mockStream(conversation: Conversation, signal: AbortSignal): AsyncGenerator<string> {
  const last = conversation.messages.filter(m => m.role === 'user').at(-1)
  const response = last?.attachments?.length
    ? `**Local demo response**\n\nI can see the file names you attached: ${last.attachments.map(a => a.name).join(', ')}. This preview cannot inspect their contents or run analysis. A future upload and model service can process them after you grant access.\n\nWhat would you like to do with these files?`
    : `**Local demo response**\n\nYou asked: “${(last?.text || 'Hello').slice(0, 180)}”\n\nThis chat interface is running in demonstration mode. Your message is stored on this device; no AI model has received it. You can explore editing, branching, projects, attachments, artifacts and workspace settings here.\n\nFor a useful next step, try outlining your goal and the constraints that matter most.`
  for (const piece of response.match(/.{1,12}/gs) || []) {
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError')
    await new Promise(resolve => setTimeout(resolve, 34))
    yield piece
  }
}
