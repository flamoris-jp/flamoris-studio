import { useEffect, useRef, useState } from 'react'
import { api, type Execution, type ManagedInput, type VoiceInput } from './api'
import { ResultPreview } from './Gallery'

const terminal = ['completed', 'failed', 'cancelled', 'busy']
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const defaults = { mode: 'speech' as 'speech' | 'singing', diffusion_steps: '30', length_adjust: '1', inference_cfg_rate: '0.7', auto_f0_adjust: false, semi_tone_shift: '0' }
type Draft = typeof defaults
export function voicePayload(form: Draft, source: ManagedInput | null, reference: ManagedInput | null): VoiceInput | null {
  if (!source?.available || !reference?.available || source.mimeType !== 'audio/wav' || reference.mimeType !== 'audio/wav' || !uuid.test(source.id) || !uuid.test(reference.id)) return null
  const number = (key: 'diffusion_steps' | 'length_adjust' | 'inference_cfg_rate' | 'semi_tone_shift') => form[key].trim() ? Number(form[key]) : NaN
  const steps = number('diffusion_steps'), length = number('length_adjust'), cfg = number('inference_cfg_rate'), pitch = number('semi_tone_shift')
  if (!Number.isInteger(steps) || steps < 1 || steps > 100 || !Number.isFinite(length) || length < .75 || length > 1.25 || !Number.isFinite(cfg) || cfg < 0 || cfg > 1 || !Number.isInteger(pitch) || pitch < -12 || pitch > 12 || (form.mode === 'speech' && (pitch !== 0 || form.auto_f0_adjust))) return null
  return { sourceInputId: source.id, referenceInputId: reference.id, mode: form.mode, diffusion_steps: steps, length_adjust: length, inference_cfg_rate: cfg, semi_tone_shift: pitch, auto_f0_adjust: form.auto_f0_adjust }
}

export default function Voice({ csrf, accountKey, execution, onExecution, authorized }: { csrf: string; accountKey: string; execution: Execution | null; onExecution: (value: Execution | null) => void; authorized: () => boolean }) {
  const [form, setForm] = useState<Draft>(defaults)
  const [source, setSource] = useState<ManagedInput | null>(null), [reference, setReference] = useState<ManagedInput | null>(null)
  const [available, setAvailable] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const mounted = useRef(false), epoch = useRef(0), working = useRef(false)
  const storageKey = 'flamoris.voice.pending:' + accountKey
  const active = !!execution && !terminal.includes(execution.state)
  const current = (version: number) => mounted.current && epoch.current === version && authorized()
  const payload = voicePayload(form, source, reference)
  async function check() {
    const version = epoch.current
    try { const result = await api.voiceDiscovery(); if (current(version)) setAvailable(result.available === true) }
    catch { if (current(version)) setAvailable(false) }
  }
  async function recover(id: string) {
    const version = epoch.current
    try { const value = await api.voiceRequest(id); if (current(version)) { onExecution(value); setError('') } }
    catch { if (current(version)) setError('Previous request is unconfirmed. No resubmission was made.') }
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
  async function upload(file: File | undefined, set: (value: ManagedInput | null) => void) {
    if (!file || working.current) return
    const version = epoch.current
    working.current = true; setBusy(true); set(null); setError('')
    try {
      const input = await api.uploadReferenceAudio(file, csrf)
      if (!input.available || input.mimeType !== 'audio/wav') throw new Error('WAV unavailable.')
      if (current(version)) set(input)
    } catch { if (current(version)) setError('Could not upload WAV.') }
    finally { working.current = false; if (current(version)) setBusy(false) }
  }
  const locked = busy || active || !!pending
  return <section className="panel"><h2>SeedVC voice conversion</h2><p>Convert speech or singing using a voice recording you have permission to use.</p>
    {!available && <p role="status">SeedVC is unavailable. <button type="button" onClick={check}>Check again</button></p>}
    <form onSubmit={async event => {
      event.preventDefault()
      if (!payload || !available || locked || working.current) return
      const version = epoch.current, id = crypto.randomUUID()
      try { sessionStorage.setItem(storageKey, id) } catch { setError('Could not record request; nothing submitted.'); return }
      working.current = true; setBusy(true); setPending(id); setError('')
      onExecution(null)
      try {
        const value = await api.voiceSubmit(payload, id, csrf)
        if (current(version)) { onExecution(value); window.location.hash = 'execution/' + value.id }
      } catch { if (current(version)) setError('Submission unconfirmed. Check previous request; no automatic retry.') }
      finally { working.current = false; if (current(version)) setBusy(false) }
    }}>
      <fieldset disabled={locked || !available}>
        <label>Source WAV<input type="file" accept=".wav,audio/wav" onChange={event => { void upload(event.target.files?.[0], setSource) }} /></label>
        <small>{source?.available ? 'Source ready' : '0.5–30 seconds, PCM16 WAV'}</small>
        <label>Reference WAV<input type="file" accept=".wav,audio/wav" onChange={event => { void upload(event.target.files?.[0], setReference) }} /></label>
        <small>{reference?.available ? 'Reference ready' : '1–25 seconds, PCM16 WAV'}</small>
        <label>Mode<select value={form.mode} onChange={event => setForm(old => ({ ...old, mode: event.target.value as Draft['mode'], auto_f0_adjust: false, semi_tone_shift: '0' }))}><option value="speech">Speech</option><option value="singing">Singing (F0)</option></select></label>
        <div className="fields">{([['diffusion_steps','Diffusion steps',1,100,1],['length_adjust','Length multiplier',.75,1.25,.01],['inference_cfg_rate','CFG',0,1,.01],['semi_tone_shift','Pitch shift',-12,12,1]] as const).map(([key,label,min,max,step]) => <label key={key}>{label}<input type="number" min={min} max={max} step={step} value={form[key]} disabled={key === 'semi_tone_shift' && form.mode !== 'singing'} onChange={event => setForm(old => ({ ...old, [key]: event.target.value }))} /></label>)}</div>
        <label><input type="checkbox" disabled={form.mode !== 'singing'} checked={form.auto_f0_adjust} onChange={event => setForm(old => ({ ...old, auto_f0_adjust: event.target.checked }))} />Automatic F0 adjustment</label>
      </fieldset>
      <button className="primary" disabled={!available || !payload || locked}>Convert voice</button>
    </form>
    {pending && <button type="button" disabled={busy} onClick={() => recover(pending)}>Check previous request</button>}
    {error && <p role="alert">{error}</p>}
    {execution && <div className="results"><h3>Result</h3><p>{execution.state}</p>
      {['queued','running','cancel_requested','unknown'].includes(execution.state) && <button onClick={async () => { const version = epoch.current; try { const value = await api.cancel(execution.id, csrf); if (current(version)) onExecution(value) } catch { if (current(version)) setError('Cancellation unconfirmed.') } }}>Request cancellation</button>}
      {execution.state === 'completed' && <><button onClick={async () => { const version = epoch.current; try { const value = await api.result(execution.id); if (current(version)) onExecution(value) } catch { if (current(version)) setError('Result unavailable.') } }}>Refresh result</button>{execution.assets.map(asset => <article key={asset.id}><ResultPreview item={asset} /><a href={asset.downloadUrl}>Download WAV</a></article>)}</>}
    </div>}
  </section>
}
