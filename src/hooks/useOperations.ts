import { useCallback, useEffect, useRef, useState } from 'react'
import { requireClient } from '../lib/supabase/client'
import type { Bus, Profile, Route, Trip, Terminal } from '../types'
import { useAuth } from '../features/auth/AuthProvider'
export interface Operations {
  profiles: Profile[]
  terminals: Terminal[]
  buses: Bus[]
  routes: Route[]
  trips: Trip[]
}
const initial: Operations = { profiles: [], terminals: [], buses: [], routes: [], trips: [] }
export function useOperations() {
  const { user, profile } = useAuth(),
    owner = `${user?.id}:${profile?.role}`
  const current = useRef(owner)
  current.current = owner
  const [state, setState] = useState({ owner: '', data: initial }),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    const client = requireClient(),
      keys = ['profiles', 'terminals', 'buses', 'routes', 'trips'] as const
    const results = await Promise.all(keys.map((key) => client.from(key).select('*').limit(1000)))
    if (current.current !== owner) return
    const failure = results.find((r) => r.error)
    if (failure?.error) setError(failure.error.message)
    else {
      setState({
        owner,
        data: Object.fromEntries(
          keys.map((key, i) => [key, results[i].data]),
        ) as unknown as Operations,
      })
      setError('')
    }
    setLoading(false)
  }, [owner])
  useEffect(() => {
    void load()
    const client = requireClient()
    let channel = client.channel(`operations-${owner}`)
    for (const table of ['profiles', 'terminals', 'buses', 'routes', 'trips', 'bus_location'])
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
        void load()
      })
    channel.subscribe()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, 15000)
    return () => {
      clearInterval(timer)
      void client.removeChannel(channel)
    }
  }, [load, owner])
  return { data: state.owner === owner ? state.data : initial, error, loading, refresh: load }
}
