import type { ResourceKey } from '../../shared/tool-permissions.mjs'
import type { Preferences } from './domain'

export const resourceControls: readonly {key: ResourceKey; label: string; description: string}[] = [
  {key:'imageGeneration',label:'Image generation & editing',description:'Create and edit images using an available image model.'},
  {key:'imageAnalysis',label:'Image analysis',description:'Let vision-capable chat models view attached images.'},
  {key:'documentAnalysis',label:'Document analysis',description:'Read and cite text extracted from your uploaded documents.'},
  {key:'memoryRecall',label:'Memory recall',description:'Use relevant saved memories when memory recall is also enabled.'},
  {key:'projectResources',label:'Project context',description:'Use instructions and relevant files from the current project.'},
  {key:'artifactsEnabled',label:'Artifacts',description:'Create downloadable files and revise them in the canvas.'},
  {key:'skillsEnabled',label:'Skills',description:'Use your saved skills when you invoke them with a slash command.'},
]

type Props = {settings: Preferences; busy: boolean; notice: string; changeWeb: (key:'webSearch'|'webRead', enabled:boolean)=>void; changeResource: (key:ResourceKey, enabled:boolean)=>void}
export default function ResourceSettings({settings,busy,notice,changeWeb,changeResource}:Props) {
  const row = (label:string, description:string, checked:boolean, change:(enabled:boolean)=>void) => <label className="fc-setting-line fc-resource-line" key={label}>
    <span><strong>{label}</strong><small>{description}</small></span>
    <input type="checkbox" aria-label={label} checked={checked} disabled={busy} onChange={event=>change(event.target.checked)}/>
  </label>
  return <>
    <div className="fc-settings-group"><h2>Web access</h2><p>Fathom can use enabled tools automatically when needed. Private documents, skills, project context and recalled memories stay out of public web requests.</p>
      {row('Web search','Search for current information and cite real sources.',settings.webSearch!==false,value=>changeWeb('webSearch',value))}
      {row('Read public pages','Read public web pages when answering questions.',settings.webRead!==false,value=>changeWeb('webRead',value))}
    </div>
    <div className="fc-settings-group"><h2>Tools & resources</h2><p>All available permissions start enabled. Actual availability depends on the selected model and configured services. Turning access off does not delete your saved content.</p>
      {resourceControls.map(({key,label,description})=>row(label,description,settings[key]!==false,value=>changeResource(key,value)))}
      {notice&&<p role="status">{notice}</p>}
    </div>
  </>
}
