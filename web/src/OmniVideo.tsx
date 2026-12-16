import SharedMedia, { sources, type Draft } from './SharedMedia'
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
import { api, type Asset, type OmniInput } from './api'
import { ReferencePicker } from './WorkflowImage'

const rates = { '360p': 0.023, '720p': 0.07, '1080p': 0.104 }
const modes = {
  text: 'テキストのみ',
  start: '開始画像',
  frames: '開始画像と終了画像',
  references: '参照画像',
  storyboard: '絵コンテ（2〜4枚）',
  motion: '動画の動きを参照',
  edit: '動画を編集',
  extend: '続きを作る',
}
type Mode = keyof typeof modes
type Slot = Material & { id?: string; ready?: boolean; working?: boolean }

export default function OmniVideo({
  csrf,
  locked,
  send,
  onWorking,
  frameOffer,
  onDismissFrame,
  authorized,
  active = true,
}: {
  active?: boolean
  frameOffer?: Asset | null
  onDismissFrame?: () => void
  authorized?: () => boolean
  csrf: string
  locked: boolean
  send: (input: OmniInput) => Promise<void>
  onWorking: (value: boolean) => void
}) {
  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState<Mode>('text')
  const [seconds, setSeconds] = useState(3)
  const [aspect, setAspect] = useState('16:9')
  const [resolution, setResolution] = useState<keyof typeof rates>('1080p')
  const [problem, report] = useState('')
  const [slots, setSlots] = useState<Record<string, Slot>>({})
  const studio = useStudioTools()
  const offer = studio?.offer?.kind === 'video' ? studio.offer : null
  const box = useRef<HTMLTextAreaElement>(null)
  const [silent, mute] = useState(false)
  const [clip, setClip] = useState<{ id: string; label: string }>()
  const [videoName, setVideoName] = useState('参照動画')
  const needsClip = ['motion', 'edit', 'extend'].includes(mode)
  const maxSeconds = (key: Mode) => (['frames', 'extend', 'storyboard'].includes(key) ? 10 : 15)
  const series = ['references', 'storyboard', 'motion'].includes(mode)
  const roles = series
    ? Array.from({ length: mode === 'motion' ? 3 : 4 }, (_, i) => 'reference_' + i)
    : mode === 'start'
      ? ['start_image']
      : mode === 'frames'
        ? ['start_image', 'end_image']
        : []
  const materials = roles.map((r) => slots[r] ?? {})
  const named = needsClip && clip ? [...materials, { id: clip.id, name: videoName }] : materials
  const direction = compose(prompt, materials)
  const clipLine = needsClip && clip && videoName.trim() ? 'Video = 【' + videoName.trim() + '】' : ''
  const issue = compose(prompt, named).issue
  const instructions = [clipLine, direction.text].filter(Boolean).join('\n')
  const prefix = {
    text: '',
    start: 'Use the supplied image as the first frame. ',
    frames: 'Interpolate from the first image to the second as the last frame. ',
    references: 'Use these images as visual references, not fixed keyframes. ',
    storyboard: 'Animate through the supplied keyframes in order. ',
    motion: 'Use the video to guide motion and camera for a new shot. ',
    edit: 'Edit the attached video. ',
    extend: 'Extend this video seamlessly at the end. ',
  }[mode]
  function rename(a: string, b: string) {
    setPrompt((old) => old.replaceAll('【' + a + '】', () => '【' + b + '】'))
  }
  function apply(v: Partial<Settings>) {
    if (typeof v.prompt === 'string') setPrompt(v.prompt)
    const next = typeof v.mode === 'string' && Object.hasOwn(modes, v.mode) ? (v.mode as Mode) : mode
    const names = safeLabels(v.labels)
    if (names.length) {
      const targets =
        next === 'frames'
          ? ['start_image', 'end_image']
          : next === 'start'
            ? ['start_image']
            : ['motion', 'references', 'storyboard'].includes(next)
              ? Array.from({ length: next === 'motion' ? 3 : 4 }, (_, i) => 'reference_' + i)
              : []
      setSlots((old) => ({
        ...old,
        ...Object.fromEntries(targets.map((r, i) => [r, { ...old[r], ...names[i] }])),
      }))
      if (['motion', 'edit', 'extend'].includes(next)) setVideoName(names[targets.length]?.name || '参照動画')
    }
    setMode(next)
    if (v.aspect === '16:9' || v.aspect === '9:16') setAspect(v.aspect)
    if (typeof v.resolution === 'string' && Object.hasOwn(rates, v.resolution))
      setResolution(v.resolution as keyof typeof rates)
    if (typeof v.silent === 'boolean') mute(v.silent)
    setSeconds(
      Math.min(
        maxSeconds(next),
        v.duration && Number.isInteger(v.duration) && v.duration >= 3 ? v.duration : seconds,
      ),
    )
  }
  const [importing, setImporting] = useState(false)
  const attaching = useRef(false)
  const revision = useRef(0)
  useEffect(() => {
    report('')
    return () => {
      revision.current++
    }
  }, [frameOffer, csrf])
  const working = importing || roles.some((role) => slots[role]?.working)
  function update(role: string, changes: Slot) {
    setSlots((old) => ({ ...old, [role]: { ...old[role], ...changes } }))
  }
  async function attach(role: 'start_image' | 'end_image') {
    if (!frameOffer || !active || locked || working || attaching.current || authorized?.() === false) return
    const version = revision.current
    const current = () => revision.current === version && authorized?.() !== false
    attaching.current = true
    setImporting(true)
    onWorking(true)
    report('')
    try {
      const input = await api.createInput(frameOffer.id, csrf)
      if (!current()) return
      if (!input.available || !input.id || (input.sourceAssetId && input.sourceAssetId !== frameOffer.id)) {
        report('The image is unavailable. Your existing frames are unchanged.')
        return
      }
      const paired = role === 'end_image' || mode === 'frames'
      setMode(paired ? 'frames' : 'start')
      if (paired) setSeconds((old) => Math.min(old, 10))
      update(role, { id: input.id, ready: false })
      onDismissFrame?.()
    } catch {
      if (current()) report('Could not prepare this image. No video was requested.')
    } finally {
      attaching.current = false
      if (current()) {
        setImporting(false)
        onWorking(false)
      }
    }
  }
  async function receive(file?: File) {
    if (locked || working || attaching.current || authorized?.() === false || !active) return
    const source = file ? { file, role: mode, label: file.name, assetId: undefined } : offer
    if (!source) return
    const frame = source.role === 'start_image' || source.role === 'end_image'
    attaching.current = true
    setImporting(true)
    onWorking(true)
    report('')
    const version = revision.current
    try {
      const input = source.assetId
        ? await api.createInput(source.assetId, csrf)
        : frame
          ? await api.uploadInput(source.file!, csrf)
          : await api.uploadVideo(source.file!, csrf)
      if (version !== revision.current || authorized?.() === false) return
      if (
        !input.available ||
        !input.id ||
        (source.assetId && input.sourceAssetId && source.assetId !== input.sourceAssetId) ||
        (!frame && input.mimeType !== 'video/mp4')
      )
        throw Error()
      if (frame) {
        update(source.role, { id: input.id, ready: false })
        apply({ mode: source.role === 'end_image' || mode === 'frames' ? 'frames' : 'start' })
      } else {
        setClip({ id: input.id, label: source.label })
        apply({ mode: source.role })
      }
      if (!file) studio?.transfer(null)
    } catch {
      if (version === revision.current) report('素材を準備できません。形式・長さ・サイズを確認してください。')
    } finally {
      attaching.current = false
      if (version === revision.current) {
        setImporting(false)
        onWorking(false)
      }
    }
  }

  const draft: Draft = {
    kind: 'video',
    mode,
    aspect,
    prompt,
    resolution,
    duration: seconds,
    silent,
    images: sources(materials),
    clip: needsClip && clip ? { id: clip.id, name: videoName.trim() } : undefined,
  }
  function restore(d: Draft) {
    apply(d)
    const keys =
      d.mode === 'frames'
        ? ['start_image', 'end_image']
        : d.mode === 'start'
          ? ['start_image']
          : d.images.map((_, i) => 'reference_' + i)
    setSlots(Object.fromEntries(d.images.map((x, i) => [keys[i], { ...x, ready: false }])))
    setClip(d.clip?.id ? { id: d.clip.id, label: d.clip.name || '参照動画' } : undefined)
    setVideoName(d.clip?.name ?? '参照動画')
    report('')
  }
  async function generate() {
    if (locked || working || !active || frameOffer || authorized?.() === false) return
    if (offer) return
    if (issue || instructions.length > 4000) return report(issue || '指示文が長すぎます。')
    if (needsClip && !clip) return report('動画を選んでください。')
    if (!prompt.trim()) return report('シーンや動きを入力してください。')
    const ids = roles.filter((role) => slots[role]?.id)
    if (
      ids.some((role) => !slots[role]?.ready) ||
      (mode === 'references'
        ? !ids.length
        : mode === 'storyboard'
          ? ids.length < 2
          : mode !== 'motion' && ids.length !== roles.length)
    ) {
      return report('必要な画像を選び、準備が完了してから生成してください。')
    }
    const imageInputs: Record<string, string> = {}
    ids.forEach((role, i) => {
      imageInputs[series ? 'reference_' + i : role] = slots[role]!.id!
    })
    report('')
    await send({
      workflowId: 'gemini-omni-1.2-flash',
      direction: draft,
      prompt: instructions,
      mode,
      duration: seconds,
      ...(silent ? { silent: true } : {}),
      ...(needsClip ? { videoInputId: clip!.id } : {}),
      aspect_ratio: aspect,
      resolution,
      imageInputs,
      accept_google_charge: true,
    })
  }
  return (
    <form noValidate onSubmit={(event) => event.preventDefault()}>
      <h2>Gemini Omni Flash · 有料生成</h2>
      {frameOffer && (
        <section aria-label="Use Image result">
          <img
            className="frame-offer"
            alt=""
            src={frameOffer.hasThumbnail ? frameOffer.thumbnailUrl : frameOffer.previewUrl}
          />
          <strong>{frameOffer.displayName}</strong>
          <p>この画像をどこに使いますか？ 選ぶだけではGoogleへの送信や生成は始まりません。</p>
          <div className="row">
            <button type="button" disabled={locked || working} onClick={() => attach('start_image')}>
              {slots.start_image?.id ? '開始画像を変更' : '開始画像にする'}
            </button>
            <button type="button" disabled={locked || working} onClick={() => attach('end_image')}>
              {slots.end_image?.id ? '終了画像を変更' : '終了画像にする'}
            </button>
            <button type="button" disabled={importing} onClick={onDismissFrame}>
              下書きをそのまま使う
            </button>
          </div>
          {importing && <p role="status">Preparing the selected image…</p>}
        </section>
      )}
      {offer && (
        <div className="reference-note">
          {offer.label} を
          {offer.role === 'start_image'
            ? '開始画像'
            : offer.role === 'end_image'
              ? '終了画像'
              : modes[offer.role as Mode]}
          に使用
          <button type="button" disabled={working || locked} onClick={() => receive()}>
            読み込む
          </button>
          <button type="button" disabled={working} onClick={() => studio?.transfer(null)}>
            戻る
          </button>
        </div>
      )}
      <fieldset disabled={locked || !!offer || Boolean(frameOffer)}>
        <label>
          素材
          <select
            value={mode}
            disabled={working}
            onChange={(e) => {
              const next = e.target.value as Mode
              setMode(next)
              report('')
              setSeconds(Math.min(seconds, maxSeconds(next)))
            }}
          >
            {Object.entries(modes).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {needsClip && (
          <div className="reference-note">
            <label>
              {mode === 'motion' ? '動きの参照（3秒以内）' : '編集元（10秒以内）'}
              <input
                type="file"
                accept="video/mp4"
                disabled={working}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void receive(f)
                  e.target.value = ''
                }}
              />
            </label>
            <small>
              H.264 MP4（アップロードは8 MiBまで）。変換後の素材合計は12
              MiBまで。生成時に動画をGoogleに送信します。
              {mode === 'motion' || silent ? '音声は取り除きます。' : '元の音声も含みます。'}
            </small>
            {clip && (
              <>
                <p>{clip.label}</p>
                <MaterialName
                  fixed
                  item={{ name: videoName }}
                  rename={rename}
                  change={(v) => setVideoName(v.name || '')}
                />
                <button type="button" disabled={working} onClick={() => setClip(undefined)}>
                  動画を外す
                </button>
              </>
            )}
          </div>
        )}
        {mode === 'storyboard' && (
          <p>上から順に通過する場面を指定します。時刻やポーズの再現は保証されません。</p>
        )}
        {roles.map((role, i) => (
          <div key={mode + role}>
            {slots[role]?.id && (
              <MaterialName item={slots[role]} change={(v) => update(role, v)} rename={rename} />
            )}
            <ReferencePicker
              enabled
              csrf={csrf}
              label={
                role === 'start_image'
                  ? '開始画像'
                  : role === 'end_image'
                    ? '終了画像'
                    : (mode === 'storyboard' ? 'カット ' : '参照画像 ') + (i + 1)
              }
              help={
                series ? '名前と役割は画像を選んでから指定できます。' : '画像と指示文で構図を指定します。'
              }
              disabled={locked || (working && !slots[role]?.working)}
              inputId={slots[role]?.id}
              onAvailability={(ready) => update(role, { ready })}
              onChange={(id) => {
                update(role, { id, ready: false })
              }}
              onBusy={(value) => {
                update(role, { working: value })
                onWorking(value)
              }}
            />
          </div>
        ))}
        <Tags items={named} box={box} set={setPrompt} />
        <label>
          動き・カメラ・音の指示
          <textarea
            ref={box}
            rows={4}
            placeholder="例　振り返る人物にゆっくり寄っていく"
            maxLength={4000}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </label>
        <div className="row">
          <label>
            {mode === 'extend' ? '追加する秒数' : '長さ（秒）'}
            <select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>
              {Array.from({ length: maxSeconds(mode) - 2 }, (_, i) => (
                <option key={i}>{i + 3}</option>
              ))}
            </select>
          </label>
          <label>
            縦横比
            <select value={aspect} onChange={(e) => setAspect(e.target.value)}>
              <option>16:9</option>
              <option>9:16</option>
            </select>
          </label>
          <label>
            解像度
            <select value={resolution} onChange={(e) => setResolution(e.target.value as keyof typeof rates)}>
              <option>360p</option>
              <option>720p</option>
              <option value="1080p">1080p (upscaled)</option>
            </select>
          </label>
        </div>
        <button type="button" aria-pressed={silent} onClick={() => mute(!silent)}>
          {silent ? '無音で保存 ✓' : '無音で保存'}
        </button>
      </fieldset>
      <SharedMedia
        active={active}
        locked={locked || working || !!offer || !!frameOffer}
        csrf={csrf}
        draft={draft}
        restore={restore}
      />
      <DirectionTools
        active={active}
        apply={apply}
        locked={locked || working || !!offer || !!frameOffer}
        issue={issue}
        settings={{ mode, aspect, prompt, resolution, duration: seconds, silent, labels: labels(named) }}
        materials={[
          ...roles.flatMap((r, i) =>
            slots[r]?.id ? [r + ' ' + (slots[r]?.name || '') + ' ' + (slots[r]?.role || '')] : [],
          ),
          clipLine,
        ].filter(Boolean)}
        finalText={prefix + (silent ? 'Generate silent video. ' : '') + instructions}
      />
      <p>
        出力の目安は1本 USD {(rates[resolution] * seconds).toFixed(3)}
        。入力などの料金は別途かかる場合があります。動画の受け取りに必要なため、Google側に生成リクエストと応答が保存され、動画はGoogle Filesで一時保管されます。送信後は取り消せません。
      </p>
      {problem && <p role="alert">{problem}</p>}
      <button
        type="button"
        className="primary"
        disabled={!active || locked || working || !!offer || Boolean(frameOffer)}
        onClick={generate}
      >
        Googleで有料生成
      </button>
    </form>
  )
}
