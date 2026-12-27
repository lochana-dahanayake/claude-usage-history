import type { On } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Replies } from '../hooks/replies'
import { chartOf, nameOf, textOf, turnedBy, viewOf } from '../hooks/screen'
import { statsOf } from '../hooks/stats'
import { diskOf } from './fixtures/disk'

const TODAY = new Date(2026, 11, 27, 12)
const SAVED = '/home/me/claude-usage-history'

const HISTORY: Replies[] = [
  {
    a1: ['2026-10-01T10:00', 'claude-sonnet-5-5', 1000, 0, 0, 0],
  },
  {
    b1: ['2026-12-10T10:00', 'claude-opus-5-5', 100, 0, 0, 0],
    b2: ['2026-12-11T11:30', 'claude-opus-5-5', 100, 0, 0, 0],
    b3: ['2026-12-12T12:00', 'claude-opus-5-5', 100, 0, 0, 0],
  },
  {
    // Copied from the session above when it was forked
    b3: ['2026-12-12T12:00', 'claude-opus-5-5', 100, 0, 0, 0],
    c1: ['2026-12-26T09:00', 'claude-haiku-5-5', 1, 2, 3, 4],
    c2: ['2026-12-27T09:45', 'claude-haiku-5-5', 5, 0, 0, 0],
  },
]

describe('the numbers', () => {
  test('for all time', () => {
    expect(statsOf(HISTORY, TODAY)).toMatchObject({
      total: 1315,
      sessions: 3,
      spanDays: 88,
      firstDay: '2026-10-01',
      busiestDay: '2026-10-01',
      longestStreak: 3,
      currentStreak: 2,
      longestSession: 15 * 1440 - 135,
    })
  })

  test('for the last 7 days, today included', () => {
    expect(statsOf(HISTORY, TODAY, 7)).toMatchObject({
      total: 15,
      sessions: 1,
      spanDays: 7,
      counts: [6, 2, 3, 4],
      longestSession: 1485,
    })
    expect(statsOf(HISTORY, new Date(2027, 0, 1, 1), 7)?.total).toBe(15)
    expect(statsOf(HISTORY, new Date(2027, 0, 2, 1), 7)?.total).toBe(5)
  })

  test('for the last 30 days, by model', () => {
    const { models } = statsOf(HISTORY, TODAY, 30)!

    expect(models.map(({ model, total }) => [model, total])).toEqual([
      ['claude-opus-5-5', 300],
      ['claude-haiku-5-5', 15],
    ])
  })

  test('a streak stands until a whole day is missed', () => {
    expect(statsOf(HISTORY, new Date(2026, 11, 28, 8))?.currentStreak).toBe(2)
    expect(statsOf(HISTORY, new Date(2026, 11, 29, 8))?.currentStreak).toBe(0)
  })

  test('model names read as people say them', () => {
    expect(nameOf('claude-opus-5-5')).toBe('Opus 5.5')
    expect(nameOf('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
    expect(nameOf('claude-sonnet-4-20250514')).toBe('Sonnet 4')
    expect(nameOf('someone-elses-model')).toBe('someone-elses-model')
  })
})

describe('the text', () => {
  test('starts where the command says', () => {
    expect(viewOf('')).toEqual({ tab: 0, range: 0 })
    expect(viewOf('models 7d')).toEqual({ tab: 1, range: 1 })
    expect(viewOf('30')).toEqual({ tab: 0, range: 2 })
  })

  test('turns with the arrow keys and r, and leaves other keys alone', () => {
    expect(turnedBy({ tab: 0, range: 0 }, 'right')).toEqual({ tab: 1, range: 0 })
    expect(turnedBy({ tab: 0, range: 1 }, 'left')).toEqual({ tab: 1, range: 1 })
    expect(turnedBy({ tab: 1, range: 2 }, 'right')).toEqual({ tab: 0, range: 2 })
    expect(turnedBy({ tab: 1, range: 2 }, 'r')).toEqual({ tab: 1, range: 0 })
    expect(turnedBy({ tab: 0, range: 0 }, 'down')).toBeUndefined()
  })

  test('fits every width it is given', () => {
    for (const tab of [0, 1]) {
      for (const range of [0, 1, 2]) {
        for (const columns of [70, 80, 120, 200]) {
          const widest = Math.max(
            ...textOf(HISTORY, { tab, range }, TODAY, columns).split('\n').map(line => line.length),
          )
          expect(widest).toBeLessThanOrEqual(columns)
        }
      }
    }
  })

  test('shows the same chart on every tab and for every period', () => {
    const chart = chartOf(HISTORY, TODAY, 80)
      .map(line => line.map(span => span.text).join('').trimEnd())
      .join('\n')
    expect(chart).toContain('█')
    for (const tab of [0, 1]) {
      for (const range of [0, 1, 2]) {
        expect(textOf(HISTORY, { tab, range }, TODAY, 80)).toContain(chart)
      }
    }
  })

  test('says when a period is empty', () => {
    expect(textOf([HISTORY[0]!], { tab: 0, range: 1 }, TODAY, 80)).toContain('No usage in this period')
  })
})

describe('the panel', () => {
  const PANE = {
    plugin: 'usage-history',
    component: 'Pane',
    requestId: 'usage-history',
    props: {
      title: 'Usage history',
      isFocused: true,
      bodyColumns: 90,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 40 },
      view: {},
    },
  } as const

  const begin = (on: On) => {
    const opened: unknown[] = []
    mock.env(on, { HOME: '/home/me' })
    mock.store(on)
    mock.clock(on, { now: TODAY.getTime() })
    on('session.id', () => ({ value: 'zzz' }))
    on('session.start', ($, e) => ({ cwd: e.cwd }))
    on('command.register', ($, e) => ({ value: { command: e.name } }))
    on('ui.open', ($, e) => {
      opened.push(e)

      return { value: { isPlaced: true as const } }
    })
    diskOf(on, Object.fromEntries(HISTORY.map((one, at) => [`${SAVED}/${at}.json`, JSON.stringify(one)])))

    return opened
  }
  const command = {
    command: 'usage-history',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 120 },
  } as const

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    test(`switches tab and period on ${surface}`, async ($, on) => {
      const opened = begin(on)
      await $.session.start({ cwd: '/work', surface, isInteractive: true })
      const answer = await $.command.run(command)
      expect(answer.text).toBeUndefined()
      expect(answer.isTextDisplayOnly).toBe(true)
      expect(opened).toMatchObject([{ placement: 'full', focus: true, closeOnEscape: true }])

      const ui = await $.ui.mount({ ...PANE, surface })
      const shows = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
      expect(await shows(/Total tokens: 1\.3k/)).toBe(true)

      await ui.press({ key: 'Last 7 days' })
      expect(await shows(/Total tokens: 15/)).toBe(true)

      await ui.press({ key: 'Models' })
      expect(await shows(/Haiku 5\.5/)).toBe(true)
      expect(await shows(/Opus 5\.5/)).toBe(false)

      await ui.press({ key: 'Last 30 days' })
      expect(await shows(/Opus 5\.5/)).toBe(true)
      await ui.unmount()
    })
  }

  test('answers the keys in a full window', async ($, on) => {
    begin(on)
    await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
    await $.command.run(command)
    const props = { ...PANE.props, placement: 'full' } as const
    const ui = await $.ui.mount({ ...PANE, props, surface: 'terminal' })
    const shows = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined

    await ui.key({ key: 'right', in: 'keys' })
    expect(await shows(/Sonnet 5\.5/)).toBe(true)
    await ui.key({ key: 'left', in: 'keys' })
    expect(await shows(/Total tokens: 1\.3k/)).toBe(true)
    await ui.key({ key: 'r', in: 'keys' })
    expect(await shows(/Total tokens: 15/)).toBe(true)
    await ui.key({ key: 'x', in: 'keys' })
    expect(await shows(/Total tokens: 15/)).toBe(true)
    await ui.unmount()
  })
})
