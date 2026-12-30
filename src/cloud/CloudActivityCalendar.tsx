import { useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import './cloud-activity-calendar.css'

export type CloudActivityCounts = Record<string, number>
const storageKey = 'fathom-cloud-activity-v1'
const DAY_COUNT = 365
const weekdayNames = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'short' })
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

export function localDayKey(date: Date) {
  return `${String(date.getFullYear()).padStart(4,'0')}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`
}
function noon(date: Date) {
  const copy = new Date(date.getTime())
  copy.setHours(12,0,0,0)
  return copy
}
export function getActivityDays(now: Date = new Date()) {
  const cursor = noon(now)
  cursor.setDate(cursor.getDate() - DAY_COUNT + 1)
  const days: Date[] = []
  for (let index=0; index<DAY_COUNT; index++) {
    days.push(new Date(cursor.getTime()))
    cursor.setDate(cursor.getDate()+1)
  }
  return days
}
function sanitizeCounts(value: unknown, now: Date): CloudActivityCounts {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const validDays = new Set(getActivityDays(now).map(localDayKey))
  return Object.fromEntries(Object.entries(value).filter(([day,count]) =>
    validDays.has(day) && typeof count === 'number' && Number.isSafeInteger(count) && count>0
  )) as CloudActivityCounts
}
export function readCloudActivity(now: Date = new Date()): CloudActivityCounts {
  try { return sanitizeCounts(JSON.parse(localStorage.getItem(storageKey) || '{}'),now) }
  catch { return {} }
}
export function saveCloudActivity(counts: CloudActivityCounts, now: Date = new Date()) {
  try { localStorage.setItem(storageKey,JSON.stringify(sanitizeCounts(counts,now))) }
  catch { /* Local storage can be disabled or full. */ }
}
export function recordCloudActivity(previous: CloudActivityCounts, date: Date = new Date()): CloudActivityCounts {
  const counts = sanitizeCounts(previous,date)
  const key = localDayKey(date)
  counts[key] = Math.min(Number.MAX_SAFE_INTEGER,(counts[key] || 0)+1)
  return counts
}
export const activityIntensity = (count:number) => count===0?0:count<3?1:count<6?2:count<10?3:4
const describe = (count:number) => count===0?'No activity':`${count} ${count===1?'activity':'activities'}`

export function CloudActivityCalendar({ counts, now = new Date() }: {counts:CloudActivityCounts;now?:Date}) {
  const days = getActivityDays(now)
  const leading = days[0].getDay()
  const weeks = Math.ceil((leading+days.length)/7)
  const [selected,setSelected] = useState(DAY_COUNT-1)
  const [hovered,setHovered] = useState<number|null>(null)
  const buttons = useRef<Array<HTMLButtonElement|null>>([])
  const total = days.reduce((sum,day)=>sum+(counts[localDayKey(day)]||0),0)
  const current = days[hovered ?? selected]
  const currentCount = counts[localDayKey(current)]||0
  const monthLabels = days.flatMap((day,index) => {
    if(index!==0 && day.getDate()!==1)return []
    const week = Math.floor((index+leading)/7)
    return [{ week, label: monthFormat.format(day) }]
  }).filter((month,index,all)=>index===0 || month.week>all[index-1].week+1)
  function onKey(event:KeyboardEvent<HTMLButtonElement>,index:number) {
    const delta:Record<string,number>={ArrowLeft:-7,ArrowRight:7,ArrowUp:-1,ArrowDown:1}
    if(!(event.key in delta)&&event.key!=='Home'&&event.key!=='End')return
    event.preventDefault()
    const next=event.key==='Home'?0:event.key==='End'?DAY_COUNT-1:Math.min(DAY_COUNT-1,Math.max(0,index+delta[event.key]))
    setSelected(next)
    setHovered(null)
    buttons.current[next]?.focus()
  }
  return <section className="cwa-calendar" aria-label="Workspace activity">
    <div className="cwa-header">
      <div>
        <h2>Activity</h2>
        <p>Your Cloud workspace activity over the last 365 days.</p>
      </div>
      <div className="cwa-total"><strong>{total.toLocaleString()}</strong><span>{total===1?'activity':'activities'} · This device</span></div>
    </div>
    <div className="cwa-scroll" aria-label="Activity calendar, scroll horizontally on smaller screens">
      <div className="cwa-chart" style={{'--cwa-weeks':weeks} as React.CSSProperties}>
        <div className="cwa-months" aria-hidden="true">{monthLabels.map(month=><span key={month.week} style={{gridColumn:month.week+1}}>{month.label}</span>)}</div>
        <div className="cwa-weekdays" aria-hidden="true">{weekdayNames.map((name,index)=><span key={name}>{index%2===1?name.slice(0,3):''}</span>)}</div>
        <div className="cwa-grid" role="group" aria-label="Daily activity, use arrow keys to move between days">
          {days.map((day,index)=>{
            const dateLabel=dateFormat.format(day)
            const count=counts[localDayKey(day)]||0
            const label=`${dateLabel}: ${describe(count)}`
            return <button key={localDayKey(day)} type="button" ref={element=>{buttons.current[index]=element}}
              className={`cwa-day cwa-level-${activityIntensity(count)}`}
              style={{gridColumn:Math.floor((index+leading)/7)+1,gridRow:(index+leading)%7+1}}
              aria-label={label} title={label} tabIndex={selected===index?0:-1}
              onFocus={()=>setSelected(index)} onMouseEnter={()=>setHovered(index)} onMouseLeave={()=>setHovered(null)}
              onKeyDown={event=>onKey(event,index)} onClick={()=>setSelected(index)}/>
          })}
        </div>
      </div>
    </div>
    <div className="cwa-footer">
      <span className="cwa-detail" role="status">{dateFormat.format(current)}: {describe(currentCount)}</span>
      <div className="cwa-legend" aria-label="Activity intensity, from less to more">
        <span>Less</span>{[0,1,2,3,4].map(level=><i className={`cwa-level-${level}`} key={level} aria-hidden="true"/>)}<span>More</span>
      </div>
    </div>
  </section>
}
