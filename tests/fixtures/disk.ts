import type { On } from 'claude-code'

const encode = (text: string): Uint8Array => new TextEncoder().encode(text)
const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

// Windows spells a path with a drive and backslashes by the time it gets here
const plain = (path: string): string => path.replace(/^[A-Za-z]:/, '').replace(/\\/g, '/')

// A disk kept in memory, with the reads the plugin made of it.
export const diskOf = (on: On, files: Record<string, string>) => {
  const disk = new Map(Object.entries(files).map(([path, text]) => [path, encode(text)]))
  const broken = new Set<string>()
  const reads: { path: string; offset: number; length: number }[] = []

  on('fs.list', ($, e) => {
    const at = plain(e.path)
    if (broken.has(at)) return { deny: 'disk trouble' }
    const names = new Map<string, Uint8Array | undefined>()
    for (const [path, bytes] of disk) {
      if (!path.startsWith(`${at}/`)) continue
      const [name, ...below] = path.slice(at.length + 1).split('/')
      names.set(name!, below.length === 0 ? bytes : undefined)
    }
    if (names.size === 0) throw new Error('fs.list failed: ENOENT')

    return {
      value: [...names].map(([name, bytes]) => ({
        name,
        kind: bytes ? ('file' as const) : ('dir' as const),
        size: bytes?.length ?? 0,
        mtimeMs: 0,
        isLink: false,
      })),
    }
  })
  on('fs.stat', ($, e) => {
    const at = plain(e.path)
    const bytes = disk.get(at)
    if (!bytes) throw new Error('fs.stat failed: ENOENT')

    return { value: { kind: 'file' as const, size: bytes.length, mtimeMs: 0, isLink: false } }
  })
  on('fs.exists', ($, e) => {
    const at = plain(e.path)

    return { value: [...disk.keys()].some(path => path === at || path.startsWith(`${at}/`)) }
  })
  on('fs.read', ($, e) => {
    const at = plain(e.path)
    if (broken.has(at)) return { deny: 'disk trouble' }
    const bytes = disk.get(at)
    if (!bytes) throw new Error('fs.read failed: ENOENT')
    const offset = e.offset ?? 0
    const part = bytes.slice(offset, offset + (e.length ?? bytes.length))
    if (e.as !== 'bytes') return { value: decode(part) }
    reads.push({ path: at, offset, length: part.length })

    return { value: { base64: part.toBase64() } }
  })
  on('fs.write', ($, e) => {
    const at = plain(e.path)
    disk.set(at, encode(e.text))

    return { value: undefined }
  })
  on('fs.rename', ($, e) => {
    disk.set(plain(e.to), disk.get(plain(e.from))!)
    disk.delete(plain(e.from))

    return { value: undefined }
  })

  return {
    reads,
    breakAt: (path: string) => void broken.add(path),
    mend: () => broken.clear(),
    paths: () => [...disk.keys()],
    text: (path: string) => decode(disk.get(path)!),
    append: (path: string, text: string) =>
      void disk.set(path, encode((disk.has(path) ? decode(disk.get(path)!) : '') + text)),
    remove: (path: string) => void disk.delete(path),
  }
}
