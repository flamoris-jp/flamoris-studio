import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Asset } from './api'
import { useStudioTools, type Transfer } from './Direction'

function png(canvas: HTMLCanvasElement, name: string) {
  return new Promise<File>((resolve, reject) =>
    canvas.toBlob((blob) =>
      blob
        ? resolve(new File([blob], name + '.png', { type: 'image/png' }))
        : reject(Error('PNGに変換できません。')),
    ),
  )
}
function save(file: File) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
function surface(width: number, height: number) {
  if (!width || !height || width * height > 20000000 || Math.max(width, height) > 8192)
    throw Error('画像のサイズを確認してください。')
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return c
}
type Stroke = { erase: boolean; width: number; points: number[][] }
function paint(canvas: HTMLCanvasElement, strokes: Stroke[]) {
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = '#fff'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const stroke of strokes) {
    ctx.globalCompositeOperation = stroke.erase ? 'destination-out' : 'source-over'
    ctx.lineWidth = stroke.width
    ctx.beginPath()
    const [x, y] = stroke.points[0]
    ctx.moveTo(x, y)
    ctx.lineTo(x + 0.01, y)
    stroke.points.forEach(([a, b]) => ctx.lineTo(a, b))
    ctx.stroke()
  }
  ctx.globalCompositeOperation = 'source-over'
}
export function Brush({ asset }: { asset?: Asset }) {
  const studio = useStudioTools()
  const modal = useRef<HTMLDialogElement>(null),
    base = useRef<HTMLCanvasElement>(null),
    mask = useRef<HTMLCanvasElement>(null)
  const strokes = useRef<Stroke[]>([]),
    pointer = useRef<number | null>(null)
  const [width, size] = useState(36),
    [erase, toggle] = useState(false),
    [error, report] = useState(''),
    [ready, setReady] = useState(false)
  const [name, setName] = useState('前景'),
    [layers, setLayers] = useState<{ name: string; file: File; url: string }[]>([])
  const [source, setSource] = useState(asset?.displayName ?? '元画像')
  const urls = useRef<string[]>([])
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), [])
  async function open() {
    modal.current?.showModal()
    if (ready || !asset) return
    try {
      const response = await fetch(asset.previewUrl, { credentials: 'same-origin' })
      if (!response.ok) throw Error()
      await load(await response.blob())
    } catch {
      report('画像を読み込めませんでした。手元の画像も選べます。')
    }
  }
  async function load(blob: Blob) {
    if (blob.size > 64 * 1024 ** 2 || !['image/png', 'image/jpeg', 'image/webp'].includes(blob.type)) {
      report('PNG・JPEG・WebPを選んでください。')
      return
    }
    try {
      const img = await createImageBitmap(blob)
      try {
        if (img.width * img.height > 20000000 || Math.max(img.width, img.height) > 8192) throw Error()
        for (const c of [base.current!, mask.current!]) {
          c.width = img.width
          c.height = img.height
        }
        base.current!.getContext('2d')!.drawImage(img, 0, 0)
        strokes.current = []
        setReady(true)
        setLayers([])
        report('')
        urls.current.forEach((url) => URL.revokeObjectURL(url))
        urls.current = []
      } finally {
        img.close()
      }
    } catch {
      report('画像を開けませんでした。最大2000万画素、長辺8192pxです。')
    }
  }
  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget,
      r = c.getBoundingClientRect()
    return [((e.clientX - r.left) * c.width) / r.width, ((e.clientY - r.top) * c.height) / r.height]
  }
  async function output(mode: 'cut' | 'background' | 'mask' | 'edit' | 'clean' | 'reframe') {
    const c = base.current!,
      m = mask.current!
    try {
      if (mode !== 'reframe' && !strokes.current.length) return report('先に対象を塗ってください。')
      const layer = surface(c.width, c.height),
        ctx = layer.getContext('2d')!
      if (mode === 'cut' || mode === 'background') {
        ctx.drawImage(c, 0, 0)
        ctx.globalCompositeOperation = mode === 'cut' ? 'destination-in' : 'destination-out'
        ctx.drawImage(m, 0, 0)
        const title = mode === 'cut' ? name.trim() || '前景' : '背景（切り抜き跡は透明）'
        const file = await png(layer, title)
        if (layers.length >= 8) return report('一度に保持できるレイヤーは8枚です。')
        const url = URL.createObjectURL(file)
        urls.current.push(url)
        setLayers((old) => [...old, { name: title, file, url }])
        report('')
        return
      }
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.drawImage(m, 0, 0)
      const brush = await png(layer, 'mask')
      if (mode === 'mask') return save(brush)
      const file = await png(c, 'base')
      if (file.size > 8388608 || brush.size > 8388608)
        return report('送信用PNGは各8 MiB以内です。小さな画像で試してください。')
      studio?.transfer({
        kind: 'image',
        file,
        mask: mode === 'reframe' ? undefined : brush,
        role: mode,
        label: source,
      })
      modal.current?.close()
    } catch {
      report('画像の書き出しに失敗しました。')
    }
  }
  return (
    <>
      <button type="button" onClick={open}>
        {asset ? '部分修正・レイヤー' : '画像を開いて部分修正'}
      </button>
      <dialog ref={modal} className="paint-dialog" aria-label="部分修正とレイヤー">
        <button type="button" onClick={() => modal.current?.close()}>
          閉じる
        </button>
        <h2>部分修正とレイヤー</h2>
        <label>
          手元の画像を開く（選択・レイヤーをリセット）
          <input
            type="file"
            accept="image/png,image/webp,image/jpeg"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) {
                setSource(file.name)
                void load(file)
              }
            }}
          />
        </label>
        <div className="brush-row">
          <button aria-pressed={!erase} onClick={() => toggle(false)}>
            塗る
          </button>
          <button aria-pressed={erase} onClick={() => toggle(true)}>
            消しゴム
          </button>
          太さ {width}px
          <input
            aria-label="ブラシ幅"
            type="range"
            min="1"
            max="280"
            value={width}
            onChange={(e) => size(+e.target.value)}
          />
          <button
            onClick={() => {
              strokes.current.pop()
              paint(mask.current!, strokes.current)
            }}
          >
            戻す
          </button>
          <button
            onClick={() => {
              strokes.current = []
              paint(mask.current!, [])
            }}
          >
            選択解除
          </button>
        </div>
        <div className="paint-area" hidden={!ready}>
          <canvas ref={base} />
          <canvas
            ref={mask}
            aria-label="修正範囲"
            onPointerDown={(e) => {
              if (pointer.current !== null) return
              pointer.current = e.pointerId
              e.currentTarget.setPointerCapture(e.pointerId)
              strokes.current.push({ width, erase, points: [point(e)] })
              paint(e.currentTarget, strokes.current)
            }}
            onPointerMove={(e) => {
              if (pointer.current !== e.pointerId || !strokes.current.length) return
              strokes.current.at(-1)!.points.push(point(e))
              paint(e.currentTarget, strokes.current)
            }}
            onLostPointerCapture={() => {
              pointer.current = null
            }}
          />
        </div>
        {error && <p role="alert">{error}</p>}
        {ready && (
          <>
            <div className="brush-row">
              <input aria-label="レイヤー名" value={name} onChange={(e) => setName(e.target.value)} />
              <button onClick={() => output('cut')}>選択を透過レイヤーに</button>
              <button onClick={() => output('background')}>残りを背景に</button>
              <button onClick={() => output('mask')}>マスク保存</button>
            </div>
            {layers.map((v) => (
              <div key={v.url} className="brush-row">
                <img width="72" src={v.url} alt="" />
                {v.name}
                <button onClick={() => save(v.file)}>PNG保存</button>
                {studio?.nano && (
                  <button
                    onClick={() => {
                      studio.transfer({ kind: 'image', role: 'base', file: v.file, label: v.name })
                      modal.current?.close()
                    }}
                  >
                    画像編集へ
                  </button>
                )}
                <button
                  onClick={() => {
                    URL.revokeObjectURL(v.url)
                    setLayers((old) => old.filter((x) => x !== v))
                  }}
                >
                  一覧から外す
                </button>
              </div>
            ))}
            {studio?.nano && (
              <div className="brush-row">
                Nano Bananaの下書きへ
                <button onClick={() => output('edit')}>塗った部分を修正</button>
                <button onClick={() => output('clean')}>背景を補完</button>
                <button onClick={() => output('reframe')}>構図を拡張</button>
              </div>
            )}
            <small>レイヤーは元の座標・解像度で書き出します。作品の切り替え前に保存してください。</small>
          </>
        )}
      </dialog>
    </>
  )
}

export function StageTools({ asset, stage }: { asset: Asset; stage: RefObject<HTMLDivElement | null> }) {
  const studio = useStudioTools()
  const [frame, setFrame] = useState<File>(),
    [error, report] = useState(''),
    [audio, setAudio] = useState<File>()
  const [url, show] = useState(''),
    sound = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    if (!frame) return
    const src = URL.createObjectURL(frame)
    show(src)
    return () => URL.revokeObjectURL(src)
  }, [frame])
  useEffect(() => {
    const player = stage.current?.querySelector('video'),
      track = sound.current
    if (!audio || !player || !track) return
    const src = URL.createObjectURL(audio)
    track.src = src
    const mute = player.muted
    player.muted = true
    const sync = () => {
      track.currentTime = player.currentTime
      track.playbackRate = player.playbackRate
      if (!player.paused)
        track.play().catch(() => report('音声を再生できません。ファイルを確認してください。'))
      else track.pause()
    }
    const events = ['play', 'pause', 'seeked', 'ratechange', 'ended']
    events.forEach((event) => player.addEventListener(event, sync))
    sync()
    return () => {
      events.forEach((event) => player.removeEventListener(event, sync))
      track.pause()
      player.muted = mute
      URL.revokeObjectURL(src)
    }
  }, [audio, stage])
  if (!studio) return null
  if (asset.mediaKind === 'image') return <Brush asset={asset} />
  async function extract() {
    const player = stage.current?.querySelector('video')
    if (!player || player.readyState < 2 || player.seeking)
      return report('動画の読み込みが終わってから選んでください。')
    try {
      player.pause()
      const c = surface(player.videoWidth, player.videoHeight)
      c.getContext('2d')!.drawImage(player, 0, 0)
      setFrame(await png(c, 'Frame-' + player.currentTime.toFixed(3) + 's'))
      report('')
    } catch {
      report('この動画から画像を取り出せません。')
    }
  }
  function send(role: string) {
    const offer: Transfer = {
      role,
      kind: role === 'base' ? 'image' : 'video',
      label: frame!.name,
      file: frame,
    }
    studio?.transfer(offer)
  }
  return (
    <div className="stage-edit">
      <button onClick={extract}>この瞬間をPNGに</button>
      {studio.video &&
        (['motion', 'edit', 'extend'] as const).map((role, i) => (
          <button
            key={role}
            onClick={() =>
              studio.transfer({ role, kind: 'video', assetId: asset.id, label: asset.displayName })
            }
          >
            {['動きの参照', '動画を編集', '続きを作る'][i]}
          </button>
        ))}
      {frame && (
        <div className="brush-row">
          <img src={url || undefined} width="90" alt={frame.name} />
          <button onClick={() => save(frame)}>PNG保存</button>
          {studio.nano && <button onClick={() => send('base')}>画像編集へ</button>}
          {studio.video && (
            <>
              <button onClick={() => send('start_image')}>開始に使う</button>
              <button onClick={() => send('end_image')}>終了に使う</button>
            </>
          )}
        </div>
      )}
      <details>
        <summary>手元の音声と合わせて試聴</summary>
        <small>動画の再生位置に合わせます。音声は外部へ送らず、動画ファイルも変更しません。</small>
        <input type="file" accept="audio/*" onChange={(e) => setAudio(e.target.files?.[0])} />
        {audio && <button onClick={() => setAudio(undefined)}>元の音に戻す</button>}
      </details>
      <audio ref={sound} hidden />
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
