import type { ClientModule } from 'claude-code'

// The panel's last line. In a full window it is also what hears the keys, and
// it passes each one on.
const Keys: ClientModule<string> = (hint, surface) => {
  surface.onKey(({ key, ctrl, meta }) => {
    if (!ctrl && !meta) surface.post(key)
  })

  return surface.elements.Text({ dimColor: true, children: hint })
}

export default Keys
