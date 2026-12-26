import MidiExport from './MidiExport'
import { useEffect, useRef, useState } from 'react'
import { api, HTTPFailure, type Execution, type Asset } from './api'
import { ResultPreview } from './Gallery'
import YuE2NativeControls, { initialNativeYuE2Draft, nativeYuE2Payload, validNativeYuE2Limits, type NativeYuE2Limits } from './YuE2NativeControls'
const defaults: NativeYuE2Limits = { maxDuration: 120, maxSteps: 64, samplers: ['dpm_2'], schedulers: ['sgm_uniform'] }
const terminal = ['completed', 'failed', 'cancelled', 'busy']
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
export default function NativeMusic({ csrf, accountKey, execution, onExecution, authorized }: {
  csrf: string; accountKey: string; execution: Execution | null; onExecution: (value: Execution | null) => void; authorized: () => boolean
}) {
  const [draft, setDraft] = useState(() => initialNativeYuE2Draft(defaults))
  const [operation, setOperation] = useState<'compose' | 'generate'>('generate')
  const [discovery, setDiscovery] = useState<{compose: boolean; generate: boolean; limits?: NativeYuE2Limits}>({compose: false, generate: false})
  const [busy, setBusy] = useState(false), [pending, setPending] = useState<string | null>(null), [error, setError] = useState('')
  const mounted = useRef(false), epoch = useRef(0), working = useRef(false)
  const storageKey = 'flamoris.native-music.pending:' + accountKey
  const current = (version: number) => mounted.current && epoch.current === version && authorized()
  const limits = discovery.limits && validNativeYuE2Limits(discovery.limits) ? discovery.limits : defaults
  const payload = nativeYuE2Payload(draft, operation === 'compose' ? {...limits, maxDuration: 900, maxSteps: 10000} : limits)
  const locked = busy || !!pending || (!!execution && !terminal.includes(execution.state))
  async function check() {
    const version = epoch.current
    try {
      const value = await api.nativeMusicDiscovery()
      if (current(version)) setDiscovery(value.limits && validNativeYuE2Limits(value.limits) ? value : {compose: false, generate: false})
    } catch { if (current(version)) setDiscovery({compose: false, generate: false}) }
  }
  async function recover(id: string) {
    const version = epoch.current
    try { const value = await api.nativeMusicRequest(id); if (current(version)) { onExecution(value); setError('') } }
    catch { if (current(version)) setError('Previous request remains unconfirmed. No automatic retry.') }
  }
  useEffect(() => {
    mounted.current = true; epoch.current += 1; void check()
    try { const id = sessionStorage.getItem(storageKey); if (id && uuid.test(id)) { setPending(id); void recover(id) } } catch {}
    return () => { mounted.current = false; epoch.current += 1 }
  }, [])
  useEffect(() => {
    if (execution && terminal.includes(execution.state)) { try { sessionStorage.removeItem(storageKey) } catch {}; setPending(null) }
  }, [execution?.id, execution?.state])
  useEffect(() => {
    if (!execution || terminal.includes(execution.state) || execution.state === 'submission_unknown') return
    const version = epoch.current
    let alive = true, inflight = false
    const timer = window.setInterval(async () => {
      if (!alive || inflight || document.hidden || !current(version)) return
      inflight = true
      try {
        let next = await api.execution(execution.id)
        if (next.state === 'completed') next = await api.result(execution.id)
        if (alive && current(version)) onExecution(next)
      } catch { if (alive && current(version)) setError('Status temporarily unavailable.') }
      finally { inflight = false }
    }, 2500)
    return () => { alive = false; window.clearInterval(timer) }
  }, [execution?.id, execution?.state])
  async function loadScore(asset: Asset) {
    if (working.current || locked) return
    const version = epoch.current; working.current = true; setBusy(true)
    try {
      const abc = await api.nativeMusicScore(asset.executionId, asset.id)
      if (current(version)) { setDraft(old => ({...old, score_source: 'provided', abc})); setOperation('generate'); setError('') }
    } catch { if (current(version)) setError('Could not load owned ABC score.') }
    finally { working.current = false; if (current(version)) setBusy(false) }
  }
  return <section className="panel"><h2>YuE2 composition and music</h2>
    <p>Compose an ABC score, edit it, then generate music with independent stage settings.</p>
    {!discovery[operation] && <p role="status">Native YuE2 is unavailable. <button type="button" onClick={check}>Check native Music</button></p>}
    <form noValidate onSubmit={async event => {
      event.preventDefault()
      if (locked || working.current) return
      if (!payload || (operation === 'compose' && draft.score_source !== 'generate')) { setError('Check music settings. Composition requires generated score mode.'); return }
      if (!discovery[operation] || !authorized()) { setError('Native Music is unavailable.'); return }
      const version = epoch.current, id = crypto.randomUUID()
      try { sessionStorage.setItem(storageKey, id) } catch { setError('Could not record request; nothing submitted.'); return }
      working.current = true; setBusy(true); setPending(id); setError(''); onExecution(null)
      try {
        const value = await api.nativeMusicSubmit(payload, operation, id, csrf)
        if (current(version)) { onExecution(value); window.location.hash = 'execution/' + value.id }
      } catch (failure) {
        if (current(version)) {
          if (failure instanceof HTTPFailure && [400,401,403,404,409,413,422,429].includes(failure.status)) {
            try { sessionStorage.removeItem(storageKey) } catch {}; setPending(null); setError('Request rejected. Check settings before retrying.')
          } else setError('Submission unconfirmed. Check previous request; no automatic retry.')
        }
      } finally { working.current = false; if (current(version)) setBusy(false) }
    }}>
      <label>Music operation<select aria-label="Native Music operation" disabled={locked} value={operation} onChange={event => setOperation(event.target.value as typeof operation)}><option value="compose">Compose ABC</option><option value="generate">Generate music</option></select></label>
      <YuE2NativeControls draft={draft} limits={limits} compositionOnly={operation === 'compose'} disabled={locked} onChange={setDraft} />
      {draft.score_source === "provided" && draft.abc.trim() && <MidiExport abc={draft.abc} includeABC />}
      <button className="primary" disabled={locked}>{operation === 'compose' ? 'Compose ABC' : 'Generate native music'}</button>
    </form>
    {pending && <button type="button" disabled={busy} onClick={() => recover(pending)}>Check native request</button>}
    {error && <p role="alert">{error}</p>}
    {execution && <div className="results"><h3>Native Music result</h3><p>{execution.state}</p>
      {['queued','running','cancel_requested','unknown'].includes(execution.state) && <button onClick={async () => { const version = epoch.current; try { const value = await api.cancel(execution.id, csrf); if (current(version)) onExecution(value) } catch { if (current(version)) setError('Cancellation unconfirmed.') } }}>Cancel native Music</button>}
      {execution.state === 'completed' && <><button onClick={async () => { const version = epoch.current; try { const value = await api.result(execution.id); if (current(version)) onExecution(value) } catch { if (current(version)) setError('Result unavailable.') } }}>Refresh native result</button>{execution.assets.map(asset => <article key={asset.id}><ResultPreview item={asset} /><a href={asset.downloadUrl}>Download {asset.mimeType === 'text/vnd.abc' ? 'ABC' : asset.mimeType === 'audio/wav' ? 'WAV' : 'metadata'}</a>{asset.mimeType === 'text/vnd.abc' && <><MidiExport abc={() => api.nativeMusicScore(asset.executionId, asset.id)} /><button type="button" disabled={locked} onClick={() => { void loadScore(asset) }}>Edit this ABC</button></>}</article>)}</>}
    </div>}
  </section>
}
