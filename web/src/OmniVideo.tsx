import { useEffect, useRef, useState } from 'react'
import { api, type Asset, type OmniInput } from './api'
import { ReferencePicker } from './WorkflowImage'

const rates = { '360p': 0.023, '720p': 0.070, '1080p': 0.104 }
const modes = {
  text: 'Prompt only', start: 'Start image', frames: 'Start and end images', references: 'Visual references',
}
type Mode = keyof typeof modes
type Slot = { id?: string; ready?: boolean; working?: boolean }

export default function OmniVideo({ csrf, locked, send, onWorking, frameOffer, onDismissFrame, authorized, active = true }: {
  active?: boolean; frameOffer?: Asset | null; onDismissFrame?: () => void; authorized?: () => boolean
  csrf: string; locked: boolean; send: (input: OmniInput) => Promise<void>; onWorking: (value: boolean) => void
}) {
  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState<Mode>('text')
  const [seconds, setSeconds] = useState(3)
  const [aspect, setAspect] = useState('16:9')
  const [resolution, setResolution] = useState<keyof typeof rates>('720p')
  const [confirmed, confirm] = useState(false)
  const [problem, report] = useState('')
  const [slots, setSlots] = useState<Record<string, Slot>>({})
  const roles = mode === 'text' ? [] : mode === 'references'
    ? ['reference_0', 'reference_1', 'reference_2', 'reference_3']
    : mode === 'frames' ? ['start_image', 'end_image'] : ['start_image']
  const [importing, setImporting] = useState(false)
  const attaching = useRef(false)
  const revision = useRef(0)
  useEffect(() => {
    confirm(false)
    report('')
    return () => { revision.current++ }
  }, [frameOffer, csrf])
  useEffect(() => { if (!active) confirm(false) }, [active])
  const working = importing || roles.some(role => slots[role]?.working)
  function update(role: string, changes: Slot) {
    setSlots(old => ({ ...old, [role]: { ...old[role], ...changes } }))
  }
  async function attach(role: 'start_image' | 'end_image') {
    if (!frameOffer || !active || locked || working || attaching.current || authorized?.() === false) return
    const version = revision.current
    const current = () => revision.current === version && authorized?.() !== false
    attaching.current = true
    setImporting(true); onWorking(true); confirm(false); report('')
    try {
      const input = await api.createInput(frameOffer.id, csrf)
      if (!current()) return
      if (!input.available || !input.id || (input.sourceAssetId && input.sourceAssetId !== frameOffer.id)) {
        report('The image is unavailable. Your existing frames are unchanged.')
        return
      }
      const paired = role === 'end_image' || mode === 'frames'
      setMode(paired ? 'frames' : 'start')
      if (paired) setSeconds(old => Math.min(old, 10))
      update(role, {id: input.id, ready: false})
      onDismissFrame?.()
    } catch {
      if (current()) report('Could not prepare this image. No video was requested.')
    } finally {
      attaching.current = false
      if (current()) { setImporting(false); onWorking(false) }
    }
  }
  return <form noValidate onSubmit={async event => {
    event.preventDefault()
    if (locked || working || !active || frameOffer || authorized?.() === false) return
    if (!prompt.trim()) return report('Describe the scene and motion.')
    const ids = roles.filter(role => slots[role]?.id)
    if (ids.some(role => !slots[role]?.ready) ||
      (mode === 'references' ? !ids.length : ids.length !== roles.length)) {
      return report('Choose the required images and wait for them to be ready.')
    }
    if (!confirmed) return report('Review and confirm the Google transfer and charge.')
    const imageInputs: Record<string, string> = {}
    ids.forEach((role, i) => { imageInputs[mode === 'references' ? 'reference_' + i : role] = slots[role]!.id! })
    report(''); confirm(false)
    await send({ workflowId: 'gemini-omni-1.2-flash', prompt, mode, duration: seconds,
      aspect_ratio: aspect, resolution, imageInputs, accept_google_charge: true })
  }}>
    <h2>Gemini Omni Flash · Paid video</h2>
    {frameOffer && <section aria-label="Use Image result">
      <strong>{frameOffer.displayName}</strong>
      <p>Choose a frame for this draft. This step stays in Studio and does not start generation.</p>
      <div className="row">
        <button type="button" disabled={locked || working} onClick={() => attach('start_image')}>
          {slots.start_image?.id ? 'Replace start image' : 'Use as start image'}</button>
        <button type="button" disabled={locked || working} onClick={() => attach('end_image')}>
          {slots.end_image?.id ? 'Replace end image' : 'Use as end image'}</button>
        <button type="button" disabled={importing} onClick={onDismissFrame}>Keep current draft</button>
      </div>
      {importing && <p role="status">Preparing the selected image…</p>}
    </section>}
    <fieldset disabled={locked || Boolean(frameOffer)} onChange={() => confirm(false)}>
      <label>Source<select value={mode} disabled={working} onChange={e => {
        const next = e.target.value as Mode
        setMode(next); report('')
        if (next === 'frames') setSeconds(Math.min(seconds, 10))
      }}>{Object.entries(modes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
      {roles.map(role => <ReferencePicker key={mode + role} enabled csrf={csrf}
        label={role === 'start_image' ? 'Start image' : role === 'end_image' ? 'End image' : 'Reference ' + (roles.indexOf(role) + 1)}
        help={mode === 'references' ? 'Select one to four images for appearance and style.' : 'Frame placement is guided by the prompt.'}
        disabled={locked || (working && !slots[role]?.working)} inputId={slots[role]?.id}
        onAvailability={ready => update(role, { ready })}
        onChange={id => { update(role, { id, ready: false }); confirm(false) }}
        onBusy={value => { update(role, { working: value }); onWorking(value) }} />)}
      <label>Scene, motion and sound<textarea maxLength={4000} value={prompt} onChange={e => setPrompt(e.target.value)} /></label>
      <div className="row">
        <label>Seconds<select value={seconds} onChange={e => setSeconds(Number(e.target.value))}>
          {Array.from({ length: mode === 'frames' ? 8 : 13 }, (_, i) => <option key={i}>{i + 3}</option>)}
        </select></label>
        <label>Aspect ratio<select value={aspect} onChange={e => setAspect(e.target.value)}>
          <option>16:9</option><option>9:16</option>
        </select></label>
        <label>Resolution<select value={resolution} onChange={e => setResolution(e.target.value as keyof typeof rates)}>
          <option>360p</option><option>720p</option><option value="1080p">1080p (upscaled)</option>
        </select></label>
      </div>
    </fieldset>
    <p>Estimated output USD {(rates[resolution] * seconds).toFixed(3)}. Input and other charges may apply.
      Google temporarily stores generated clips in its Files service for download. Sent requests cannot be recalled.</p>
    <label><input type="checkbox" checked={confirmed} disabled={locked || working}
      onChange={e => confirm(e.target.checked)} /> Send the prompt and selected images to Google and pay for this clip.</label>
    {problem && <p role="alert">{problem}</p>}
    <button className="primary" disabled={locked || working || Boolean(frameOffer)}>Generate with Google</button>
  </form>
}
