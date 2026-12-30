import { useEffect, useState } from 'react'

// The clock of what is still running. It stands still when nothing is.
export function useNow(on = true) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [on])
  return now
}
