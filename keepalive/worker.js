// Runs once a day. Supabase pauses a free project after a quiet week, so this asks Slug's API to query it (F29).
// The API may be asleep, and the first request wakes it, so try for a few minutes.
export default {
  async scheduled(_event, env) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const ok = await fetch(`${env.API_URL}/alive`, { signal: AbortSignal.timeout(90_000) }).then((response) => response.ok, () => false)
      if (ok) return console.log(`Database answered on attempt ${attempt + 1}`)
      await new Promise((resolve) => setTimeout(resolve, 15_000))
    }
    throw new Error('The database did not answer')
  },
}
