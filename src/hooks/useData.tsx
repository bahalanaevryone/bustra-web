import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { PublicFeed } from '../types'
import { emptyFeed, errorMessage } from '../lib/utils'
import { rpc, supabase } from '../lib/supabase/client'
interface DataState {
  feed: PublicFeed
  loading: boolean
  error: string
  refresh: () => Promise<void>
  lastSync: string | null
  demo: boolean
}
const Context = createContext<DataState>(null!)
export function DataProvider({ children }: { children: ReactNode }) {
  const [feed, setFeed] = useState<PublicFeed>(emptyFeed),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [lastSync, setSync] = useState<string | null>(null)
  const refresh = useCallback(async () => {
    try {
      const data = await rpc<PublicFeed>('public_feed')
      if (!Array.isArray(data.terminals)) throw new Error('Terminal database update is required.')
      setFeed(data)
      setSync(new Date().toISOString())
      setError('')
    } catch (e) {
      setError(errorMessage(e))
      setFeed(emptyFeed)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void refresh()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, 15000)
    let channel = supabase?.channel('public-terminal-feed')
    for (const table of ['terminals', 'buses', 'routes', 'trips', 'bus_location'])
      channel = channel?.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
        void refresh()
      })
    channel?.subscribe()
    return () => {
      clearInterval(timer)
      if (channel) void supabase!.removeChannel(channel)
    }
  }, [refresh])
  return (
    <Context.Provider value={{ feed, loading, error, lastSync, refresh, demo: false }}>
      {children}
    </Context.Provider>
  )
}
export const useData = () => useContext(Context)
