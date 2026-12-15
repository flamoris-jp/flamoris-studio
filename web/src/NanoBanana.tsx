import { useEffect, useRef, useState } from 'react'
import { ReferencePicker } from './WorkflowImage'

// Standard output at $30 / million tokens for 1120, 1680 and 3780 tokens.
// https://aistudio.google.com/docs/pricing#gemini-nano-banana-3
const prices = { '1K': '0.0336', '2K': '0.0504', '4K': '0.1134' }
type Size = keyof typeof prices
type Slot = { id?: string; ready?: boolean; working?: boolean }

export default function NanoBanana({ csrf, busy, submit, active = true }: {
  csrf: string; busy: boolean; submit: (payload: unknown) => Promise<void>; active?: boolean
}) {
  const [prompt, setPrompt] = useState('')
  const [size, setSize] = useState<Size>('1K')
  const [aspect, setAspect] = useState('16:9')
  const [transparent, setTransparent] = useState(false)
  const [slots, setSlots] = useState<Slot[]>([{}])
  const [accepted, confirm] = useState(false)
  const [error, report] = useState('')
  const sending = useRef(false)
  // App keeps the editor mounted per account. Consent never travels with the draft.
  useEffect(() => {
    if (!active) { confirm(false); report('') }
  }, [active])
  const change = (index: number, update: Slot) =>
    setSlots(old => old.map((slot, i) => i === index ? { ...slot, ...update } : slot))
  return <details className="panel" hidden={!active}>
    <summary>Nano Banana 3 · Google Gemini · Paid</summary>
    <form className="editor" noValidate onSubmit={async event => {
      event.preventDefault()
      if (!active || busy || sending.current) return
      if (!prompt.trim()) return report('Describe the image or edit first.')
      if (slots.some(s => s.working || (s.id && !s.ready))) return report('Check your references before sending.')
      if (!accepted) return report('Review the Google transfer and charge below.')
      sending.current = true
      report('')
      confirm(false)
      try {
        await submit({
          workflowId: 'nano-banana-3', prompt, image_size: size, aspect_ratio: aspect,
          transparent, references: slots.flatMap(s => s.id ? [s.id] : []), accept_google_charge: true,
        })
      } finally { sending.current = false }
    }}>
      <label>Describe the image or edit<textarea maxLength={4000} value={prompt}
        onChange={e => { setPrompt(e.target.value); confirm(false) }} /></label>
      <div className="row">
        <label>Aspect ratio<select value={aspect} onChange={e => { setAspect(e.target.value); confirm(false) }}>
          {['1:1', '16:9', '9:16', '4:3', '3:4'].map(x => <option key={x}>{x}</option>)}
        </select></label>
        <label>Resolution<select value={size} onChange={e => { setSize(e.target.value as Size); confirm(false) }}>
          {Object.keys(prices).map(x => <option key={x}>{x}</option>)}
        </select></label>
        <label><input type="checkbox" checked={transparent}
          onChange={e => { setTransparent(e.target.checked); confirm(false) }} /> Transparent PNG</label>
      </div>
      {slots.map((slot, i) => <ReferencePicker key={i} enabled disabled={busy} csrf={csrf}
        help="Selected images will be sent to Google only when you confirm generation." label={`Reference ${i + 1} (optional)`} inputId={slot.id}
        onChange={id => { change(i, { id, ready: false }); confirm(false) }}
        onBusy={working => change(i, { working })} onAvailability={ready => change(i, { ready })} />)}
      {slots.length < 4 && <button type="button" disabled={busy}
        onClick={() => setSlots(old => [...old, {}])}>Add reference</button>}
      <p>Estimated output USD {prices[size]} per image. Input and other charges may apply.
        Sent requests cannot be recalled.</p>
      <label><input type="checkbox" checked={accepted} disabled={!active || busy}
        onChange={e => confirm(e.target.checked)} /> Send this prompt and selected images to Google and pay for this request.</label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!active || busy}>{busy ? 'Submitting…' : 'Generate with Google'}</button>
    </form>
  </details>
}
