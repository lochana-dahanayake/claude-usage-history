import type { EngineInterface } from 'claude-code'
import { addLines, addReply, addSaved } from './replies'
import type { Replies } from './replies'

const CHUNK = 4 * 1024 * 1024
const NEWLINE = 10

// How far into each transcript has been saved, for one history folder.
type Marks = { folder: string; read: Record<string, number> }

async function homeOf($: EngineInterface): Promise<string> {
  return (await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || '~'
}

const slashed = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '')

export async function folderOf($: EngineInterface, option: unknown): Promise<string> {
  const folder = typeof option === 'string' && option.trim() ? option.trim() : '~/claude-usage-history'

  return slashed(folder.replace(/^~(?=[\\/]|$)/, await homeOf($)))
}

async function projectsOf($: EngineInterface): Promise<string> {
  const config = (await $.env.get('CLAUDE_CONFIG_DIR')) || `${await homeOf($)}/.claude`

  return `${slashed(config)}/projects`
}

// Only a missing folder is empty. Any other failure stops the save, so that saved
// history is never mistaken for none and written over.
async function listed($: EngineInterface, path: string) {
  return (await $.fs.exists(path)) ? $.fs.list(path) : []
}

async function transcriptsUnder($: EngineInterface, path: string): Promise<string[]> {
  const found: string[] = []
  for (const entry of await listed($, path)) {
    const at = `${path}/${entry.name}`
    if (entry.kind === 'dir') found.push(...(await transcriptsUnder($, at)))
    else if (entry.kind === 'file' && entry.name.endsWith('.jsonl')) found.push(at)
  }

  return found
}

// Adds the replies in the lines after `from`, and returns where the last whole
// line ends. A line still being written is left for the next time.
async function readFrom(
  $: EngineInterface,
  path: string,
  from: number,
  replies: Replies,
): Promise<number> {
  const { size } = await $.fs.stat(path)
  let done = from > size ? 0 : from
  let rest = new Uint8Array(0)

  for (let offset = done; offset < size; offset += CHUNK) {
    const { base64 } = await $.fs.read(path, {
      as: 'bytes',
      offset,
      length: Math.min(CHUNK, size - offset),
    })
    const piece = Uint8Array.fromBase64(base64)
    const bytes = new Uint8Array(rest.length + piece.length)
    bytes.set(rest)
    bytes.set(piece, rest.length)

    const end = bytes.lastIndexOf(NEWLINE) + 1
    addLines(replies, new TextDecoder().decode(bytes.subarray(0, end)))
    rest = bytes.slice(end)
    done += end
  }

  return done
}

// Saves what is new in every transcript. `current` is the session in use, whose
// subagents can write after its own transcript last changed.
export async function save($: EngineInterface, folder: string, current: string): Promise<void> {
  const stored = (await $.store.get('marks')) as Marks | undefined
  const read = stored?.folder === folder ? { ...stored.read } : {}
  const saved = new Set((await listed($, folder)).map(entry => entry.name))
  const projects = await projectsOf($)
  let hasChanged = false

  for (const project of await listed($, projects)) {
    if (project.kind !== 'dir') continue

    for (const entry of await listed($, `${projects}/${project.name}`)) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.jsonl')) continue

      const session = entry.name.slice(0, -'.jsonl'.length)
      const main = `${projects}/${project.name}/${entry.name}`
      if (read[main] === entry.size && session !== current) continue

      const file = `${session}.json`
      const all: Replies = {}
      // A damaged history file counts as missing, and is made again
      const isSaved = saved.has(file) && addSaved(all, await $.fs.read(`${folder}/${file}`))
      const replies: Replies = {}
      const reached: Record<string, number> = {}
      const subagents = await transcriptsUnder(
        $,
        `${projects}/${project.name}/${session}/subagents`,
      )
      for (const path of [main, ...subagents]) {
        // Without its history file, a session is read again from the start
        const from = isSaved ? (read[path] ?? 0) : 0
        reached[path] = await readFrom($, path, from, replies)
      }

      if (Object.keys(replies).length > 0) {
        for (const [id, reply] of Object.entries(replies)) addReply(all, id, reply)
        // Written whole, then moved into place, so a cut-off write harms nothing
        const draft = `${folder}/${file}.${current}.tmp`
        await $.fs.write(draft, JSON.stringify(all))
        await $.fs.rename(draft, `${folder}/${file}`)
      }
      for (const [path, end] of Object.entries(reached)) {
        if (read[path] !== end) hasChanged = true
        read[path] = end
      }
    }
  }

  if (hasChanged) await $.store.set('marks', { folder, read } satisfies Marks)
}

// Every saved session's replies, by session.
export async function load($: EngineInterface, folder: string): Promise<Replies[]> {
  const files = (await listed($, folder)).filter(
    entry => entry.kind === 'file' && entry.name.endsWith('.json'),
  )
  const texts = await Promise.all(files.map(entry => $.fs.read(`${folder}/${entry.name}`)))

  return texts.map(text => {
    const replies: Replies = {}
    addSaved(replies, text)

    return replies
  })
}
