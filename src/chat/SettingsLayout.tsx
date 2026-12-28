import { useLayoutEffect, useRef } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import { ArrowLeft, ChevronRight, UserRound, KeyRound, Palette, MessageSquare, SlidersHorizontal, Globe2, AudioLines, Bell, Shield } from 'lucide-react'
import './settings.css'

export const settingsSections = [
  { id: 'profile', title: 'Profile & account', description: 'Display name, account and sign-in', icon: UserRound },
  { id: 'providers', title: 'API keys & providers', description: 'Connect providers and manage your models', icon: KeyRound },
  { id: 'appearance', title: 'Appearance', description: 'Theme and motion preferences', icon: Palette },
  { id: 'chat', title: 'Chat & keyboard', description: 'Default model, reasoning and shortcuts', icon: MessageSquare },
  { id: 'personalization', title: 'Personalization', description: 'Custom instructions and memory', icon: SlidersHorizontal },
  { id: 'web', title: 'Web & tools', description: 'Automatic search and public-page reading', icon: Globe2 },
  { id: 'voice', title: 'Voice & audio', description: 'Microphone, speech and playback', icon: AudioLines },
  { id: 'notifications', title: 'Notifications', description: 'Notification preferences', icon: Bell },
  { id: 'privacy', title: 'Privacy & data', description: 'Export workspace data and manage local data', icon: Shield },
] as const
export type SettingsSection = typeof settingsSections[number]['id']
export function getSettingsSection(route: string) {
  return settingsSections.find(item => route === '/app/settings/' + item.id)
}
export default function SettingsLayout({ route, go, children, save }: {
  route: string; go: (route: string) => void; children?: ReactNode; save?: ReactNode
}) {
  const section = getSettingsSection(route)
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    document.getElementById('fc-main')?.scrollTo?.({ top: 0, behavior: 'instant' })
    heading.current?.focus({ preventScroll: true })
  }, [route])
  const follow = (event: MouseEvent<HTMLAnchorElement>, next: string) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    go(next)
  }
  return <section className={'fc-settings-shell' + (section ? ' fc-settings-detail' : '')}>
    <header className="fc-settings-heading">
      {section && <a className="fc-settings-back" href="/app/settings" onClick={event => follow(event, '/app/settings')}><ArrowLeft size={16} /> All settings</a>}
      <h1 tabIndex={-1} ref={heading}>{section?.title || 'Settings'}</h1>
      <p>{section?.description || 'Manage your account and customize the way Fathom works for you.'}</p>
    </header>
    <div className="fc-settings-layout">
      <nav className="fc-settings-nav" aria-label="Settings categories">
        {settingsSections.map(({ id, title, description, icon: Icon }) => {
          const href = '/app/settings/' + id
          return <a key={id} href={href} aria-current={section?.id === id ? 'page' : undefined} onClick={event => follow(event, href)}>
            <Icon size={20} aria-hidden="true" />
            <span><strong>{title}</strong><small>{description}</small></span>
            <ChevronRight size={17} aria-hidden="true" className="fc-settings-chevron" />
          </a>
        })}
      </nav>
      {section && <div className="fc-settings-page" key={section.id}>
        {children}
        {save && <div className="fc-settings-save">{save}</div>}
      </div>}
    </div>
  </section>
}
