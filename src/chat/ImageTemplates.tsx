import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { ArrowRight, Camera, ImagePlus, Sparkles } from 'lucide-react'
import Dialog from './WorkspaceDialog'
import { imageTemplates, imageTemplateCategories, templateThumbnail } from './image-templates'
import type { ImageTemplate } from './image-templates'

export type StartImageChat = (prompt: string, reference?: File) => string | void

export default function ImageTemplates({ startChat }: { startChat: StartImageChat }) {
  const [category, setCategory] = useState<(typeof imageTemplateCategories)[number]>('All styles')
  const [selected, setSelected] = useState<ImageTemplate | null>(null)
  const [prompt, setPrompt] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  const photo = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const choose = (template: ImageTemplate) => {
    setSelected(template)
    setPrompt(template.prompt)
    setError('')
  }
  const dismiss = () => { setSelected(null); setError('') }
  const start = (value: string, file?: File) => {
    setError('')
    const result = startChat(value.trim(), file)
    if (result) setError(result)
    else dismiss()
  }
  const fromFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file && prompt.trim()) start(prompt, file)
  }
  const visible = imageTemplates.filter(template => category === 'All styles' || template.category === category)
  return <>
    <div className="fc-image-template-filters" aria-label="Image template categories">
      {imageTemplateCategories.map(item => <button key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>)}
    </div>
    <div className="fc-image-template-grid">
      {visible.map(template => <button type="button" key={template.id} className="fc-image-template-card" onClick={() => choose(template)} aria-label={'Use ' + template.title + ' template'}>
        <img src={templateThumbnail(template)} alt="" loading="lazy" decoding="async" width={384} height={384} />
        <span>{template.title}</span>
      </button>)}
    </div>
    <form className="fc-image-template-compose" onSubmit={event => { event.preventDefault(); start(description) }}>
      <ImagePlus size={21} aria-hidden="true" />
      <input aria-label="Describe an image" placeholder="Describe an image" value={description} onChange={event => setDescription(event.target.value)} maxLength={32000} />
      <button type="submit" aria-label="Open image composer"><ArrowRight size={20} /></button>
    </form>
    {!selected && error && <p role="alert" className="fc-image-template-error">{error}</p>}
    {selected && <Dialog title={selected.title} close={dismiss} variant="attach">
      <div className="fc-image-template-detail">
        <div className="fc-image-template-preview"><img src={templateThumbnail(selected)} alt={selected.title + ' example'} /><div><small>STYLE TEMPLATE</small><p>Use this prompt as a starting point. Edit it or add a photo before opening your image chat.</p></div></div>
        <label htmlFor="fc-image-template-prompt">Image prompt</label>
        <textarea id="fc-image-template-prompt" rows={7} value={prompt} maxLength={32000} onChange={event => setPrompt(event.target.value)} />
        <p className="fc-image-template-note">Results vary by model. No image is generated until you send the prompt in chat.</p>
        {error && <p role="alert" className="fc-image-template-error">{error}</p>}
        <input ref={photo} type="file" accept="image/*" hidden aria-label="Choose reference photo" onChange={fromFile} />
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Capture reference photo" onChange={fromFile} />
        <div className="fc-image-template-actions">
          <button type="button" disabled={!prompt.trim()} onClick={() => photo.current?.click()}><ImagePlus size={19} /> Choose a photo</button>
          <button type="button" disabled={!prompt.trim()} onClick={() => camera.current?.click()}><Camera size={19} /> Take a photo</button>
          <button type="button" disabled={!prompt.trim()} onClick={() => start(prompt)} className="fc-image-template-use"><Sparkles size={19} /> Use prompt</button>
          <button type="button" onClick={dismiss} className="fc-image-template-cancel">Cancel</button>
        </div>
      </div>
    </Dialog>}
  </>
}
