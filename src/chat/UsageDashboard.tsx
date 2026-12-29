import { useState } from 'react'
import { BarChart3, RefreshCw } from 'lucide-react'
import { providers } from '../../shared/providers.mjs'

const metrics = {chats:'Chat requests',images:'Images generated',input:'Input tokens',output:'Output tokens'}
type Metric = keyof typeof metrics
type Counts = Record<Metric,string|null> & {chats:string;images:string;inputReports:string; outputReports:string}
export type Activity = {
  days:number; today:string; totals:Counts
  daily:(Counts & {day:string})[]
  models:(Counts & {model:string; provider:string; source:'fathom'|'personal'})[]
}

const number = new Intl.NumberFormat()
const compact = new Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:1})
const date = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',timeZone:'UTC'})
function value(row:Counts|undefined,key:Metric) {
  if (!row) return key==='input'||key==='output' ? null : '0'
  return row[key]
}
function label(row:Counts|undefined,key:Metric) {
  const count = value(row,key)
  if (count == null) return 'Not reported'
  const partial = row && (key==='input'||key==='output') &&
    BigInt(row[key==='input'?'inputReports':'outputReports']) < BigInt(row.chats)+BigInt(row.images)
  return number.format(BigInt(count)) + (partial?' (partial)':'')
}

function Chart({activity,metric}:{activity:Activity;metric:Metric}) {
  const {days,today,daily}=activity
  const [selected,select]=useState(days-1)
  const byDay=new Map(daily.map(row=>[row.day,row]))
  const series=Array.from({length:days},(_,i)=>{
    const day=new Date(Date.parse(today)+(i-days+1)*86400000)
    const row=byDay.get(day.toISOString().slice(0,10))
    return {day:date.format(day), row, count:value(row,metric)}
  })
  const max=Math.max(1,...series.map(item=>Number(item.count)))
  const point=series[selected]
  const readout=point.day+' · '+(!point.row?'No activity':label(point.row,metric))
  if(activity.totals[metric]==null) return <p className="fu-message">No {metrics[metric].toLowerCase()} reported in this period.</p>
  return <figure className="fu-chart" aria-label={metrics[metric]+' by day'}>
    <figcaption><span>{metrics[metric]} · UTC</span><strong>{readout}</strong></figcaption>
    <div className="fu-plot">
      <span className="fu-axis" aria-hidden="true"><span>{compact.format(max)}</span><span>0</span></span>
      <div className="fu-series">
        {series.map((item,i)=><span key={i} aria-hidden="true" className={i===selected?'fu-current':''}>
          {item.count!==null && Number(item.count)>0 && <i style={{height:(Number(item.count)/max*100)+'%'}}/>}
          {item.row && item.count===null && <b/>}
        </span>)}
        <input type="range" aria-label={'Explore daily '+metrics[metric].toLowerCase()} min={0} max={days-1}
          value={selected} aria-valuetext={readout} onChange={e=>select(e.target.valueAsNumber)}
          onPointerMove={e=>{
            if(e.pointerType!=='mouse') return
            const rect=e.currentTarget.getBoundingClientRect()
            select(Math.max(0,Math.min(days-1,Math.floor((e.clientX-rect.left)*days/rect.width))))
          }}/>
      </div>
    </div>
    <div className="fu-dates" aria-hidden="true">{[0,Math.floor(days/2),days-1].map(i=><span key={i}>{series[i].day}</span>)}</div>
  </figure>
}

export function UsageDashboard({activity,days,onDays,reload,error,signedIn}:{
  activity?:Activity;days:number;onDays:(days:number)=>void;reload:()=>void;error:boolean;signedIn:boolean
}) {
  const [metric,setMetric]=useState<Metric>('chats')
  const rows=activity?.models
  return <section className="fc-settings-group fu-dashboard" aria-label="Account usage">
    <header><h2>Usage</h2>
      <div className="fu-filters" role="group" aria-label="Activity period">
        {[7,30,90].map(n=><button key={n} aria-pressed={days===n} aria-label={n+' days'} onClick={()=>onDays(n)}>{n}D</button>)}
      </div>
      <button type="button" title="Refresh usage" aria-label="Refresh usage" className="fu-refresh" onClick={reload}><RefreshCw size={16}/></button>
    </header>
    {!signedIn ? <p>Sign in to see your activity.</p> : error ? <p role="alert">Usage unavailable. <button onClick={reload}>Try again</button></p>
      : !activity ? <p className="fu-message" role="status">Loading usage…</p> : !rows?.length ?
      <div className="fu-message"><BarChart3 size={24}/><strong>No activity in the last {days} days</strong><span>Chat requests and generated images will appear here.</span></div>
      : <>
        <div className="fu-metrics" role="group" aria-label="Chart metric">
          {(Object.keys(metrics) as Metric[]).map(key=>{
            const count=activity.totals[key], description=label(activity.totals,key)
            return <button key={key} aria-pressed={key===metric} onClick={()=>setMetric(key)} title={description}
              aria-label={metrics[key]+', '+description}>
              <span>{metrics[key]}</span>
              <strong>{count==null?'—':count.length>6?compact.format(BigInt(count)):number.format(BigInt(count))}</strong>
              {description.endsWith('(partial)') && <small>Partial</small>}
            </button>
          })}
        </div>
        <Chart key={days} activity={activity} metric={metric}/>
        <details className="fu-breakdown"><summary>By model and provider</summary>
          {(['fathom','personal'] as const).map(source=>{
            const group=rows.filter(m=>m.source===source)
            if (!group.length) return null
            return <section key={source}><h3>{source==='fathom'?'Fathom models':'Personal API keys'}</h3>
              {group.map(row=><div key={JSON.stringify([row.provider,row.model])}>
                <strong>{row.model}</strong> · {row.provider==='modal'?'Modal':row.provider==='cloudflare'?'Cloudflare':providers[row.provider]||row.provider}
                <dl>{(Object.keys(metrics) as Metric[]).map(key=><div key={key}><dt>{metrics[key]}</dt><dd>{label(row,key)}</dd></div>)}</dl>
              </div>)}
            </section>
          })}
        </details>
        <p className="fu-note">Each accepted chat request counts, including tool rounds. Tokens reflect provider reports only. Partial counts exclude missing reports.</p>
      </>}
  </section>
}
