import { localDate } from './replies'
import type { Replies } from './replies'
import { dayAt, statsOf } from './stats'
import type { Stats } from './stats'

export const TABS = ['Overview', 'Models'] as const
export const RANGES = [
  { label: 'All time', days: undefined },
  { label: 'Last 7 days', days: 7 },
  { label: 'Last 30 days', days: 30 },
] as const

export type View = { tab: number; range: number }
export type Span = { text: string; tone?: 'accent' | 'dim' }
export type Line = Span[]

const LEVELS = ['·', '░', '▒', '▓', '█']
const DAYS = ['   ', 'Mon', '   ', 'Wed', '   ', 'Fri', '   ']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const COLUMN = 32

const dim = (text: string): Span => ({ text, tone: 'dim' })
const accent = (text: string): Span => ({ text, tone: 'accent' })

const short = (count: number): string => {
  if (count >= 1e9) return `${(count / 1e9).toFixed(1)}b`
  if (count >= 1e6) return `${(count / 1e6).toFixed(1)}m`
  if (count >= 1e3) return `${(count / 1e3).toFixed(1)}k`

  return String(count)
}

const spell = (day: string): string => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8))}`

const lasting = (minutes: number): string => {
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)

  return [days && `${days}d`, hours && `${hours}h`, `${Math.round(minutes % 60)}m`]
    .filter(Boolean)
    .join(' ')
}

const many = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`

// "claude-opus-5-5-20260101" reads "Opus 5.5"
export const nameOf = (model: string): string => {
  const [, family, version] = /^claude-([a-z]+)-(\d{1,2}(?:-\d{1,2})?)(?!\d)/.exec(model) ?? []

  return family && version
    ? `${family[0]!.toUpperCase()}${family.slice(1)} ${version.replace('-', '.')}`
    : model
}

const calendarOf = (byDay: Map<string, number>, today: Date, columns: number): Line[] => {
  const weeks = Math.max(4, Math.min(53, columns - 4))
  const start = dayAt(today, -today.getDay() - (weeks - 1) * 7)
  const active = [...byDay.values()]
  const levelOf = (total: number): number =>
    total === 0 ? 0 : 1 + Math.floor((active.filter(other => other < total).length / active.length) * 4)

  let months = ''
  for (let week = 0; week + 3 <= weeks; week++) {
    const month = dayAt(start, week * 7).getMonth()
    const isNew = week === 0 || month !== dayAt(start, week * 7 - 7).getMonth()
    // A month with only a week or two left gives its place to the next one
    const isCut = week === 0 && month !== dayAt(start, 21).getMonth()
    if (isNew && !isCut) months = `${months.padEnd(week)}${MONTHS[month]} `
  }

  return [
    [dim(`    ${months.trimEnd()}`)],
    ...DAYS.map((name, day): Line => {
      const row: Line = [dim(`${name} `)]
      for (let week = 0; week < weeks; week++) {
        const date = dayAt(start, week * 7 + day)
        if (date > dayAt(today, 0)) break
        const level = levelOf(byDay.get(localDate(date)) ?? 0)
        const tone = level === 0 ? 'dim' : 'accent'
        const last = row.at(-1)!
        if (week > 0 && last.tone === tone) last.text += LEVELS[level]
        else row.push({ text: LEVELS[level]!, tone })
      }

      return row
    }),
    [],
    [dim('    Less '), accent(LEVELS.slice(1).join(' ')), dim(' More')],
  ]
}

// Only the count stands out in "5/10" and "3 days"
const valueOf = (text: string): Span[] => {
  const [, count, rest] = /^(\d+)(\/\d+| days?)$/.exec(text) ?? []

  return count && rest ? [accent(count), { text: rest }] : [accent(text)]
}

const pair = (left: [string, string], right: [string, string], columns: number): Line[] => {
  const width = left[0].length + left[1].length + 2
  const first: Line = [{ text: `${left[0]}: ` }, ...valueOf(left[1])]
  const second: Line = [{ text: `${right[0]}: ` }, ...valueOf(right[1])]

  return columns < COLUMN * 2
    ? [first, second]
    : [[...first, { text: ' '.repeat(Math.max(2, COLUMN - width)) }, ...second]]
}

const overviewOf = (stats: Stats, columns: number): Line[] => {
  const [input, output, cacheRead, cacheWrite] = stats.counts

  return [
    ...pair(
      ['Favorite model', nameOf(stats.models[0]!.model)],
      ['Total tokens', short(stats.total)],
      columns,
    ),
    [],
    ...pair(['Sessions', String(stats.sessions)], ['Longest session', lasting(stats.longestSession)], columns),
    ...pair(
      ['Active days', `${stats.byDay.size}/${stats.spanDays}`],
      ['Longest streak', many(stats.longestStreak, 'day')],
      columns,
    ),
    ...pair(
      ['Most active day', spell(stats.busiestDay)],
      ['Current streak', many(stats.currentStreak, 'day')],
      columns,
    ),
    [
      dim(
        `Input ${short(input)} · Output ${short(output)} · Cache read ${short(cacheRead)} · Cache write ${short(cacheWrite)}`,
      ),
    ],
  ]
}

const modelsOf = (stats: Stats): Line[] =>
  stats.models.flatMap(({ model, counts, total }, at): Line[] => [
    ...(at > 0 ? [[]] : []),
    [
      accent('● '),
      { text: nameOf(model) },
      dim(` (${((total / Math.max(1, stats.total)) * 100).toFixed(1)}%)  `),
      accent(short(total)),
    ],
    [
      dim(
        `  In: ${short(counts[0])} · Out: ${short(counts[1])} · Cache read: ${short(counts[2])} · Cache write: ${short(counts[3])}`,
      ),
    ],
  ])

// The chart, which stays the same on every tab and for every period
export const chartOf = (all: Replies[], today: Date, columns: number): Line[] =>
  calendarOf(statsOf(all, today)?.byDay ?? new Map(), today, columns)

export const bodyOf = (all: Replies[], view: View, today: Date, columns: number): Line[] => {
  const stats = statsOf(all, today, RANGES[view.range]!.days)
  if (!stats) {
    return [[dim(all.length === 0 ? 'No usage saved yet. It is saved after each reply.' : 'No usage in this period.')]]
  }

  return view.tab === 0 ? overviewOf(stats, columns) : modelsOf(stats)
}

// The view a key turns to, if it turns to one
export const turnedBy = ({ tab, range }: View, key: string): View | undefined => {
  if (key === 'left') return { tab: (tab + TABS.length - 1) % TABS.length, range }
  if (key === 'right') return { tab: (tab + 1) % TABS.length, range }
  if (key === 'r') return { tab, range: (range + 1) % RANGES.length }

  return undefined
}

// `/usage-history models 7d` picks where to start
export const viewOf = (args: string): View => ({
  tab: /\bmodels?\b/i.test(args) ? 1 : 0,
  range: /\b7/.test(args) ? 1 : /\b30/.test(args) ? 2 : 0,
})

export const textOf = (all: Replies[], view: View, today: Date, columns: number): string =>
  [
    [{ text: `${TABS[view.tab]} · ${RANGES[view.range]!.label}` }],
    [],
    ...chartOf(all, today, columns),
    [],
    ...bodyOf(all, view, today, columns),
  ]
    .map(line => line.map(span => span.text).join('').trimEnd())
    .join('\n')
