import { styleText } from 'node:util'

export function createLog({ secrets = [], out = console } = {}) {
  const hide = msg => secrets.reduce((m, s) => m.replaceAll(s, '***'), String(msg))
  const line = color => msg => {
    const text = hide(msg)
    out.log(styleText('gray', new Date().toLocaleTimeString('en-GB')), color ? styleText(color, text) : text)
  }
  return { info: line(), warn: line('yellow'), ok: line('green'), error: line('red') }
}
