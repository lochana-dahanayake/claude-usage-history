import type { EngineInterface, Register } from 'claude-code'
import { isClone, sync } from './git'
import { folderOf, load, save } from './history'
import type { Replies } from './replies'
import { RANGES, TABS, bodyOf, chartOf, textOf, turnedBy, viewOf } from './screen'
import type { Line } from './screen'

const COMMAND = 'usage-history'
const PANE = 'usage-history'
const HINT = '←/→ to switch · r to cycle dates · esc to close'
const SYNC_EVERY = 10 * 60 * 1000

type Sync = 'now' | 'due' | 'never'

let last: Promise<unknown> = Promise.resolve()
let syncedAt = 0
let isInteractive = false

// What the panel shows
let view = { tab: 0, range: 0 }
let history: Replies[] = []
let status = ''

async function updateNow(
  $: EngineInterface,
  folder: string,
  session: string,
  when: Sync,
): Promise<string | undefined> {
  await save($, folder, session)
  if (when === 'never' || !(await isClone($, folder))) return undefined

  const now = await $.clock.now()
  if (when === 'due' && now - syncedAt < SYNC_EVERY) return undefined
  syncedAt = now

  return sync($, folder)
}

// Saves what is new, then syncs a Git folder. Updates run one at a time, so two
// never write the same file.
function update(
  $: EngineInterface,
  folder: string,
  session: string,
  when: Sync,
): Promise<string | undefined> {
  const run = last.then(() => updateNow($, folder, session, when))
  last = run.catch(() => undefined)

  return run
}

// Runs beside the session: a failure is logged and never interrupts it.
async function updateQuietly($: EngineInterface, option: unknown, when: Sync): Promise<void> {
  try {
    const folder = await folderOf($, option)
    const problem = await update($, folder, await $.session.id(), when)
    if (problem) $.ui.log(`sync failed: ${problem}`, { to: 'debug' })
  } catch (error) {
    $.ui.log(`save failed: ${error}`, { to: 'debug' })
  }
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({
      name: COMMAND,
      description: 'Show your all-time token usage from every computer',
    })
    isInteractive = e.isInteractive
    if (isInteractive) void updateQuietly($, options.folder, 'now')

    return started
  })

  on('turn.complete', async ($, e, next) => {
    const completed = await next(e)
    // A `claude -p` run saves too, but doesn't wait for a push
    $.session.waitUntil(updateQuietly($, options.folder, isInteractive ? 'due' : 'never'))

    return completed
  })

  on('session.end', async ($, e, next) => {
    const folder = await folderOf($, options.folder)
    await update($, folder, e.sessionId, 'never').catch(() => undefined)

    return next(e)
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    const folder = await folderOf($, options.folder)
    const session = await $.session.id()
    view = viewOf(e.args)

    if (isInteractive) {
      // What is saved shows at once, and again when the newest has been added
      history = await load($, folder)
      status = 'Updating…'
      const { isPlaced } = await $.ui.open({
        id: PANE,
        title: 'Usage history',
        placement: 'full',
        focus: true,
        closeOnEscape: true,
      })
      if (isPlaced) {
        void (async () => {
          const problem = await update($, folder, session, 'now').catch(String)
          history = await load($, folder).catch(() => history)
          status = problem ? `Couldn't update everything: ${problem}` : `Saved in ${folder}`
          $.ui.invalidate('ui.render')
        })()

        return { isTextDisplayOnly: true }
      }
    }

    const problem = await update($, folder, session, 'now').catch(String)
    const today = new Date(await $.clock.now())
    const text = textOf(await load($, folder), view, today, e.presentation.columns)
    const note = problem ? `Couldn't update everything: ${problem}` : `Saved in ${folder}`

    // Shown to the person only: none of it is ever sent to the model
    return { text: `${text}\n\n${note}`, isTextDisplayOnly: true }
  }).catch(() => ({
    text: "Couldn't read the usage history. Run claude --debug to see why.",
    isTextDisplayOnly: true,
  }))

  // The keys arrive here from a full window, and from `ui.key` anywhere else
  on('ui.message', { component: 'Pane', requestId: PANE }, ($, e, next) => {
    const turned = typeof e.data === 'string' ? turnedBy(view, e.data) : undefined
    if (!turned) return next(e)
    view = turned
    $.ui.invalidate('ui.render')

    return {}
  })

  on('ui.key', { component: 'Pane', requestId: PANE }, ($, e, next) => {
    const turned = e.ctrl || e.meta ? undefined : turnedBy(view, e.key)
    if (!turned) return next(e)
    view = turned
    $.ui.invalidate('ui.render')

    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const { Client } = e.surface === 'terminal' ? $.ui.resolve(e) : {}
    const today = new Date(await $.clock.now())
    const columns = Math.max(24, e.props.bodyColumns - 4)
    const lines = (list: Line[]) =>
      list.map(line => (
        <Text wrap="truncate-end">
          {line.length === 0
            ? ' '
            : line.map(({ text, tone }) => (
                <Text color={tone === 'accent' ? 'claude' : undefined} dimColor={tone === 'dim'} bold={tone === 'accent'}>
                  {text}
                </Text>
              ))}
        </Text>
      ))
    const choose = (label: string, isChosen: boolean, isTab: boolean, next: typeof view) => (
      <Button
        key={label}
        plain
        onPress={() => {
          view = next
          $.ui.invalidate('ui.render')
        }}
      >
        <Text
          color={!isChosen ? undefined : isTab ? 'inverseText' : 'claude'}
          backgroundColor={isChosen && isTab ? 'claude' : undefined}
          dimColor={!isChosen && !isTab}
          bold={isChosen}
        >
          {isTab ? ` ${label} ` : label}
        </Text>
      </Button>
    )

    return (
      <Box flexDirection="column" paddingX={2} paddingTop={1}>
        <Box flexDirection="row" gap={1}>
          {TABS.map((label, tab) => choose(label, tab === view.tab, true, { ...view, tab }))}
        </Box>
        <Text> </Text>
        {lines(chartOf(history, today, columns))}
        <Text> </Text>
        <Box flexDirection="row">
          {RANGES.flatMap(({ label }, range) => [
            range > 0 && <Text dimColor> · </Text>,
            choose(label, range === view.range, false, { ...view, range }),
          ])}
        </Box>
        <Text> </Text>
        {lines(bodyOf(history, view, today, columns))}
        <Text> </Text>
        <Text dimColor>{status}</Text>
        {Client && e.props.placement === 'full' ? (
          <Client key="keys" module="./keys.ts" props={HINT} autoFocus />
        ) : (
          <Text dimColor>{HINT}</Text>
        )}
      </Box>
    )
  })
}
