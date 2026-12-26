import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import MidiExport from './MidiExport'
import './training.css'
const batch = 'sheetsage2-batch-v1'
const plan = 'yue2-planner-v1'
const compose = 'yue2-compose-v1'
const sing = 'yue2-singing-v1'
const hear = 'yue2-audition-v1'
const actions: Record<string,string> = { [sing]: "Start singing training", [hear]: "Render audition", [batch]: 'Transcribe with SheetSage2', [plan]: 'Start composer training', [compose]: 'Compose ABC', 'yue2-acoustic-v1': 'Start acoustic training' }

type Dataset = { name: string; kind: 'image' | 'music'; start?: boolean }
type Receipt = Dataset & { id: string; profile: string; tracks: string[]; created: string; count: number; dataset: string; settings: Record<string, string | number> }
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
  const [target, setTarget] = useState('composer')
  function saved(result: Receipt) {
    setIndex(old => old && { ...old, recent: [result, ...old.recent.filter(r => r.id !== result.id)].slice(0, 30) })
  }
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
    } : target === 'composer' ? { target } : {
      target, rank: Number(fields.get('rank')), steps: Number(fields.get('steps')),
      seed: Number(fields.get('seed')), seconds: Number(fields.get('seconds')),
    }
    sending.current = true
    lock(true)
    tell('Verifying sources and saving request…')
    try {
      const result = await api.trainingSubmit<Receipt>({ kind, dataset, name: fields.get('name'), items, ...params }, csrf)
      saved(result)
      tell('Ready for review · ' + result.id)
    } catch (e) {
      tell(errors[(e as {status: number}).status] || 'Receipt unknown. Check recent requests before submitting again.')
    } finally {
      sending.current = false
      lock(false)
    }
  }

  return <section className="training">
    <h2>Image &amp; YuE2</h2>
    <p>Save a dataset and start each stage from its receipt. For music, transcribe first and review scores before training.</p>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <label>Dataset<select value={dataset} onChange={e => { choose(e.target.value); setTarget("composer"); setRows([]); tell('') }}>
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
          {!image && <>
            <label>Music target<select value={target} onChange={e => setTarget(e.target.value)}>
              <option value="composer">Composer · SheetSage2 → ABC → YuE2 LoRA</option>
              <option value="acoustic">Acoustic LoRA · experimental</option>
            </select></label>
            {target === 'composer' ? <p>Up to 100 tracks, 10 minutes each. Review notation and edit lyrics or style before fitting the ABC output layer. MIDI uses written notes only.</p> : <>
            <p>YuE2 acoustic LoRA · One seeded excerpt per track, conditioned on style and lyrics. The semantic model stays frozen. Markdown notes are not used as lyrics.</p>
            <div className="training-options">
              <label>Seconds per track<input name="seconds" type="number" min={2} max={20} defaultValue={8} required /></label>
              <label>Rank<input name="rank" type="number" min={1} max={8} defaultValue={2} required /></label>
              <label>Steps<input name="steps" type="number" min={1} max={1000} defaultValue={96} required /></label>
              <label>Seed<input name="seed" type="number" min={0} max={4294967295} defaultValue={42} required /></label>
            </div>
          </>}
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
          <button type="submit" className="primary">{busy ? 'Verifying…' : 'Save dataset'} · {selected.length}/{limit}</button>
        </div>}
      </fieldset>
    </form>
    <p role="status">{note}</p>
    <h3>Recent receipts</h3>
    {index?.recent.map(r => <Run key={r.id} receipt={r} saved={saved} active={active} csrf={csrf}
      enabled={index.datasets.some(d => d.name === r.dataset && d.kind === r.kind && d.start)} />)}
  </section>
}

type Result = { tracks?: string[]; abc?: string; status: string; job_id?: string; output?: string; sha256?: string; reason?: string }
function Run({ receipt: r, active, enabled, csrf, saved }: { saved: (r: Receipt) => void; receipt: Receipt; active: boolean; enabled: boolean; csrf: string }) {
  const [result, setResult] = useState<Result>()
  const [waiting, wait] = useState(false)
  const [message, tell] = useState('')
  const pending = useRef(false)
  async function run(start: boolean) {
    if (pending.current || !active || (start && !enabled)) return
    pending.current = true
    wait(true)
    tell(start ? 'Checking request and reserving resources…' : 'Checking status…')
    try {
      const response = start ? await api.trainingStart<Result>(r.id, csrf) : await api.trainingStatus<Result>(r.id)
      setResult(response)
      tell(response.status === 'unknown' ? 'Awaiting operator reconciliation. Do not resubmit.' : '')
    } catch (e) {
      if ((e as {status: number}).status === 409) tell('Generation busy. Try again when the current job finishes.')
      else {
        setResult({ status: 'unknown' })
        tell('Check status before trying again. Verify Controller access with the operator.')
      }
    } finally {
      pending.current = false
      wait(false)
    }
  }
  useEffect(() => {
    if (!active || !['preparing','queued','running'].includes(result?.status ?? '')) return
    const timer = setInterval(() => void run(false), 8000)
    return () => clearInterval(timer)
  }, [active, result?.status])
  return <article>
    <strong>{r.name}</strong> · {r.kind === 'image' ? 'Image' : r.profile} · {r.dataset} · {r.count ? r.count + ' files' : r.profile === hear ? 'WAV' : 'ABC'} · {new Date(r.created).toLocaleString()}
    <p>{Object.entries(r.settings ?? {}).map(([k,v]) => k + ' ' + v).join(' · ')}</p>
    <code>{r.id}</code><br/>
    {enabled && (!result || result.status === 'not_started') &&
      <button className="primary" disabled={waiting} onClick={() => void run(true)}>{actions[r.profile] || 'Start training'}</button>}
    {!enabled && <small>Training disabled for this folder. </small>}
    <button disabled={waiting} onClick={() => void run(false)}>Check status</button>
    <div role="status">{message || result?.status} {result?.reason} {result?.job_id}</div>
    {result?.tracks?.map((state,i) => <small key={i}>{r.tracks[i]} · {state}<br/></small>)}
    {result?.status === 'completed' && (r.profile === batch || r.profile === plan || r.profile === sing) &&
      <Next r={r} states={result.tracks ?? []} saved={saved} csrf={csrf} enabled={active && enabled} />}
    {r.profile === hear && result?.status === 'completed' && <div>
      <audio controls preload="none" src={'/api/training/' + r.id + '/audio'} />
      <a href={'/api/training/' + r.id + '/audio'} download={r.name + '.wav'}>Download audition WAV</a>
    </div>}
    {result?.abc && <Score initial={result.abc} name={r.name} />}
    {result?.output && <p>Saved · {result.output}<br/>SHA-256 · {result.sha256}</p>}
  </article>
}

function Score({initial,name}: {initial:string; name:string}) {
  const [abc, edit] = useState(initial)
  return <><label>Generated ABC<textarea rows={10} maxLength={32768} value={abc} onChange={e => edit(e.target.value)} /></label>
    <MidiExport abc={abc} name={name} includeABC /></>
}

type Fields = { abc: string; lyrics: string; style: string }
function Next({r,states,saved,csrf,enabled}: {
  r: Receipt; states: string[]; saved: (r:Receipt) => void; csrf:string; enabled:boolean
}) {
  const learn = r.profile === batch
  const audition = r.profile === sing
  const [singing, setSinging] = useState(false)
  const ready = states.flatMap((s,i) => s === 'ready' ? [i] : [])
  const [chosen, select] = useState(ready)
  const [original, cache] = useState<Record<number,Fields>>({})
  const [edits, change] = useState<Record<number,Partial<Fields>>>({})
  const [busy, lock] = useState(false)
  const [note, tell] = useState('')
  async function load(i:number) {
    lock(true)
    tell('')
    try {
      const value = await api.trainingScore<Fields>(r.id,i)
      cache(old => ({...old,[i]:value}))
    } catch { tell('Cannot load score.') }
    finally { lock(false) }
  }
  async function submit(e:React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || !enabled) return
    const data = new FormData(e.currentTarget)
    const common = {name:data.get('name'),seed:Number(data.get('seed'))}
    const request = learn ? {...common,...(singing ? {target:'singing'} : {}),rank:Number(data.get('rank')),steps:Number(data.get('steps')),
      context:Number(data.get('context')),items:chosen.map(index => ({index,...edits[index]}))}
      : {...common,...(audition ? {abc:data.get('abc'),seconds:Number(data.get('seconds'))} : {}),style:data.get('style'),lyrics:data.get('lyrics'),strength:Number(data.get('strength'))}
    lock(true)
    tell('')
    try {
      const receipt = await api.trainingDerive<Receipt>(r.id,request,csrf)
      saved(receipt)
      tell('Saved. Start from the top receipt · ' + receipt.id)
    } catch (e) { tell(errors[(e as { status:number }).status] || 'Could not save. Check recent receipts.') }
    finally { lock(false) }
  }
  return <form onSubmit={submit}><fieldset disabled={busy}>
    <legend>{learn ? 'Review scores · ' + chosen.length + ' selected' : audition ? 'Audition singing with this LoRA' : 'Compose with this LoRA'}</legend>
    {learn ? <>
      <label>Training target<select value={singing ? 'singing' : 'composer'} onChange={e => setSinging(e.target.value === 'singing')}>
        <option value="composer">Composer · ABC</option>
        <option value="singing">Singing &amp; pronunciation · experimental</option>
      </select></label>
      {singing && <p>Use vocal tracks only. Review lyrics as sung, including repetitions and readings. Whole-mix tokens capture accompaniment too. No phoneme alignment. Start with one short song and two steps. Requires the singing grant and local semantic encoder.</p>}
      <button type="button" onClick={() => select(ready)}>Select ready</button>
      <button type="button" onClick={() => select([])}>Clear selection</button>
      <div className="training-list">{ready.map(i => {
        const fields = {...original[i],...edits[i]}
        return <article key={i}>
          <label><input type="checkbox" checked={chosen.includes(i)} onChange={e =>
            select(e.target.checked ? [...chosen,i] : chosen.filter(j => j !== i))} /> {r.tracks[i]}</label>
          {!original[i] ? <button type="button" onClick={() => load(i)}>Review ABC</button> : <details open>
            <summary>Edit score and metadata</summary>
            {(['abc','style','lyrics'] as const).map(k => <label key={k}>{singing && k === 'lyrics' ? 'Lyrics as sung' : k}
              <textarea rows={k === 'abc' ? 8 : 2} required={chosen.includes(i) && (k === 'abc' || (singing && k === 'lyrics'))}
                maxLength={{abc:32768,style:1024,lyrics:4096}[k]} value={fields[k]} onChange={e => {
                  const value = e.target.value
                  change(old => ({...old,[i]:{...old[i],[k]:value === original[i][k] ? undefined : value}}))
                }}/></label>)}
            <MidiExport abc={fields.abc} name={r.tracks[i].split('/').pop()} includeABC />
          </details>}
        </article>
      })}</div>
      <div key={String(singing)} className="training-options">
        <label>Rank<input name="rank" type="number" min={1} max={16} defaultValue={singing ? 2 : 4} required /></label>
        <label>Steps<input name="steps" type="number" min={Math.max(1,chosen.length)} max={1000} defaultValue={singing ? Math.max(2,chosen.length) : Math.max(96,ready.length)} required /></label>
        <label>Context<input name="context" type="number" min={512} max={8192} defaultValue={4096} required /></label>
      </div>
    </> : <>
      <label>Style<input name="style" maxLength={1024} required /></label>
      {audition && <>
        <label>ABC score · paste a short section<textarea name="abc" maxLength={32768} rows={6} required /></label>
        <label>Seconds<input type="number" name="seconds" min={8} max={30} defaultValue={12} required /></label>
        <p>Use the same score, lyrics, style and seed at strengths 0 and 1 to compare.</p>
      </>}
      <label>{audition ? 'Lyrics as sung' : 'Lyrics'}<textarea required={audition} name="lyrics" maxLength={4096} rows={5} /></label>
      <label>LoRA strength · 0 for baseline<input type="number" name="strength" min={0} max={1.5} step={0.05} defaultValue={1} required /></label>
    </>}
    <label>Seed<input name="seed" type="number" min={0} max={4294967295} defaultValue={42} required /></label>
    <label>Request name<input name="name" maxLength={80} required /></label>
    <button disabled={!enabled || (learn && !chosen.length)}>{learn ? singing ? 'Save singing training' : 'Save composer training' : audition ? 'Save audition' : 'Save composition'}</button>
  </fieldset><p role="status">{note}</p></form>
}
