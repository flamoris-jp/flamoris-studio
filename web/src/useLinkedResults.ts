import { useEffect, useRef, useState } from 'react'
import { api, HTTPFailure, type AssetKind } from './api'

export function useLinkedResults(csrf: string, kind: AssetKind, active: boolean, working: boolean,
  onPage: (page: Awaited<ReturnType<typeof api.assets>>) => void) {
  const [canImport, setCanImport] = useState(false)
  const [syncError, setSyncError] = useState('')
  const cursor = useRef(0)
  useEffect(() => {
    let current = true
    setCanImport(false)
    setSyncError('')
    cursor.current = 0
    if (!active) return
    api.externalImportAvailability().then(value => { if (current) setCanImport(value.available === true) })
      .catch(() => { if (current) setCanImport(false) })
    return () => { current = false }
  }, [csrf, active])
  useEffect(() => {
    if (!active || !canImport || working) return
    const controller = new AbortController()
    let dirty = false
    let timer: number | undefined
    async function sync() {
      let delay = 15000
      try {
        if (document.visibilityState === 'visible') {
          const response = await api.syncExternal(cursor.current, csrf, controller.signal)
          if (controller.signal.aborted) return
          cursor.current = response.nextCursor
          if (response.hasMore) delay = 1000
          setSyncError('')
          dirty ||= response.imported > 0
          if (dirty) {
            const page = await api.assets(0, kind)
            if (controller.signal.aborted) return
            onPage(page)
            dirty = false
          }
        }
      } catch (e) {
        if (controller.signal.aborted) return
        setSyncError('Could not sync external results. Your saved Assets are still available.')
        if (e instanceof HTTPFailure && [401, 403, 404].includes(e.status)) return
        delay = 30000
      }
      if (!controller.signal.aborted) timer = window.setTimeout(sync, delay)
    }
    void sync()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [active, canImport, csrf, kind, working, onPage])
  return { canImport, syncError }
}
