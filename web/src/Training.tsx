import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import './training.css'

type Dataset = { name: string; kind: 'image' | 'music' }
type Receipt = Dataset & { id: string; created: string; count: number }
type Index = { datasets: Dataset[]; recent: Receipt[] }
type Source = { id: string; name: string; bytes: number; roles: string[] }
type Row = Source & { selected: boolean; allow_missing: boolean; caption: string; x: number; y: number; side: number }
const missing = (row: Source) => ['lyrics', 'style'].filter(role => !row.roles.includes(role))
const errors: Record<number, string> = {
  403: 'Training access is unavailable. Check your session and dataset permissions.',
  409: 'The dataset changed. Reload sources and check your selection.',
  413: 'Dataset or file size exceeds the intake limit.',
  422: 'Check the name, captions, crop boundaries and missing track metadata.',
  429: 'The intake folder is full. Contact the operator.',
}

export default function Training({ active, csrf }: { active: boolean; csrf: string }) {
  const [index, setIndex] = useState<Index>()
  const [dataset, choose] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [note, tell] = useState('')
  const [busy, lock] = useState(false)
  const [refresh, reload] = useState(0)
  const sending = useRef(false)
  const kind = index?.datasets.find(d => d.name === dataset)?.kind
  const image = kind === 'image'
  const selected = rows.filter(row => row.selected)
  const limit = image ? 32 : 100

  useEffect(() => {
    if (!active) return
    let live = true
    api.trainingIndex<Index>().then(value => {
      if (live) setIndex(value)
    }).catch(e => { if (live) tell(errors[e.status] || 'Cannot load training intake.') })
    return () => { live = false }
  }, [active, refresh])

  useEffect(() => {
    if (!dataset || !kind) return
    let live = true
    setRows([])
    tell('Reading dataset…')
    api.trainingSources<Source[]>(dataset, kind).then(items => {
      if (!live) return
      setRows(items.map(item => ({ ...item, selected: false, caption: '', allow_missing: false, x: 0, y: 0, side: 512 })))
      tell(items.length ? '' : 'No supported files found.')
    }).catch(e => { if (live) tell(errors[e.status] || 'Cannot read dataset.') })
    return () => { live = false }
  }, [dataset, kind, refresh])

  function update(id: string, values: Partial<Row>) {
    setRows(old => old.map(row => row.id === id ? { ...row, ...values } : row))
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending.current || !kind || !active) return
    if (!selected.length || selected.length > limit) return tell('Select 1–' + limit + ' files.')
    const fields = new FormData(event.currentTarget)
    const items = selected.map(({ id, caption, x, y, side, allow_missing }) =>
      image ? { id, caption, x, y, side } : { id, allow_missing })
    const params = image ? {
      checkpoint: fields.get('checkpoint'), preview: fields.get('preview'),
      rank: Number(fields.get('rank')), steps: Number(fields.get('steps')),
      seed: Number(fields.get('seed')), resolution: Number(fields.get('resolution')),
    } : {}
    sending.current = true
    lock(true)
    tell('Verifying sources and saving request…')
    try {
      const result = await api.trainingSubmit<Receipt>({ kind, dataset, name: fields.get('name'), items, ...params }, csrf)
      setIndex(old => old && { ...old, recent: [result, ...old.recent.filter(r => r.id !== result.id)].slice(0, 30) })
      tell('Received for review · ' + result.id)
    } catch (e) {
      tell(errors[(e as {status: number}).status] || 'Receipt unknown. Check recent requests before submitting again.')
    } finally {
      sending.current = false
      lock(false)
    }
  }

  return <section className="training">
    <h2>Image &amp; YuE2</h2>
    <p>Submit a dataset for operator review. Training starts separately.</p>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <label>Dataset<select value={dataset} onChange={e => { choose(e.target.value); setRows([]); tell('') }}>
          <option value="">Choose a folder</option>
          {index?.datasets.map(d => <option key={d.name} value={d.name}>{d.kind === 'music' ? 'YuE2' : 'Image'} · {d.name}</option>)}
        </select></label>
        <button type="button" onClick={() => reload(v => v + 1)}>Reload and reset selection</button>
        {kind && <div key={dataset}>
          <label>Training name<input name="name" required maxLength={80} placeholder="Letters, numbers, spaces, . _ ( ) -" /></label>
          {image && <>
            <label>Checkpoint<input required name="checkpoint" placeholder="model.safetensors" /></label>
            <label>Preview prompt<input required name="preview" maxLength={512} /></label>
            <div className="training-options">
              <label>Resolution<select name="resolution" defaultValue="512">{[256,512,768,1024].map(n => <option key={n}>{n}</option>)}</select></label>
              <label>Rank<input type="number" name="rank" min={1} max={4} defaultValue={2} required /></label>
              <label>Steps<input type="number" name="steps" min={1} max={480} defaultValue={96} required /></label>
              <label>Seed<input type="number" name="seed" min={0} max={4294967295} defaultValue={42} required /></label>
            </div>
            <p>One square crop per image in source pixels. Captions and preview cannot contain slashes or colons.</p>
          </>}
          <button type="button" onClick={() => setRows(rows.map((r,i) => ({ ...r, selected: i < limit })))}>Select first {Math.min(limit, rows.length)}</button>
          <button type="button" onClick={() => setRows(rows.map(r => ({ ...r, selected: false })))}>Clear</button>
          <div className="training-list">
            {rows.map(r => <article key={r.id}>
              <label><input type="checkbox" checked={r.selected} onChange={e => update(r.id, { selected: e.target.checked })} /> {r.name} · {(r.bytes / 1048576).toFixed(1)} MiB</label>
              {!image && <small>{r.roles.join(' · ')} {missing(r).length ? ' · Missing ' + missing(r).join(', ') : ''}</small>}
              {r.selected && (image ? <>
                <label>Caption<input required maxLength={512} value={r.caption} onChange={e => update(r.id, { caption: e.target.value })} /></label>
                <div className="training-options">{(['x','y','side'] as const).map(k => <label key={k}>{k}
                  <input type="number" required min={k === 'side' ? 32 : 0} max={k === 'side' ? 2048 : 4095}
                    value={Number.isNaN(r[k]) ? '' : r[k]} onChange={e => update(r.id, { [k]: e.target.valueAsNumber })} />
                </label>)}</div>
              </> : missing(r).length > 0 && <label><input type="checkbox" required checked={r.allow_missing}
                onChange={e => update(r.id, { allow_missing: e.target.checked })} /> Include with missing metadata</label>)}
            </article>)}
          </div>
          <button type="submit" className="primary">{busy ? 'Verifying…' : 'Submit for review'} · {selected.length}/{limit}</button>
        </div>}
      </fieldset>
    </form>
    <p role="status">{note}</p>
    <h3>Recent receipts</h3>
    {index?.recent.map(r => <article key={r.id}>{r.name} · {r.kind === 'image' ? 'Image' : 'YuE2'} · {r.count} files · {new Date(r.created).toLocaleString()}<br/><code>{r.id}</code></article>)}
  </section>
}
