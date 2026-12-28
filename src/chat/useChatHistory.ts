import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { accountFetch, useAccount } from './account'
import { id } from './domain'
import type { ChatImage } from './chat-images'
import type { Conversation, Message, State } from './domain'

type Action = { type: 'image'; text: string; reference?: ChatImage; referenceId?: string } | { type: 'send'; text: string; images?: ChatImage[]; documents?: string[] } | { type: 'edit'; messageId: string; text: string; images?: ChatImage[]; documents?: string[] } | { type: 'regenerate'; messageId: string }
type Event = { artifactBytes?:number; savingArtifact?:boolean; savingImage?: boolean; web?: Pick<Message, 'activity' | 'citations'>; chat?: Conversation; delta?: string; done?: boolean; reply?: Message }
type Task = { controller: AbortController; chatId: string; requestId: string }
const interrupted = 'Connection interrupted. Check history before retrying. The provider may have charged for this request.'

async function* stream(response: Response): AsyncGenerator<Event> {
  if (!response.body || !response.headers.get('content-type')?.includes('application/x-ndjson')) throw new Error(interrupted)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += value
      const lines = buffer.split('\n')
      buffer = lines.pop()!
      for (const line of lines) if (line.trim()) yield JSON.parse(line)
    }
  } finally { await reader.cancel().catch(() => {}) }
}

class RequestError extends Error {}
export function useChatHistory(setState: Dispatch<SetStateAction<State>>) {
  const { client, user } = useAccount()
  const task = useRef<Task | null>(null)
  const saving = useRef(false)
  const uncertain = useRef(false)
  const reading = useRef(false)
  const sync = useRef<AbortController|null>(null)
  const sequence = useRef(0)
  const [working, setWorking] = useState(false)
  const [loading, setLoading] = useState(!!user)
  const [problem, setProblem] = useState('')
  const [webAvailable, setWebAvailable] = useState(false)
  const [poll, setPoll] = useState(false)

  const api = useCallback(async (suffix = '', method = 'GET', data?: object, signal?: AbortSignal) => {
    if (!client || !user) throw new RequestError('Sign in to chat.')
    const result = await accountFetch(client, '/api/chats' + suffix, {
      method, body: JSON.stringify(data), redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(155000)]) : AbortSignal.timeout(30000),
    })
    if (!result.ok) {
      const body = await result.json().catch(() => null)
      throw new RequestError(result.status === 401 ? 'Sign in again to continue.' :
        body?.error || 'Chat request failed. Check history before retrying.')
    }
    return result
  }, [client, user])
  const reload = useCallback(async () => {
    if (!client || !user || task.current || saving.current) return
    sync.current?.abort()
    const controller = new AbortController()
    sync.current = controller
    reading.current = true
    const version = ++sequence.current
    const chats: Conversation[] = []
    let projects: State['projects'] = []
    try {
      let after = ''
      do {
        const page = await (await api(after ? '?after=' + encodeURIComponent(after) : '', 'GET', undefined, AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]))).json()
        if (version !== sequence.current) return
        if (!after) setWebAvailable(page.webAvailable === true)
        if (!after) projects = page.projects ?? []
        chats.push(...page.chats)
        after = page.after
      } while (after)
      uncertain.current = false
      setState(s => ({ ...s, projects, conversations: chats }))
      setPoll(chats.some(c => c.messages.at(-1)?.state === 'streaming'))
      setProblem('')
    } catch {
      if (version === sequence.current) setProblem('Could not sync chat history. Check your connection and reload.')
    } finally {
      if (version === sequence.current) { reading.current = false; setLoading(false) }
    }
  }, [client, user, api, setState])
  useEffect(() => {
    void reload()
    const refresh = () => { if (!reading.current && document.visibilityState === 'visible') void reload() }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    window.addEventListener('focus', refresh)
    const timer = window.setInterval(() => { if (!reading.current && location.pathname.startsWith('/app/projects')) refresh() }, 30000)
    return () => {
      sequence.current++
      sync.current?.abort()
      task.current?.controller.abort()
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      window.removeEventListener('focus', refresh)
      clearInterval(timer)
    }
  }, [reload])
  useEffect(() => {
    if (!poll) return
    const timer = setInterval(() => { if (!reading.current) void reload() }, 5000)
    return () => clearInterval(timer)
  }, [poll, reload])

  const replace = (chat: Conversation) => setState(s => ({
    ...s, conversations: [chat, ...s.conversations.filter(c => c.id !== chat.id)],
  }))
  async function change(chat: Conversation, patch: object | null) {
    if (saving.current || task.current) { setProblem('Wait for the current request to finish.'); return false }
    sequence.current++
    sync.current?.abort()
    reading.current = false
    saving.current = true
    setProblem('')
    try {
      const response = await api('/' + chat.id, patch ? 'PATCH' : 'DELETE', { revision: chat.revision, ...patch })
      if (patch) replace(await response.json())
      else setState(s => ({ ...s, conversations: s.conversations.filter(c => c.id !== chat.id) }))
      return true
    } catch (err) {
      setProblem(err instanceof RequestError ? err.message : 'Could not save changes. Reload history.')
      return false
    } finally { saving.current = false }
  }
  function stop() {
    const live = task.current
    if (!live || live.controller.signal.aborted) return
    live.controller.abort()
    void api('/' + live.chatId + '/stop', 'POST', { requestId: live.requestId }).catch(() => {
      setProblem('Stop could not be confirmed. Reload history to check the response.')
    })
  }

  async function submit(chat: Conversation | undefined, model: string, action: Action, projectId: string | undefined, callbacks: { artifact?:Message['artifactRequest']; web?: boolean; webAuto?: boolean; reasoning?: Conversation['reasoning']; begin: (cid: string, requestId: string) => void; accepted: (cid: string) => void; rejected: () => void }) {
    if (task.current) return
    if (uncertain.current) { setProblem(interrupted); return }
    if (saving.current || loading) { setProblem('Wait for history to finish syncing.'); return }
    if (chat?.messages.at(-1)?.state === 'streaming') { setProblem('This conversation still has a pending reply.'); return }
    const live = { chatId: chat?.id ?? id(), requestId: id(), controller: new AbortController() }
    const { chatId, requestId, controller } = live
    sync.current?.abort()
    reading.current = false
    task.current = live
    sequence.current++
    setWorking(true)
    setProblem('')
    callbacks.begin(chatId, requestId)
    const updateReply = (fn: (m: Message) => Message) => setState(s => ({ ...s,
      conversations: s.conversations.map(c => c.id !== chatId ? c : { ...c,
        messages: c.messages.map(m => m.id === requestId ? fn(m) : m),
      }),
    }))
    // Collapse bursts into one update per paint window. Keep the first
    // token immediate and flush pending text before recording an interruption.
    let pending = '', first = true
    let timer: ReturnType<typeof setTimeout> | undefined
    function flush() {
      clearTimeout(timer)
      timer = undefined
      const chunk = pending
      pending = ''
      if (chunk) updateReply(m => ({ ...m, text: m.text + chunk }))
    }
    let started = false
    try {
      const response = await api('/' + chatId + '/turn', 'POST',
        { requestId, model, artifact:callbacks.artifact, reasoning: callbacks.reasoning, web: callbacks.web || undefined, webAuto:callbacks.webAuto || undefined, revision: chat?.revision ?? null, action, projectId }, controller.signal)
      for await (const event of stream(response)) {
        if (event.chat && !started) {
          started = true
          replace(event.chat)
          callbacks.accepted(chatId)
        } else if(started && (event.artifactBytes || event.savingArtifact)){
          updateReply(m=>({...m,artifactBytes:event.artifactBytes??m.artifactBytes,savingArtifact:event.savingArtifact}))
        } else if (started && event.savingImage) {
          updateReply(m => ({ ...m, savingImage: true }))
        } else if (started && event.web) {
          updateReply(m => ({ ...m, activity: event.web!.activity, citations: event.web!.citations }))
        } else if (started && event.delta) {
          pending += event.delta
          if (first) { first = false; flush() }
          else timer ??= setTimeout(flush, 32)
        } else if (started && event.done && event.reply?.id === requestId) {
          updateReply(() => event.reply!)
          return event.reply
        }
      }
      throw new Error(interrupted)
    } catch (err) {
      flush()
      if (err instanceof RequestError) setProblem(err.message)
      else {
        const stopped = controller.signal.aborted
        if (started) updateReply(m => ({ ...m, state: stopped ? 'stopped' : 'error', error: stopped ? undefined : interrupted }))
        uncertain.current = !stopped || !started
        if (uncertain.current) setProblem(stopped ? 'Stopped before confirmation. Reload history before resending.' : interrupted)
      }
    } finally {
      clearTimeout(timer)
      if (!started) callbacks.rejected()
      task.current = null
      setWorking(false)
    }
  }
  return { working, webAvailable, loading, problem, reload, change, submit, stop }
}
