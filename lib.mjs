// Runs inside the page, once per poll: one entry per message in the open chat.
export function readRows(els) {
  return els.map(el => {
    const body = el.querySelector('[data-pre-plain-text]')
    return {
      id: el.dataset.id,
      mine: el.dataset.id.startsWith('true_'),
      meta: body?.dataset.prePlainText ?? '',
      text: body?.querySelector('.selectable-text')?.innerText ?? '',
    }
  })
}

// Messages after the last one we rang for that aren't ours.
// If that one isn't loaded anymore, everything on screen counts as new.
export function fresh(rows, lastId) {
  return rows.slice(rows.findIndex(r => r.id === lastId) + 1).filter(r => !r.mine)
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
