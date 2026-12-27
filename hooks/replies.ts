// One reply: its local time to the minute, its model, then its four token counts.
export type Reply = [
  time: string,
  model: string,
  input: number,
  output: number,
  cacheRead: number,
  cacheWrite: number,
]

export type Replies = Record<string, Reply>

const count = (value: unknown): number => (typeof value === 'number' ? value : 0)

export const localDate = (time: Date): string =>
  [time.getFullYear(), time.getMonth() + 1, time.getDate()]
    .map(part => String(part).padStart(2, '0'))
    .join('-')

export const localTime = (time: Date): string =>
  `${localDate(time)}T${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`

// A transcript repeats a reply's usage on several lines, and a forked session
// copies earlier replies, so each reply ID is kept once.
export const addReply = (replies: Replies, id: string, reply: Reply): void => {
  const saved = replies[id]
  replies[id] = saved
    ? [
        saved[0],
        saved[1],
        Math.max(saved[2], reply[2]),
        Math.max(saved[3], reply[3]),
        Math.max(saved[4], reply[4]),
        Math.max(saved[5], reply[5]),
      ]
    : reply
}

export const addLines = (replies: Replies, text: string): void => {
  for (const line of text.split('\n')) {
    if (!line.includes('"usage"')) continue

    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }

    const message = entry?.message
    const usage = message?.usage
    const time = new Date(entry?.timestamp)
    if (entry?.type !== 'assistant' || !usage || typeof message.id !== 'string') continue
    if (typeof message.model !== 'string' || message.model === '<synthetic>') continue
    if (Number.isNaN(time.getTime())) continue

    addReply(replies, message.id, [
      localTime(time),
      message.model,
      count(usage.input_tokens),
      count(usage.output_tokens),
      count(usage.cache_read_input_tokens),
      count(usage.cache_creation_input_tokens),
    ])
  }
}

const isReply = (value: unknown): value is Reply =>
  Array.isArray(value) &&
  value.length === 6 &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value[0]) &&
  typeof value[1] === 'string' &&
  value.slice(2).every(Number.isFinite)

// A history file can come from another computer, so check what it holds. Returns
// whether the file could be read.
export const addSaved = (replies: Replies, text: string): boolean => {
  let saved
  try {
    saved = JSON.parse(text)
  } catch {
    return false
  }
  for (const [id, reply] of Object.entries(saved ?? {})) {
    if (isReply(reply)) addReply(replies, id, reply)
  }

  return true
}
