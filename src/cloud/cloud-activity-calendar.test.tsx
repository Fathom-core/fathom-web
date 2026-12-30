// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest'
import {cleanup, fireEvent, render, screen, within} from '@testing-library/react'
import {CloudActivityCalendar, activityIntensity, getActivityDays,localDayKey,readCloudActivity,recordCloudActivity,saveCloudActivity} from './CloudActivityCalendar'

beforeEach(()=>localStorage.clear())
afterEach(cleanup)

it('creates 365 distinct local calendar days across DST and year boundaries',()=>{
  const days=getActivityDays(new Date(2026,0,29,1,30))
  expect(days.length).toBe(365)
  expect(new Set(days.map(localDayKey)).size).toBe(365)
  expect(localDayKey(days[0])).toBe('2025-01-30')
  expect(localDayKey(days[364])).toBe('2026-01-29')
  expect(getActivityDays(new Date(2024,2,1)).map(localDayKey)).toContain('2024-02-29')
})

it('records only valid bounded local daily counts, does not fake or retain future/stale entries',()=>{
  const date=new Date(2026,0,29)
  let counts=recordCloudActivity({'2024-01-01':12,'2026-01-30':2,'2026-01-28':-3},date)
  counts=recordCloudActivity(counts,date)
  expect(counts).toEqual({'2026-01-29':2})
  saveCloudActivity(counts,date)
  expect(readCloudActivity(date)).toEqual(counts)
  expect(activityIntensity(0)).toBe(0)
  expect(activityIntensity(10)).toBe(4)
})

it('displays real activity counts, and hover/keyboard indicate the exact day',()=>{
  render(<CloudActivityCalendar now={new Date(2026,0,29)} counts={{'2026-01-29':3}}/>)
  const section=screen.getByRole('region',{name:'Workspace activity'})
  expect(within(section).getAllByRole('button')).toHaveLength(365)
  expect(within(section).getByText('3')).toBeTruthy()
  const today=within(section).getByRole('button',{name:/Jan 29, 2026: 3 activities/})
  expect(today.classList.contains('cwa-level-2')).toBe(true)
  const yesterday=within(section).getByRole('button',{name:/Jan 28, 2026: No activity/})
  fireEvent.mouseEnter(yesterday)
  expect(within(section).getByRole('status').textContent).toContain('Jan 28, 2026: No activity')
  fireEvent.mouseLeave(yesterday)
  today.focus()
  fireEvent.keyDown(today,{key:'ArrowUp'})
  expect(document.activeElement).toBe(yesterday)
})

it('shows honest zero state with no historic activity',()=>{
  render(<CloudActivityCalendar now={new Date(2026,0,29)} counts={{}}/>)
  expect(screen.getByText('0')).toBeTruthy()
  expect(screen.getAllByRole('button',{name:/No activity/})).toHaveLength(365)
})
