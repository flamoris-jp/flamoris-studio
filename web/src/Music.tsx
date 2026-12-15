import { useEffect, useRef, useState } from 'react'
import { api, type Execution } from './api'
import { ResultPreview } from './Gallery'

const terminal = ['completed', 'failed', 'cancelled', 'busy']
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/

// Retain owner-scoped recovery and downloads for pre-1.5.2 requests only.
export default function LegacyMusicResult({ csrf, accountKey, execution, onExecution, authorized = () => true }: {
  csrf: string; accountKey: string; execution: Execution | null; onExecution: (value: Execution | null) => void; authorized?: () => boolean
}) {
  const [error, setError] = useState('')
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const epoch = useRef(0), mounted = useRef(false)
  const current = (version: number) => mounted.current && epoch.current === version && authorized()
  const storageKey = `flamoris.music.pending:${accountKey}`
  const clearPending = () => { try { sessionStorage.removeItem(storageKey) } catch {} }
  async function recover(requestId: string) {
    const version = epoch.current
    setChecking(true)
    try {
      const value = await api.musicRequest(requestId)
      if (!current(version)) return
      onExecution(value); window.location.hash = `execution/${value.id}`
      setError('')
    } catch { if (current(version)) setError('The previous Music submission cannot be confirmed yet. No resubmission was made.') }
    finally { if (current(version)) setChecking(false) }
  }
  useEffect(() => {
    mounted.current = true; epoch.current += 1
    let previous: string | null = null
    try { previous = sessionStorage.getItem(storageKey) } catch {}
    if (previous && uuid.test(previous)) { setPendingId(previous); void recover(previous) }
    return () => { mounted.current = false; epoch.current += 1 }
  }, [])
  useEffect(() => { if (execution && terminal.includes(execution.state)) { clearPending(); setPendingId(null) } }, [execution?.id, execution?.state])
  useEffect(() => {
    if (!execution || terminal.includes(execution.state) || execution.state === 'submission_unknown') return
    let active = true, inflight = false
    const version = epoch.current
    const timer = window.setInterval(() => {
      if (document.hidden || inflight || !current(version)) return
      inflight = true
      api.execution(execution.id).then(async value => {
        if (!active || !current(version)) return
        if (value.state === 'completed') {
          try { const result = await api.result(value.id); if (active && current(version)) onExecution(result) }
          catch { if (active && current(version)) { onExecution(value); setError('Result metadata is temporarily unavailable.') } }
        } else onExecution(value)
      }).catch(() => { if (active && current(version)) setError('Music status is temporarily unavailable.') }).finally(() => { inflight = false })
    }, 2500)
    return () => { active = false; clearInterval(timer) }
  }, [execution?.id, execution?.state])
  if (!execution && !pendingId) return null
  return <section className="panel" aria-label="Previous Music request">
    {error && <p role="alert" className="error">{error}</p>}
    {pendingId && (!execution || ['unknown', 'submission_unknown'].includes(execution.state)) &&
      <button type="button" disabled={checking} onClick={() => recover(pendingId)}>Check previous request</button>}
    {execution && <div className="results"><h3>{execution.operation === 'music.transcribe' ? 'Transcription result' : 'Music result'}</h3><span className="badge">{execution.state.replaceAll('_', ' ')}</span>
      {execution.state === 'busy' && <p>The generation service is busy; no new generation was accepted.</p>}
      {['unknown', 'submission_unknown'].includes(execution.state) && <p>The generation outcome is uncertain. No automatic resubmission was made.</p>}
      {['queued', 'running', 'cancel_requested', 'unknown'].includes(execution.state) && <button onClick={async () => {
        const version = epoch.current
        try { const value = await api.cancel(execution.id, csrf); if (current(version)) onExecution(value) }
        catch { if (current(version)) setError('Cancellation could not be confirmed; continue checking this execution.') }
      }}>Request cancellation</button>}
      {execution.warnings?.includes('abc_unavailable') && <p role="status">MIDI transcription succeeded, but an ABC score was unavailable.</p>}
      {execution.state === 'completed' && <><div className="assets">{execution.assets.map(item => <article key={item.id}><ResultPreview item={item} /><strong>{item.displayName}</strong><small>{item.outputRole?.role ?? item.mediaKind}</small><a href={item.downloadUrl}>Download ↓</a></article>)}</div><button onClick={async () => {
        const version = epoch.current
        try { const value = await api.result(execution.id); if (current(version)) { onExecution(value); setError('') } }
        catch { if (current(version)) setError('Result metadata is temporarily unavailable. Try reloading this result.') }
      }}>Reload result</button></>}
    </div>}
  </section>
}
