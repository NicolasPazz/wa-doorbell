// Messages after the last one we rang for that aren't ours. If that one isn't
// loaded anymore, everything on screen counts as new.
// mine === null means "not a message" (system notices, rows WhatsApp hasn't rendered).
// With onlyFrom, just the messages from those people.
export function fresh(rows, lastId, onlyFrom = []) {
  const only = onlyFrom.map(n => n.toLowerCase())
  // A voice note in the middle of a run doesn't say who sent it: the same one as before.
  let who = ''
  const from = rows.map(r => (who = r.mine === false ? sender(r.meta) || who : r.mine === null ? who : ''))
  const start = rows.findIndex(r => r.id === lastId) + 1
  return rows.filter((r, i) => i >= start && r.mine === false && (!only.length || only.includes(from[i].toLowerCase())))
}

// "[10:05, 12/3/2026] Ana: " or, on a voice note, "Ana: ".
export function sender(meta = '') {
  return meta.match(/^(?:\[[^\]]*\]\s*)?(.*?):\s*$/)?.[1].trim() ?? ''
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
