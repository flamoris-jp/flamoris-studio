import SharedMedia, { sources, type Draft } from './SharedMedia'
import { api } from './api'
import {
  labels,
  safeLabels,
  compose,
  DirectionTools,
  MaterialName,
  Tags,
  useStudioTools,
  type Material,
  type Settings,
} from './Direction'
import { useEffect, useRef, useState } from 'react'
import { ReferencePicker } from './WorkflowImage'

// Standard output at $30 / million tokens for 1120, 1680 and 3780 tokens.
// https://aistudio.google.com/docs/pricing#gemini-nano-banana-3
const prices = { '1K': '0.0336', '2K': '0.0504', '4K': '0.1134' }
type Size = keyof typeof prices
type Slot = Material & { id?: string; ready?: boolean; working?: boolean }

export default function NanoBanana({
  csrf,
  busy,
  submit,
  active = true,
  connected = true,
}: {
  csrf: string
  busy: boolean
  submit: (payload: unknown) => Promise<void>
  active?: boolean
  connected?: boolean
}) {
  const [prompt, setPrompt] = useState('')
  const [size, setSize] = useState<Size>('1K')
  const [aspect, setAspect] = useState('16:9')
  const [transparent, setTransparent] = useState(false)
  const [slots, setSlots] = useState<Slot[]>([{}])
  const [error, report] = useState('')
  const sending = useRef(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const studio = useStudioTools()
  const offer = studio?.offer?.kind === 'image' ? studio.offer : null
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const [preparing, prepare] = useState(false)
  const [mode, setMode] = useState('normal')
  const layers = mode === 'layers'
  const masked = mode === 'edit' || mode === 'clean'
  const locked = busy || preparing || slots.some((slot) => slot.working)
  const direction = compose(
    prompt,
    slots,
    layers
      ? 'Separate image 1 into 3 to 6 aligned full-canvas PNG layers. Return a reconstructed clean background first, then transparent isolated subjects and props in original positions and scale. Return one image per layer.'
      : mode === 'reframe'
        ? 'Extend image 1 to ' +
          aspect +
          ' by outpainting the surroundings. Preserve the subject and perspective.'
        : mode === 'clean'
          ? 'Remove the selected foreground. Reconstruct the hidden background naturally.'
          : masked
            ? 'Edit only the white area of the mask. Preserve all other pixels.'
            : '',
  )
  async function receive() {
    if (!offer?.file || locked) return
    prepare(true)
    report('')
    try {
      const base = await api.uploadInput(offer.file, csrf)
      if (!live.current) return
      const mask = offer.mask ? await api.uploadInput(offer.mask, csrf) : undefined
      if (!live.current) return
      setSlots([{ id: base.id, ready: false }, ...(mask ? [{ id: mask.id, ready: false }] : [])])
      setMode(offer.role === 'base' ? 'normal' : offer.role)
      if (offer.role === 'clean' || offer.role === 'reframe') setPrompt('')
      if (offer.role === 'clean' || offer.role === 'reframe') setTransparent(false)
      studio?.transfer(null)
    } catch {
      report('素材を準備できませんでした。画像のサイズと形式を確認してください。')
    } finally {
      prepare(false)
    }
  }

  const draft: Draft = {
    kind: 'image',
    prompt,
    aspect,
    resolution: size,
    mode,
    transparent: layers ? false : transparent,
    images: sources(slots),
  }
  function restore(d: Draft) {
    apply(d)
    setMode(d.mode)
    setSlots(d.images.length ? d.images.map((x) => ({ ...x, ready: false })) : [{}])
    report('')
  }
  function apply(v: Partial<Settings>) {
    const names = safeLabels(v.labels)
    if (names.length && !masked)
      setSlots((old) =>
        Array.from({ length: Math.max(old.length, names.length) }, (_, i) => ({ ...old[i], ...names[i] })),
      )
    if (typeof v.prompt === 'string') setPrompt(v.prompt)
    if (v.aspect && ['1:1', '16:9', '9:16', '4:3', '3:4'].includes(v.aspect)) setAspect(v.aspect)
    if (typeof v.resolution === 'string' && Object.hasOwn(prices, v.resolution)) setSize(v.resolution as Size)
    if (typeof v.transparent === 'boolean') setTransparent(v.transparent)
    if (!masked && (v.mode === 'normal' || v.mode === 'reframe' || v.mode === 'layers')) setMode(v.mode)
  }
  useEffect(() => {
    if (!active) {
      report('')
    }
  }, [active])
  const change = (index: number, update: Slot) =>
    setSlots((old) => old.map((slot, i) => (i === index ? { ...slot, ...update } : slot)))
  async function generate() {
    if (!active || !connected || locked || offer || sending.current) return
    if (layers && slots.filter((m) => m.id).length !== 1)
      return report('レイヤー分解する画像を1枚だけ選んでください。')
    if (direction.issue) return report(direction.issue)
    if (((masked || mode === 'reframe') && !slots[0].id) || (masked && !slots[1]?.id))
      return report('元画像と必要なマスクを指定してください。')
    if (!prompt.trim() && !layers && mode !== 'clean' && mode !== 'reframe')
      return report('画像の説明や編集指示を入力してください。')
    if (slots.some((s) => s.working || (s.id && !s.ready)))
      return report('参照画像の準備が完了してから生成してください。')
    sending.current = true
    report('')
    try {
      await submit({
        workflowId: 'nano-banana-3',
        direction: draft,
        prompt: direction.text,
        ...(masked ? { mask_edit: true } : {}),
        image_size: size,
        aspect_ratio: aspect,
        transparent: layers ? false : transparent,
        ...(layers ? { layers: true } : {}),
        references: slots.flatMap((s) => (s.id ? [s.id] : [])),
        accept_google_charge: true,
      })
    } finally {
      sending.current = false
    }
  }
  return (
    <details open className="panel nano-controls" hidden={!active}>
      <summary>Nano Banana 3 · Google Gemini · Paid</summary>
      <form className="editor" noValidate onSubmit={(event) => event.preventDefault()}>
        {offer && (
          <div className="reference-note">
            {offer.label} を元画像として読み込みます。現在の参照を置き換えます。
            <button type="button" disabled={locked} onClick={receive}>
              読み込む
            </button>
            <button type="button" disabled={preparing} onClick={() => studio?.transfer(null)}>
              戻る
            </button>
          </div>
        )}
        <Tags box={box} set={setPrompt} items={slots} />
        <label>
          画像の説明・編集指示
          <textarea
            ref={box}
            rows={4}
            placeholder="どんな画像にしますか？"
            maxLength={4000}
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value)
            }}
          />
        </label>
        <div className="row">
          <label>
            縦横比
            <select
              value={aspect}
              onChange={(e) => {
                setAspect(e.target.value)
              }}
            >
              {['1:1', '16:9', '9:16', '4:3', '3:4'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            解像度
            <select
              value={size}
              onChange={(e) => {
                setSize(e.target.value as Size)
              }}
            >
              {Object.keys(prices).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={!layers && transparent}
              disabled={layers}
              onChange={(e) => {
                setTransparent(e.target.checked)
              }}
            />{' '}
            背景透過 PNG
          </label>
        </div>
        {masked ? (
          <div className="row">
            {mode === 'clean' ? '背景を補完' : '部分修正'}
            <button
              type="button"
              disabled={locked}
              onClick={() => {
                setMode('normal')
                setSlots((old) => old.slice(0, 1))
              }}
            >
              マスクを外す
            </button>
          </div>
        ) : (
          <div className="brush-row">
            <button type="button" aria-pressed={layers} onClick={() => setMode(layers ? 'normal' : 'layers')}>
              自動レイヤー分解
            </button>
            <button
              type="button"
              aria-pressed={mode === 'reframe'}
              onClick={() => setMode(mode === 'reframe' ? 'normal' : 'reframe')}
            >
              元画像を指定比率に拡張
            </button>
          </div>
        )}
        {layers && (
          <p>
            元画像を1枚選び、縦横比を合わせてください。分けたい要素を指示できます。背景と透過前景を3〜6枚のPNGで出力します。
          </p>
        )}
        {slots.map((slot, i) => (
          <div key={i}>
            {slot.id && !masked && (
              <MaterialName
                item={slot}
                change={(patch) => change(i, patch)}
                rename={(a, b) => setPrompt((old) => old.replaceAll('【' + a + '】', () => '【' + b + '】'))}
              />
            )}
            <ReferencePicker
              enabled
              disabled={busy || preparing || masked}
              csrf={csrf}
              help="生成を確定したときだけ、選んだ画像をGoogleに送信します。"
              label={
                masked
                  ? i
                    ? '修正マスク'
                    : '元画像'
                  : (mode === 'reframe' || layers) && i === 0
                    ? '元画像'
                    : `参照画像 ${i + 1}（任意）`
              }
              inputId={slot.id}
              onChange={(id) => {
                change(i, { id, ready: false })
              }}
              onBusy={(working) => change(i, { working })}
              onAvailability={(ready) => change(i, { ready })}
            />
          </div>
        ))}
        {!layers && !masked && slots.length < 4 && (
          <button type="button" disabled={busy} onClick={() => setSlots((old) => [...old, {}])}>
            ＋ 参照画像を追加
          </button>
        )}
        <SharedMedia active={active} locked={locked || !!offer} csrf={csrf} draft={draft} restore={restore} />
        <DirectionTools
          active={active}
          apply={apply}
          locked={locked}
          issue={direction.issue}
          finalText={direction.text}
          settings={{ prompt, aspect, resolution: size, mode, transparent, labels: labels(slots) }}
          materials={slots
            .filter((m) => m.id)
            .map(
              (m, i) => direction.lines.find((l) => l.startsWith('Image ' + (i + 1))) || 'Image ' + (i + 1),
            )}
        />
        <p>
          出力の目安は1枚 USD {prices[size]}。
          {layers && `3〜6枚で USD ${(+prices[size] * 3).toFixed(4)}〜${(+prices[size] * 6).toFixed(4)}。`}
          入力などの料金は別途かかる場合があります。送信後は取り消せません。
        </p>
        {error && <p role="alert">{error}</p>}
        <button type="button" className="primary" disabled={!active || !connected || locked || !!offer} onClick={generate}>
          {busy ? '送信中…' : 'Googleで有料生成'}
        </button>
      </form>
    </details>
  )
}
