import type { On } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import { diskOf } from './fixtures/disk'

const NOW = new Date(2026, 11, 27, 12).getTime()
const LOGS = '/home/me/.claude/projects/-work'
const SAVED = '/home/me/claude-usage-history'

type Counts = [input: number, output: number, cacheRead: number, cacheWrite: number]

const line = (id: string, [input, output, read, write]: Counts, model = 'claude-opus-5-5'): string =>
  `${JSON.stringify({
    type: 'assistant',
    timestamp: '2026-12-26T12:00:00.000Z',
    message: {
      id,
      model,
      content: 'secret ✓ words',
      usage: {
        input_tokens: input,
        output_tokens: output,
        cache_read_input_tokens: read,
        cache_creation_input_tokens: write,
      },
    },
  })}\n`

const begin = (on: On, files: Record<string, string>, session = 'aaa') => {
  const commands: { name: string }[] = []
  mock.env(on, { HOME: '/home/me' })
  mock.store(on)
  const clock = mock.clock(on, { now: NOW })
  on('session.id', () => ({ value: session }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.end', ($, e) => ({ sessionId: e.sessionId }))
  on('command.register', ($, e) => {
    commands.push(e)

    return { value: { command: e.name } }
  })

  return { clock, commands, disk: diskOf(on, files) }
}

const run = async ($: Engine, columns = 80) => {
  const answer = await $.command.run({
    command: 'usage-history',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns },
  })

  return { ...answer, text: answer.text ?? '' }
}

describe('usage-history', () => {
  test('its answer is for the person only and leaves the model nothing', async ($, on) => {
    begin(on, { [`${LOGS}/aaa.jsonl`]: line('m1', [1, 2, 3, 4]) })
    const answer = await run($)

    expect(answer.isTextDisplayOnly).toBe(true)
    expect(answer.context).toBeUndefined()
  })

  test('a reply on several lines counts once, at its highest', async ($, on) => {
    const { disk } = begin(on, {
      [`${LOGS}/aaa.jsonl`]:
        line('m1', [5, 1, 100, 10]) + line('m1', [5, 50, 100, 10]) + line('m1', [5, 50, 100, 10]),
    })
    expect((await run($)).text).toMatch(/Total tokens: 165$/m)
    expect(JSON.parse(disk.text(`${SAVED}/aaa.json`)).m1.slice(1)).toEqual([
      'claude-opus-5-5', 5, 50, 100, 10,
    ])
  })

  test('nothing but IDs, dates, models and counts is saved', async ($, on) => {
    const { disk } = begin(on, { [`${LOGS}/aaa.jsonl`]: line('m1', [1, 2, 3, 4]) })
    await run($)
    const saved = disk.paths().filter(path => path.startsWith(SAVED))

    expect(saved).toEqual([`${SAVED}/aaa.json`])
    expect(disk.text(saved[0]!)).toMatch(
      /^\{"m1":\["2026-12-2[5-7]T\d\d:\d\d","claude-opus-5-5",1,2,3,4\]\}$/,
    )
  })

  test('odd lines are skipped', async ($, on) => {
    begin(on, {
      [`${LOGS}/aaa.jsonl`]:
        '{"type":"user","message":{"content":"the \\"usage\\" word"}}\n' +
        '["usage"]\n"usage"\nnull "usage"\n{"type":"assistant","message":{"usage":null}}\n' +
        line('s1', [9, 9, 9, 9], '<synthetic>') +
        line('m1', [1, 1, 1, 1]),
    })
    expect((await run($)).text).toMatch(/Total tokens: 4$/m)
  })

  test('subagents count, nested ones too', async ($, on) => {
    begin(on, {
      [`${LOGS}/aaa.jsonl`]: line('m1', [1, 0, 0, 0]),
      [`${LOGS}/aaa/subagents/agent-1.jsonl`]: line('m2', [10, 0, 0, 0]),
      [`${LOGS}/aaa/subagents/workflows/wf_1/agent-2.jsonl`]: line('m3', [100, 0, 0, 0]),
    })
    expect((await run($)).text).toMatch(/Total tokens: 111$/m)
  })

  test("a fork and another computer's copy don't count twice", async ($, on) => {
    begin(on, {
      [`${LOGS}/aaa.jsonl`]: line('m1', [1, 0, 0, 0]),
      [`${LOGS}/bbb.jsonl`]: line('m1', [1, 0, 0, 0]) + line('m2', [10, 0, 0, 0]),
      [`${SAVED}/other-pc.json`]: '{"m2":["2026-12-01T09:00","x",10,0,0,0],"m9":["2026-12-01T09:00","x",500,0,0,0]}',
    })
    const { text } = await run($)

    expect(text).toMatch(/Total tokens: 511$/m)
    expect(text).toContain('Active days: 2/27')
  })

  test('only new lines are read, and a half-written one waits', async ($, on) => {
    const { disk } = begin(on, { [`${LOGS}/aaa.jsonl`]: line('m1', [1, 0, 0, 0]) })
    await run($)
    const read = disk.reads.length
    const next = line('m2', [10, 0, 0, 0])
    const before = disk.text(`${LOGS}/aaa.jsonl`).length

    disk.append(`${LOGS}/aaa.jsonl`, next.slice(0, 200))
    expect((await run($)).text).toMatch(/Total tokens: 1$/m)
    disk.append(`${LOGS}/aaa.jsonl`, next.slice(200))
    expect((await run($)).text).toMatch(/Total tokens: 11$/m)
    expect(disk.reads.slice(read).every(({ offset }) => offset > before)).toBe(true)
  })

  test('history outlasts the transcripts it came from', async ($, on) => {
    const { disk } = begin(on, { [`${LOGS}/aaa.jsonl`]: line('m1', [7, 0, 0, 0]) })
    await run($)
    disk.remove(`${LOGS}/aaa.jsonl`)

    expect((await run($)).text).toMatch(/Total tokens: 7$/m)
  })

  test('a history file that went missing is written again in full', async ($, on) => {
    const { disk } = begin(on, { [`${LOGS}/aaa.jsonl`]: line('m1', [7, 0, 0, 0]) })
    await run($)
    disk.remove(`${SAVED}/aaa.json`)

    expect((await run($)).text).toMatch(/Total tokens: 7$/m)
  })

  test('a transcript larger than one read keeps every reply whole', async ($, on) => {
    const long = JSON.stringify({ type: 'user', text: '✓é'.repeat(1_100_000) })
    begin(on, {
      [`${LOGS}/aaa.jsonl`]: `${line('m1', [1, 0, 0, 0])}${long}\n${line('m2', [10, 0, 0, 0])}`,
    })
    expect((await run($)).text).toMatch(/Total tokens: 11$/m)
  })

  for (const at of [SAVED, `${SAVED}/aaa.json`]) {
    test(`saved history survives when ${at} can't be read`, async ($, on) => {
      const { disk } = begin(on, {
        [`${LOGS}/aaa.jsonl`]: line('m2', [10, 0, 0, 0]),
        [`${SAVED}/aaa.json`]: '{"m1":["2026-12-01T09:00","x",500,0,0,0]}',
      })
      disk.breakAt(at)
      await run($)
      disk.mend()

      expect((await run($)).text).toMatch(/Total tokens: 510$/m)
    })
  }

  test('a damaged history file is made again from the transcript', async ($, on) => {
    const { disk } = begin(on, { [`${LOGS}/aaa.jsonl`]: line('m1', [7, 0, 0, 0]) })
    await run($)
    disk.remove(`${SAVED}/aaa.json`)
    disk.append(`${SAVED}/aaa.json`, '{"m1":[')

    expect((await run($)).text).toMatch(/Total tokens: 7$/m)
  })

  test('a damaged history file is skipped', async ($, on) => {
    begin(on, {
      [`${LOGS}/aaa.jsonl`]: line('m1', [1, 0, 0, 0]),
      [`${SAVED}/bad.json`]: '{"m5":["2026-1',
      [`${SAVED}/odd.json`]: '{"m6":["today","x",1,1,1,1],"m7":5}',
    })
    expect((await run($)).text).toMatch(/Total tokens: 1$/m)
  })

  test('with nothing saved it says so', async ($, on) => {
    begin(on, {})
    expect((await run($)).text).toContain('No usage saved yet')
  })

  test('a session is saved as it ends', async ($, on) => {
    const { disk } = begin(on, { [`${LOGS}/aaa.jsonl`]: line('m1', [1, 0, 0, 0]) })
    await $.session.end({ reason: 'other', sessionId: 'aaa', resume: { id: 'aaa' } } as never)

    expect(disk.paths()).toContain(`${SAVED}/aaa.json`)
  })

  test('starting registers the command and saves earlier sessions', async ($, on) => {
    const { disk, commands, clock } = begin(on, { [`${LOGS}/old.jsonl`]: line('m1', [1, 0, 0, 0]) })
    await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
    for (let turn = 0; turn < 20; turn++) await clock.settle()

    expect(commands.map(({ name }) => name)).toEqual(['usage-history'])
    expect(disk.paths()).toContain(`${SAVED}/old.json`)
  })
})

describe('a Git folder', () => {
  const git = (on: On, fails?: string) => {
    const ran: string[] = []
    on('process.run', ($, e) => {
      const args = e.argv.slice(3).join(' ')
      ran.push(args)
      const isFailing = (fails && args.startsWith(fails)) || args.startsWith('diff')

      return {
        value: {
          exitCode: isFailing ? 1 : 0,
          stdout: '',
          stderr: isFailing ? 'hint\nfatal: no access' : '',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    })

    return ran
  }
  const files = { [`${LOGS}/aaa.jsonl`]: line('m1', [1, 0, 0, 0]), [`${SAVED}/.git/HEAD`]: 'x' }

  test('is committed, pulled, then pushed', async ($, on) => {
    begin(on, files)
    const ran = git(on)
    const { text } = await run($)

    expect(ran.map(args => args.replace(/^-c \S+ /, '').split(' ')[0])).toEqual([
      'add', 'diff', 'commit', 'ls-remote', 'pull', 'push',
    ])
    expect(text).not.toContain("Couldn't")
  })

  test('is synced as a session starts, but not in a headless run', async ($, on) => {
    const { clock } = begin(on, files)
    const ran = git(on)
    const starts = async (isPerson: boolean) => {
      ran.length = 0
      await $.session.start({ cwd: '/work', surface: null, isInteractive: isPerson })
      for (let step = 0; step < 40; step++) await clock.settle()

      return ran.includes('push --quiet origin HEAD')
    }

    expect(await starts(false)).toBe(false)
    expect(await starts(true)).toBe(true)
  })

  test('still shows the totals when a push fails, and says why', async ($, on) => {
    begin(on, files)
    git(on, 'push')
    const { text } = await run($)

    expect(text).toMatch(/Total tokens: 1$/m)
    expect(text).toContain("Couldn't update everything: fatal: no access")
  })

  test('is never touched when the folder is not a clone', async ($, on) => {
    begin(on, { [`${LOGS}/aaa.jsonl`]: line('m1', [1, 0, 0, 0]) })
    const ran = git(on)
    await run($)

    expect(ran).toEqual([])
  })
})
