import { styleText } from 'node:util'

// On screen, the time. In doorbell.log, which spans days, the date too.
const stamp = () => (process.stdout.isTTY ? new Date().toLocaleTimeString('en-GB') : new Date().toLocaleString('sv-SE'))

export function createLog({ secrets = [], out = console } = {}) {
  const hide = msg => secrets.reduce((m, s) => m.replaceAll(s, '***'), String(msg))
  const line = color => msg => {
    const text = hide(msg)
    out.log(styleText('gray', stamp()), color ? styleText(color, text) : text)
  }
  return { info: line(), warn: line('yellow'), ok: line('green'), error: line('red') }
}
