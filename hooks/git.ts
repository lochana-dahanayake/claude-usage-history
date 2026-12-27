import type { EngineInterface } from 'claude-code'

// Never stop to ask for a password: a sync that can't sign in just fails.
const ENV = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }

export function isClone($: EngineInterface, folder: string): Promise<boolean> {
  return $.fs.exists(`${folder}/.git`).catch(() => false)
}

// Commits, pulls and pushes the history folder. Returns what went wrong, if
// anything did.
export async function sync($: EngineInterface, folder: string): Promise<string | undefined> {
  const git = async (...args: string[]) => {
    const ran = await $.process.run(['git', '-C', folder, ...args], { env: ENV, timeoutMs: 60_000 })

    return { isOk: ran.exitCode === 0, error: ran.stderr.trim().split('\n').at(-1) ?? '' }
  }

  try {
    await git('add', '--', '*.json')
    if (!(await git('diff', '--cached', '--quiet')).isOk) {
      const commit = await git(
        '-c',
        'commit.gpgsign=false',
        'commit',
        '--quiet',
        '-m',
        'Update usage history',
      )
      if (!commit.isOk) return commit.error
    }
    // An empty remote has nothing to pull yet
    if ((await git('ls-remote', '--exit-code', 'origin', 'HEAD')).isOk) {
      // Two computers may both have started from an empty repository
      const pull = await git(
        ...['-c', 'commit.gpgsign=false', 'pull', '--quiet', '--no-rebase', '--no-edit'],
        ...['--allow-unrelated-histories', '-X', 'ours', 'origin', 'HEAD'],
      )
      if (!pull.isOk) return pull.error
    }
    const push = await git('push', '--quiet', 'origin', 'HEAD')

    return push.isOk ? undefined : push.error
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}
