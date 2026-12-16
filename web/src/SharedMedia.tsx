import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import type { Settings, Material } from './Direction'

export type Draft = Omit<Settings, 'labels'> & {
  kind: 'image' | 'video'
  images: Material[]
  clip?: Material
}
export function sources(items: Material[]) {
  return items.filter((m) => m.id).map(({ id, name, role }) => ({ id, name: name?.trim(), role }))
}

type Summary = { name: string; id: string; claimed: boolean }
type Reply = { items?: Summary[]; draft?: Draft; id?: string }
export default function SharedMedia({
  draft,
  csrf,
  locked,
  restore,
  active,
}: {
  draft: Draft
  csrf: string
  locked: boolean
  restore: (d: Draft) => void
  active: boolean
}) {
  const [name, setName] = useState(''),
    [rows, setRows] = useState<Summary[]>([]),
    [note, tell] = useState(''),
    [busy, setBusy] = useState(false)
  const seq = useRef(0)
  const current = useRef({ locked, active, draft })
  current.current = { locked, active, draft }
  useEffect(() => {
    setBusy(false)
    return () => {
      seq.current++
    }
  }, [active, csrf])
  async function run(action: 'list' | 'save' | 'get', row?: Summary) {
    if (busy || !active || locked) return
    const turn = ++seq.current
    setBusy(true)
    tell('')
    try {
      const payload =
        action === 'list'
          ? { kind: draft.kind }
          : action === 'get'
            ? { id: row!.id }
            : { name: name.trim(), draft }
      const res = await api.sharedMedia<Reply>(action, payload, csrf)
      if (turn !== seq.current || !current.current.active) return
      if (action === 'list') {
        setRows(res.items || [])
        if (!res.items?.length) tell('共有した下書きはまだありません。')
      } else if (action === 'save' && res.id) {
        setRows((old) => [{ id: res.id!, name: name.trim(), claimed: false }, ...old].slice(0, 50))
        setName('')
        tell('MCPからも開ける下書きを保存しました。')
      } else if (res.draft?.kind === draft.kind) {
        if (current.current.locked || JSON.stringify(current.current.draft) !== JSON.stringify(draft)) {
          tell('編集中のため読み込みを中止しました。')
          return
        }
        restore(res.draft)
        tell('下書きを反映しました。生成はまだ開始していません。')
      } else throw Error()
    } catch {
      if (turn === seq.current) tell('共有できませんでした。接続と素材の有効期限を確認してください。')
    } finally {
      if (turn === seq.current) setBusy(false)
    }
  }
  return (
    <details
      className="shared-media"
      onToggle={(e) => {
        if (e.currentTarget.open) void run('list')
      }}
    >
      <summary>美祥と共有する下書き</summary>
      <small>指示文・設定・素材の参照をこのアカウントに保存します。素材には有効期限があります。</small>
      <input
        aria-label="共有する下書きの名前"
        maxLength={80}
        placeholder="例　湖の夕暮れ Take 2"
        value={name}
        disabled={busy}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="row">
        <button type="button" disabled={busy || locked || !name.trim()} onClick={() => run('save')}>
          下書きを共有
        </button>
        <button type="button" disabled={busy || locked} onClick={() => run('list')}>
          更新
        </button>
      </div>
      {(note || busy) && <p role="status">{busy ? '通信中…' : note}</p>}
      {rows.length > 0 && <small>選ぶと今の素材と設定を置き換えます。</small>}
      {rows.map((r) => (
        <button key={r.id} type="button" disabled={busy || locked} onClick={() => run('get', r)}>
          {r.name} を開く{r.claimed ? '（送信操作済み）' : ''}
        </button>
      ))}
    </details>
  )
}
