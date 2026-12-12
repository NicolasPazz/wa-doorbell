import fs from 'node:fs'

// The startup script only ever appends to doorbell.log. Past maxBytes it becomes
// doorbell.1.log (replacing the one before) and the next start writes a new one.
export function rotate(file, maxBytes) {
  if (!(maxBytes > 0)) return false
  let size
  try {
    size = fs.statSync(file).size
  } catch {
    return false
  }
  if (size <= maxBytes) return false
  fs.renameSync(file, file.replace(/(\.log)?$/, '.1$1'))
  return true
}
