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
  const [error, report] = useState('')
  const sending = useRef(false)
  useEffect(() => {
    if (!active) { report('') }
  }, [active])
  const change = (index: number, update: Slot) =>
    setSlots(old => old.map((slot, i) => i === index ? { ...slot, ...update } : slot))
  async function generate() {
    if (!active || busy || sending.current) return
    if (!prompt.trim()) return report('画像の説明や編集指示を入力してください。')
    if (slots.some(s => s.working || (s.id && !s.ready))) return report('参照画像の準備が完了してから生成してください。')
    sending.current = true
    report('')
    try {
      await submit({
        workflowId: 'nano-banana-3', prompt, image_size: size, aspect_ratio: aspect,
        transparent, references: slots.flatMap(s => s.id ? [s.id] : []), accept_google_charge: true,
      })
    } finally { sending.current = false }
  }
  return <details open className="panel nano-controls" hidden={!active}>
    <summary>Nano Banana 3 · Google Gemini · Paid</summary>
    <form className="editor" noValidate onSubmit={event => event.preventDefault()}>
      <label>画像の説明・編集指示<textarea rows={4} placeholder="どんな画像にしますか？" maxLength={4000} value={prompt}
        onChange={e => { setPrompt(e.target.value) }} /></label>
      <div className="row">
        <label>縦横比<select value={aspect} onChange={e => { setAspect(e.target.value) }}>
          {['1:1', '16:9', '9:16', '4:3', '3:4'].map(x => <option key={x}>{x}</option>)}
        </select></label>
        <label>解像度<select value={size} onChange={e => { setSize(e.target.value as Size) }}>
          {Object.keys(prices).map(x => <option key={x}>{x}</option>)}
        </select></label>
        <label><input type="checkbox" checked={transparent}
          onChange={e => { setTransparent(e.target.checked) }} /> 背景透過 PNG</label>
      </div>
      {slots.map((slot, i) => <ReferencePicker key={i} enabled disabled={busy} csrf={csrf}
        help="生成を確定したときだけ、選んだ画像をGoogleに送信します。" label={`参照画像 ${i + 1}（任意）`} inputId={slot.id}
        onChange={id => { change(i, { id, ready: false }) }}
        onBusy={working => change(i, { working })} onAvailability={ready => change(i, { ready })} />)}
      {slots.length < 4 && <button type="button" disabled={busy}
        onClick={() => setSlots(old => [...old, {}])}>＋ 参照画像を追加</button>}
      <p>出力の目安は1枚 USD {prices[size]}。入力などの料金は別途かかる場合があります。送信後は取り消せません。</p>
      {error && <p role="alert">{error}</p>}
      <button type="button" className="primary" disabled={!active || busy} onClick={generate}>{busy ? '送信中…' : 'Googleで有料生成'}</button>
    </form>
  </details>
}
