import { useState } from 'react'
import type { OmniInput } from './api'
import { ReferencePicker } from './WorkflowImage'

const rates = { '360p': 0.023, '720p': 0.070, '1080p': 0.104 }
const modes = {
  text: 'Prompt only', start: 'Start image', frames: 'Start and end images', references: 'Visual references',
}
type Mode = keyof typeof modes
type Slot = { id?: string; ready?: boolean; working?: boolean }

export default function OmniVideo({ csrf, locked, send, onWorking }: {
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
  const working = roles.some(role => slots[role]?.working)
  function update(role: string, changes: Slot) {
    setSlots(old => ({ ...old, [role]: { ...old[role], ...changes } }))
  }
  return <form noValidate onSubmit={async event => {
    event.preventDefault()
    if (locked || working) return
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
    <fieldset disabled={locked} onChange={() => confirm(false)}>
      <label>Source<select value={mode} disabled={working} onChange={e => {
        const next = e.target.value as Mode
        setMode(next); setSlots({}); report('')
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
      Google requests cannot be recalled.</p>
    <label><input type="checkbox" checked={confirmed} disabled={locked || working}
      onChange={e => confirm(e.target.checked)} /> Send the prompt and selected images to Google and pay for this clip.</label>
    {problem && <p role="alert">{problem}</p>}
    <button className="primary" disabled={locked || working}>Generate with Google</button>
  </form>
}
