import { addReply, localDate } from './replies'
import type { Replies } from './replies'

export type Counts = [input: number, output: number, cacheRead: number, cacheWrite: number]

export type Stats = {
  counts: Counts
  total: number
  models: { model: string; counts: Counts; total: number }[]
  byDay: Map<string, number>
  firstDay: string
  sessions: number
  spanDays: number
  longestSession: number
  longestStreak: number
  currentStreak: number
  busiestDay: string
}

export const sumOf = (counts: Counts): number => counts[0] + counts[1] + counts[2] + counts[3]

// Noon, so that adding days never slips over a clock change
export const dayAt = (date: Date, plus: number): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + plus, 12)

const dayOf = (text: string): Date => new Date(`${text.slice(0, 10)}T12:00`)

const daysBetween = (from: Date, to: Date): number =>
  Math.round((to.getTime() - from.getTime()) / 86_400_000)

// The numbers for the last `days` days, today included, or for all time.
export const statsOf = (all: Replies[], today: Date, days?: number): Stats | undefined => {
  const from = days === undefined ? '' : localDate(dayAt(today, 1 - days))
  const replies: Replies = {}
  let sessions = 0
  let longestSession = 0

  for (const session of all) {
    const inRange = Object.entries(session).filter(([, [time]]) => time >= from)
    if (inRange.length === 0) continue
    sessions++
    const times = inRange.map(([, [time]]) => time).sort()
    const minutes = (Date.parse(times.at(-1)!) - Date.parse(times[0]!)) / 60_000
    longestSession = Math.max(longestSession, minutes)
    for (const [id, reply] of inRange) addReply(replies, id, reply)
  }
  if (sessions === 0) return undefined

  const counts: Counts = [0, 0, 0, 0]
  const byDay = new Map<string, number>()
  const byModel = new Map<string, Counts>()
  for (const [time, model, ...reply] of Object.values(replies)) {
    const ofModel = byModel.get(model) ?? [0, 0, 0, 0]
    byModel.set(model, ofModel)
    for (const at of [0, 1, 2, 3] as const) {
      counts[at] += reply[at]
      ofModel[at] += reply[at]
    }
    const day = time.slice(0, 10)
    byDay.set(day, (byDay.get(day) ?? 0) + sumOf(reply))
  }

  const active = [...byDay.keys()].sort()
  let longestStreak = 0
  let streak = 0
  active.forEach((day, at) => {
    const isNext = at > 0 && daysBetween(dayOf(active[at - 1]!), dayOf(day)) === 1
    streak = isNext ? streak + 1 : 1
    longestStreak = Math.max(longestStreak, streak)
  })
  // Today may not have started yet, so a streak up to yesterday still stands
  const isCurrent = daysBetween(dayOf(active.at(-1)!), dayAt(today, 0)) <= 1

  return {
    counts,
    total: sumOf(counts),
    models: [...byModel]
      .map(([model, ofModel]) => ({ model, counts: ofModel, total: sumOf(ofModel) }))
      .sort((a, b) => b.total - a.total),
    byDay,
    firstDay: active[0]!,
    sessions,
    spanDays: days ?? daysBetween(dayOf(active[0]!), dayAt(today, 0)) + 1,
    longestSession,
    longestStreak,
    currentStreak: isCurrent ? streak : 0,
    busiestDay: [...byDay].sort((a, b) => b[1] - a[1])[0]![0],
  }
}
