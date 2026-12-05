import fs from 'node:fs'
import { createHash } from 'node:crypto'

// state.json: the last message we rang for and when. The chat is stored as a
// hash so the invite link never lands on disk outside .env.
export function createStore(file, chat) {
  const key = createHash('sha256').update(chat).digest('hex').slice(0, 16)
  let state = {}
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')) } catch {}
  if (state.chat !== key) state = { chat: key }
  return {
    get: () => state,
    save(patch) {
      Object.assign(state, patch)
      fs.writeFileSync(file, JSON.stringify(state, null, 2))
    },
  }
}
