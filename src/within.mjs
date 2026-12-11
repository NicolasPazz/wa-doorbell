export class StuckError extends Error {}

// Waits for the promise, but no longer than ms. A frozen page never answers.
export async function within(promise, ms, what = 'it') {
  let timer
  try {
    return await Promise.race([promise, new Promise((_, reject) => (timer = setTimeout(() => reject(new StuckError(`${what} didn't answer in ${Math.round(ms / 60e3)} min`)), ms)))])
  } finally {
    clearTimeout(timer)
  }
}
