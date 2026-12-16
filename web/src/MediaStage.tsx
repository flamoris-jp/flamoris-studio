import { useLinkedResults } from './useLinkedResults'
import { Brush, StageTools } from './StageTools'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, imageUploadTypes, type Execution, type Asset } from './api'
import { ResultPreview } from './Gallery'
import './creative.css'

export function MediaStage({ csrf, kind, active, execution, actions, details, children }: {
  csrf: string
  kind: 'image' | 'video'; active: boolean; execution: Execution | null
  details?: (asset: Asset) => ReactNode
  actions?: (asset: Asset) => ReactNode; children?: ReactNode
}) {
  const [recent, setRecent] = useState<Asset[]>([])
  const [picked, pick] = useState<{id: string; result?: string}>()
  const [compare, setCompare] = useState<string>()
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(false)
  const [refresh, reload] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const historyVersion = useRef(0)
  const synced = useCallback((page: Awaited<ReturnType<typeof api.assets>>) => {
    historyVersion.current++
    setRecent(page.items)
    setLoading(false)
    setError(false)
  }, [])
  const { syncError } = useLinkedResults(csrf, kind, active, false, synced)
  const result = execution?.state === 'completed' ? execution.id : undefined
  useEffect(() => {
    if (!active) return
    const version = ++historyVersion.current
    let live = true
    setLoading(true); setError(false)
    api.assets(0, kind).then(page => { if (live && version === historyVersion.current) setRecent(page.items) })
      .catch(() => { if (live && version === historyVersion.current) setError(true) })
      .finally(() => { if (live && version === historyVersion.current) setLoading(false) })
    return () => { live = false }
  }, [active, kind, result, refresh])
  const outputs = result ? execution!.assets : []
  const supported = (a: Asset) => a.mediaKind === kind && (kind === 'video' ? a.mimeType === 'video/mp4' : imageUploadTypes.includes(a.mimeType))
  const items = [...outputs, ...recent].filter((a,i,list) => supported(a) && list.findIndex(b => b.id === a.id) === i)
  const current = items.find(a => picked?.result === result && a.id === picked?.id) ?? items[0]
  useEffect(() => setCompare(undefined), [result])
  const other = items.find(a => a.id === compare && a.id !== current?.id)
  useEffect(() => {
    if (!active && dialog.current?.open) dialog.current.close()
    stage.current?.querySelectorAll('video').forEach(video => { if (!active && !video.paused) video.pause() })
  }, [active, current?.id, other?.id])
  const preview = (a: Asset) => <div className="media-cell" key={a.id}>
    <ResultPreview item={a.hasThumbnail && kind === 'image' ? {...a, hasThumbnail: false} : a} />
    {other && <span>{a === other ? 'A' : 'B'}</span>}
  </div>
  const title = kind === 'image' ? 'Image' : 'Video'
  const failure = execution?.state === 'failed' && execution.category === kind ? execution.googleFailure : undefined
  return <section className="artboard" aria-label={title + ' preview'}>
    {failure && <p role="alert">Googleで生成できませんでした。{({
      gemini_400: '入力内容や生成設定を確認してください。',
      gemini_401: 'APIの認証を確認してください。',
      gemini_403: 'モデルの利用権限を確認してください。',
      gemini_404: 'モデルまたは参照素材が見つかりません。',
      gemini_413: '参照素材のサイズを小さくしてください。',
      gemini_422: '入力形式を確認してください。',
      gemini_429: '利用枠やリクエスト頻度を確認してください。',
    } as Record<string, string>)[failure.code]}（{failure.code}{failure.reason && ' · ' + failure.reason}）</p>}
    <div className="stage-tools"><strong>{title} <i>Studio</i></strong>
      {kind === 'image' && items.length > 1 && <button type="button" aria-pressed={!!other} onClick={() => {
        if (other) setCompare(undefined)
        else { setCompare(current.id); pick({id: items.find(a => a.id !== current.id)!.id, result}) }
      }}>{other ? '比較を終了' : '比較'}</button>}
      <button type="button" disabled={!current} onClick={() => {
        stage.current?.querySelectorAll('video').forEach(v => { if (!v.paused) v.pause() })
        setExpanded(true)
        dialog.current?.showModal()
      }}>⛶ 拡大</button>
    </div>
    <div className="stage-glass" ref={stage}>
      {active && current ? <>{other && preview(other)}{preview(current)}</> : <div className="stage-empty">
        <svg viewBox="0 0 96 72" width="88" fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="9" y="9" width="78" height="54" rx="7"/>
          {kind === 'video' ? <path d="M40 23L60 36 40 49Z"/> : <><circle cx="61" cy="25" r="6"/><path d="M10 53l21-22 23 22 13-12 19 16"/></>}
        </svg>
        <strong>{loading ? '読み込み中…' : 'ここに' + (kind === 'image' ? '画像' : '動画') + 'が表示されます'}</strong>
        {!loading && <span>生成方法を選び、作りたい内容を入力してください</span>}
      </div>}
    </div>
    {current && <div className="stage-info">
      <div><b title={current.displayName}>{current.displayName}</b>{current.origin === 'external' && <small> · MCP</small>}
        <small>{current.width && current.height ? current.width + ' × ' + current.height + '  ·  ' : ''}{current.mimeType.split('/')[1].toUpperCase()}</small></div>
      {actions?.(current)}
      <a href={current.downloadUrl} download>↓ 保存</a>
    </div>}
    {active && kind==="image" && !current && !loading && <Brush/>}
    {active && current && <StageTools key={current.id} asset={current} stage={stage}/>}
    {current && details?.(current)}
    <div aria-live="polite" className="stage-state">{children}</div>
    {outputs.filter(a => !supported(a)).map(a => <a key={a.id} href={a.downloadUrl}>{a.displayName} ↓</a>)}
    <div className="stage-history"><b>最近の作品</b><small>{other ? '比較する B を選択' : 'プレビューを切り替え'}</small>
      <button type="button" aria-label="最近の作品を更新" disabled={loading} onClick={() => reload(v=>v+1)}>↻</button>
    </div>
    {syncError && <p role="status">MCPの作品を同期できませんでした。保存済みの履歴は引き続き使えます。</p>}
    {error && <p role="alert">履歴を読み込めませんでした。更新ボタンで再度お試しください。</p>}
    <div className="stage-strip">
      {items.map((item,i) => <button key={item.id} type="button" title={item.displayName} aria-label={item.displayName}
        aria-pressed={current.id === item.id} disabled={item.id === other?.id}
        onClick={() => pick({id:item.id,result})}>
        {item.hasThumbnail ? <img loading="lazy" alt="" src={item.thumbnailUrl}/> :
          <span>{kind === 'image' ? '画像' : '▷'} {i+1}<br/>{item.displayName.slice(-14)}</span>}
        {item.origin === 'external' && !other && <em>MCP</em>}
        {other && (item.id === other.id || current.id === item.id) && <em>{item.id === other.id ? 'A' : 'B'}</em>}
      </button>)}
      {!loading && !items.length && !error && <small>作品を生成すると、ここから見返せます。</small>}
    </div>
    <dialog ref={dialog} aria-label="拡大プレビュー" onClose={() => {
      setExpanded(false)
      dialog.current?.querySelectorAll('video').forEach(v => { if (!v.paused) v.pause() })
    }}>
      <button type="button" onClick={() => dialog.current?.close()}>× 閉じる</button>
      <div className="stage-glass">{expanded && active && current && <>{other && preview(other)}{preview(current)}</>}</div>
    </dialog>
  </section>
}
