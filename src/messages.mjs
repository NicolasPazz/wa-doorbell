// Messages after the last one we rang for that aren't ours. If that one isn't
// loaded anymore, everything on screen counts as new.
// mine === null means "not a message" (system notices, rows WhatsApp hasn't rendered).
export function fresh(rows, lastId) {
  return rows.slice(rows.findIndex(r => r.id === lastId) + 1).filter(r => r.mine === false)
}

// "23-8" wraps around midnight, "13-15" doesn't.
export function inHours(hour, range) {
  if (!range) return false
  const [a, b] = range.split('-').map(Number)
  return a < b ? hour >= a && hour < b : hour >= a || hour < b
}

export function summary(chat, msgs) {
  const lines = msgs.map(m => (m.meta + (m.text || '(media)')).trim())
  return `New WhatsApp message${msgs.length > 1 ? 's' : ''} in ${chat}:\n${lines.join('\n')}`.slice(0, 65000)
}
