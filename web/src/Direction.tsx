import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type MutableRefObject,
  type RefObject,
} from 'react'

export type Material = { id?: string; name?: string; role?: string }
export type Settings = {
  prompt: string
  aspect: string
  resolution: string
  duration?: number
  silent?: boolean
  transparent?: boolean
  mode: string
  labels?: { name?: string; role?: string }[]
}
export type Transfer = {
  kind: 'video' | 'image'
  file?: File
  assetId?: string
  role: string
  mask?: File
  label: string
}
export type Direction = { settings: Settings; materials: string[]; apply: (value: Partial<Settings>) => void }
export const StudioContext = createContext<{
  current: MutableRefObject<Direction | null>
  account: string
  offer: Transfer | null
  transfer: (offer: Transfer | null) => void
  nano: boolean
  video: boolean
} | null>(null)
export const imageRoles = ['外見', '衣装', '背景', 'ポーズ', '構図', '画風', '小物', '開始', '途中', '終了']
const meanings: Record<string, string> = {
  外見: 'identity, face and hair',
  衣装: 'clothing',
  背景: 'environment and lighting',
  ポーズ: 'pose',
  構図: 'composition',
  画風: 'visual style',
  小物: 'prop',
  開始: 'opening frame',
  途中: 'intermediate keyframe',
  終了: 'ending frame',
}
export function compose(prompt: string, materials: Material[], prefix = '') {
  const names = new Set<string>(),
    lines: string[] = []
  let issue = ''
  materials
    .filter((m) => m.id)
    .forEach((m, i) => {
      const name = m.name?.trim()
      if (name && (names.has(name) || /[【】\r\n]/.test(name)))
        issue = '素材名は重複を避け、【 】を使わずに入力してください。'
      if (name) names.add(name)
      if (name || m.role)
        lines.push(
          'Image ' + (i + 1) + (name ? ' = 【' + name + '】' : '') + (m.role ? ' — ' + meanings[m.role] : ''),
        )
    })
  for (const token of prompt.matchAll(/【([^【】]*)】/g))
    if (!names.has(token[1])) issue = '「' + token[1] + '」の素材がありません。名前と選択を確認してください。'
  const text = [prefix, ...lines, prompt].filter(Boolean).join('\n')
  if (text.length > 4000) issue = '素材の説明を含めて4000文字以内にしてください。'
  return { text, issue, lines }
}
export function labels(items: Material[]) {
  return items.map(({ name, role }) => ({ name, role }))
}
export function safeLabels(items: Settings['labels']) {
  return Array.isArray(items)
    ? items.slice(0, 4).map((m) => ({
        name: typeof m?.name === 'string' ? m.name.slice(0, 32) : undefined,
        role: imageRoles.includes(m?.role ?? '') ? m.role : undefined,
      }))
    : []
}
export function MaterialName({
  item,
  change,
  rename,
  fixed,
}: {
  item: Material
  change: (patch: Partial<Material>) => void
  rename: (from: string, to: string) => void
  fixed?: boolean
}) {
  const [edit, setEdit] = useState<string>()
  return (
    <div className="material-name">
      <label>
        素材名
        <input
          maxLength={32}
          placeholder="例　主人公"
          value={edit ?? item.name ?? ''}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.currentTarget.blur()
            }
          }}
          onChange={(e) => setEdit(e.target.value)}
          onBlur={(e) => {
            const next = e.target.value.trim()
            if (next && item.name && next !== item.name) rename(item.name, next)
            change({ name: next })
            setEdit(undefined)
          }}
        />
      </label>
      {!fixed && (
        <label>
          役割
          <select value={item.role ?? ''} onChange={(e) => change({ role: e.target.value })}>
            <option value="">自動</option>
            {imageRoles.map((role) => (
              <option key={role}>{role}</option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}
export function Tags({
  items,
  box,
  set,
}: {
  items: Material[]
  box: RefObject<HTMLTextAreaElement | null>
  set: (s: string) => void
}) {
  return (
    <div className="tag-buttons">
      {items.map(
        (m, i) =>
          m.id &&
          m.name && (
            <button
              type="button"
              key={i}
              onClick={() => {
                const el = box.current
                if (!el) return
                const at = el.selectionStart,
                  token = '【' + m.name + '】'
                if (el.value.length - (el.selectionEnd - at) + token.length > 4000) return
                set(el.value.slice(0, at) + token + el.value.slice(el.selectionEnd))
                el.focus()
                requestAnimationFrame(() => el.setSelectionRange(at + token.length, at + token.length))
              }}
            >
              @{m.name}
            </button>
          ),
      )}
    </div>
  )
}
export function DirectionTools({
  active,
  settings,
  apply,
  materials,
  finalText,
  issue,
  locked,
}: {
  active: boolean
  settings: Settings
  apply: Direction['apply']
  materials: string[]
  finalText: string
  issue: string
  locked: boolean
}) {
  const ctx = useContext(StudioContext)
  const [label, setLabel] = useState(''),
    [error, report] = useState('')
  const key = 'studio.director.v1.' + ctx?.account + '.' + (settings.duration ? 'video' : 'image')
  const [saved, save] = useState<{ label: string; values: Settings }[]>(() => {
    try {
      const list = JSON.parse(localStorage.getItem(key) || '[]')
      return Array.isArray(list)
        ? list
            .filter((x) => typeof x?.label === 'string' && typeof x.values?.prompt === 'string')
            .slice(0, 30)
        : []
    } catch {
      return []
    }
  })
  function commit(list: typeof saved) {
    try {
      localStorage.setItem(key, JSON.stringify(list))
      save(list)
      report('')
      setLabel('')
    } catch {
      report('このブラウザに保存できませんでした。')
    }
  }
  useLayoutEffect(() => {
    if (!ctx || !active) return
    const entry = {
      settings,
      materials,
      apply: (v: Partial<Settings>) => {
        if (!locked) apply(v)
        else throw Error('処理中です。完了後に反映してください。')
      },
    }
    ctx.current.current = entry
    return () => {
      if (ctx.current.current === entry) ctx.current.current = null
    }
  })
  return (
    <>
      {issue && <p role="alert">{issue}</p>}
      <details>
        <summary>送信する指示文を見る</summary>
        <pre className="final-direction">{finalText || '指示を入力してください'}</pre>
      </details>
      <details>
        <summary>プリセット（{saved.length}）</summary>
        <small>
          指示文と生成設定をこのブラウザに保存します。素材名と役割を保存します。素材ファイル自体は保存しません。
        </small>
        <input
          aria-label="プリセット名"
          placeholder="プリセット名"
          value={label}
          maxLength={50}
          onChange={(e) => setLabel(e.target.value)}
        />
        <button
          type="button"
          disabled={!label.trim() || saved.length >= 30 || saved.some((x) => x.label === label.trim())}
          onClick={() => commit([{ label: label.trim(), values: settings }, ...saved])}
        >
          新規保存
        </button>
        {saved.map((x, i) => (
          <div key={i} className="row">
            <button type="button" disabled={locked} onClick={() => apply(x.values)}>
              {x.label} を反映
            </button>
            <button type="button" onClick={() => commit(saved.filter((y) => y !== x))}>
              削除
            </button>
          </div>
        ))}
        {error && <p role="alert">{error}</p>}
      </details>
    </>
  )
}
export function AgentContextButton({ append, disabled }: { append: (s: string) => void; disabled: boolean }) {
  const ctx = useContext(StudioContext),
    [error, report] = useState('')
  if (!ctx) return null
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          const d = ctx.current.current
          if (!d) return report('Nano Banana または Gemini Omni を選んでください。')
          report('')
          append(
            '次の素材名・役割と設定を参考に、生成案をJSONだけで返してください。prompt は指示文、aspect は縦横比、resolution は解像度、動画の duration は秒数です。素材名は【名前】のまま使ってください。\n' +
              JSON.stringify({ settings: d.settings, materials: d.materials }),
          )
        }}
      >
        素材名・設定を質問に挿入
      </button>
      {error && <small>{error}</small>}
    </>
  )
}
export function AgentApply({ text }: { text: string }) {
  const ctx = useContext(StudioContext),
    [notice, report] = useState('')
  if (!ctx) return null
  return (
    <>
      <button
        type="button"
        onClick={() => {
          const d = ctx.current.current
          if (!d) return report('反映先のGoogle生成パネルを開いてください。')
          let v: Partial<Settings> = { prompt: text }
          try {
            const obj = JSON.parse(
              text
                .trim()
                .replace(/^\x60{3}(json)?\s*/i, '')
                .replace(/\x60{3}$/, ''),
            )
            if (typeof obj?.prompt === 'string')
              v = {
                prompt: obj.prompt,
                aspect: typeof obj.aspect === 'string' ? obj.aspect : undefined,
                resolution: typeof obj.resolution === 'string' ? obj.resolution : undefined,
                duration: obj.duration,
              }
          } catch {
            /* plain text advice */
          }
          if (!v.prompt?.trim() || v.prompt.length > 4000)
            return report('指示文は1〜4000文字で指定してください。')
          try {
            d.apply(v)
            report('下書きに反映しました。生成前に内容を確認してください。')
          } catch (e) {
            report((e as Error).message)
          }
        }}
      >
        生成の下書きに反映
      </button>
      {notice && <small>{notice}</small>}
    </>
  )
}
export function useStudioTools() {
  return useContext(StudioContext)
}
