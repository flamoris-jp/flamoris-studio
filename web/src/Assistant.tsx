import { AgentApply, AgentContextButton } from './Direction'
import { useEffect, useRef, useState } from 'react'
import { useActionFeedback } from './ActionFeedback'
import { api, AssistantFailure, HTTPFailure, type AssistantAvailability, type AssistantAnswer } from './api'
import type { ImageDraft } from './App'
import type { AgentModel } from './api'
import PersonalityEditor from './Personality'
import { readAssistantModel, saveAssistantModel } from './assistantModelPreference'

export function attachedImageDraft(form: ImageDraft) {
  const draft: Record<string, string | number> = { positive_prompt: form.positivePrompt, negative_prompt: form.negativePrompt }
  for (const key of ['width', 'height', 'steps', 'cfg', 'denoise', 'seed'] as const) {
    if (key === 'seed' && form.seed.trim() === '') continue
    const value = Number(form[key])
    if (!form[key].trim() || !Number.isFinite(value)) return null
    if (['width', 'height'].includes(key) && (!Number.isInteger(value) || value < 64 || value > 4096 || value % 8)) return null
    if (key === 'steps' && (!Number.isInteger(value) || value < 1 || value > 150)) return null
    if (key === 'seed' && (!Number.isSafeInteger(value) || value < 0)) return null
    if (key === 'cfg' && (value < 0 || value > 100)) return null
    if (key === 'denoise' && (value < 0 || value > 1)) return null
    draft[key] = value
  }
  if (new TextEncoder().encode(JSON.stringify(draft)).length > 15500) return null
  return draft
}

export default function Assistant({ csrf, accountKey, draft, dock, initiallyOpen = false }: { csrf: string; accountKey: string; draft?: ImageDraft; initiallyOpen?: boolean; dock?: {open: boolean; toggle: () => void} }) {
  const [models, setModels] = useState<AgentModel[]>([])
  const [preferredModel, setPreferredModel] = useState<string | null>(() => readAssistantModel(accountKey))
  const [defaultModel, setDefaultModel] = useState('')
  const [switchUncertain, setSwitchUncertain] = useState(false)
  const pendingSwitch = useRef<Parameters<typeof api.assistantSwitch>[0] | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [expanded, setOpen] = useState(initiallyOpen)
  const open = dock?.open ?? expanded
  const [state, setState] = useState<AssistantAvailability>({ available: false, state: 'unknown' })
  const [question, setQuestion] = useState('')
  const [attach, setAttach] = useState(false)
  const [sending, setSending] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [turns, setTurns] = useState<{question: string; answer: AssistantAnswer; attached: boolean}[]>([])
  const answer = turns.at(-1)?.answer
  const composer = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight
  }, [turns, sending, open])
  const canAttach = !!draft
  useEffect(() => { if (!canAttach) setAttach(false) }, [canAttach])
  const [notice, setNotice] = useState('')
  const [clock, setClock] = useState(Date.now())
  const [revision, setRevision] = useState(1)
  const attempted = useRef(false)
  const [catalogError, setCatalogError] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const previous = useRef<string | undefined>(undefined)
  const session = useRef<string | undefined>(undefined)
  const alive = useRef(true)
  const draftJSON = JSON.stringify(draft)
  useEffect(() => { setRevision(value => value + 1) }, [draftJSON])
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    if (!open || sending || selecting) return
    let active = true, pending = false
    const check = async () => {
      if (pending || document.hidden) return
      pending = true
      try {
        const next = await api.assistantAvailability(csrf)
        if (!active) return
        if (session.current && next.sessionKey && session.current !== next.sessionKey) {
          previous.current = undefined; setTurns([])
          setNotice('The assistant session changed. Your unsent question is preserved.')
        }
        if (next.sessionKey) session.current = next.sessionKey
        setState(next); setClock(Date.now())
      } catch (error) {
        if (active) {
          setState({ available: false, state: 'unavailable' })
          if (error instanceof HTTPFailure && error.status === 401) {
            previous.current = undefined; setTurns([])
          }
        }
      }
      finally { pending = false }
    }
    void check()
    const poll = window.setInterval(() => { setClock(Date.now()); void check() }, 3000)
    const visibility = () => { setClock(Date.now()); void check() }
    document.addEventListener('visibilitychange', visibility)
    return () => { active = false; clearInterval(poll); document.removeEventListener('visibilitychange', visibility) }
  }, [open, sending, selecting, refresh, csrf])
  useEffect(() => {
    if (!open) return
    let active = true
    api.assistantModels(csrf).then(result => { if (active) { setCatalogError(false); setModels(result.models); setDefaultModel(result.defaultModelId || '') } }).catch(() => { if (active) setCatalogError(true) })
    return () => { active = false }
  }, [open, csrf, refresh])
  const allowed = (id: string | undefined) => models.some(model => model.id === id)
  const modelId = preferredModel !== null ? (allowed(preferredModel) ? preferredModel : '') :
    allowed(state.modelId) ? state.modelId! : allowed(defaultModel) ? defaultModel : ''
  const selectionMatches = !models.length || state.modelId === modelId
  const capturedDraft = draft ? attachedImageDraft(draft) : null
  const ready = state.available && state.state === 'ready' && !!state.sessionKey &&
    !!state.expiresAt && Date.parse(state.expiresAt) > clock
  const validQuestion = question.trim() && new TextEncoder().encode(question).length <= 16384
  const problems: string[] = []
  if (!ready) problems.push(dock ? '接続を再確認してください。' : 'Assistant availability: not ready or the check has expired. Press Check availability.')
  if (!selectionMatches) problems.push(dock ? '会話モデルを選び直してください。' : 'Conversation model: select the conversation model again.')
  if (!question.trim()) problems.push(dock ? 'メッセージを入力してください。' : 'Question: enter a question before sending.')
  else if (!validQuestion) problems.push('Question: use at most 16384 UTF-8 bytes.')
  if (selecting || switchUncertain) problems.push('Model selection: confirm the pending start or switch before sending. Use Check model switch for an unconfirmed switch.')
  if (uncertain) problems.push('Previous question: its outcome is unconfirmed. Start a new conversation explicitly before sending a new question; this click will not retry it.')
  if (attach && !capturedDraft) problems.push('Attached Image draft: complete valid Image settings or turn off Attach current Image draft.')
  const validation = useActionFeedback(problems)
  async function connect(modelId: string) {
    if (sending || selecting || uncertain || !modelId && !pendingSwitch.current) return
    attempted.current = true
    setSelecting(true)
    setNotice('')
    try {
      const continuing = !!pendingSwitch.current || !!state.sessionKey && !!state.modelId
      if (continuing && !pendingSwitch.current) pendingSwitch.current = { requestId: crypto.randomUUID(), sessionKey: state.sessionKey!, expectedModelId: state.modelId!, modelId }
      const result = continuing ? await api.assistantSwitch(pendingSwitch.current!, csrf) : await api.assistantStart(modelId, csrf, true)
      if (!alive.current) return
      setPreferredModel(result.modelId)
      const saved = saveAssistantModel(accountKey, result.modelId)
      if (!continuing) { previous.current = undefined; setTurns([]) }
      pendingSwitch.current = null; setSwitchUncertain(false); session.current = result.sessionKey
      setState({ available: false, state: 'unknown', sessionKey: result.sessionKey, modelId: result.modelId })
      setNotice(saved ? '' : 'This browser could not save the model choice for a reload.')
    } catch (error) {
      if (alive.current) {
        setSwitchUncertain(!!pendingSwitch.current)
        setNotice(error instanceof Error ? error.message : '接続を確認できませんでした。')
      }
    } finally { if (alive.current) setSelecting(false) }
  }
  useEffect(() => {
    if (!open || sending || selecting || uncertain || switchUncertain || catalogError || !modelId) return
    if (state.sessionKey && state.state === 'ready') attempted.current = false
    if (state.state === 'idle' && !attempted.current) void connect(modelId)
  }, [state, open, sending, selecting, uncertain, switchUncertain, catalogError, modelId])
  return <section className="panel assistant-panel" aria-label="Agent assistant">
    {dock ? <div className="agent-title">
      <button aria-expanded={open} aria-label={open ? 'Agentを閉じる' : 'Agentを開く'} onClick={dock.toggle}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2Z"/><path d="M7 9h10M7 13h6"/></svg>
        Agent <span>{open ? '‹' : '›'}</span>
      </button>
      {open && <small data-ready={ready} role="status">{selecting ? '接続中…' : ready ? '接続中' : state.state === 'busy' ? '処理中' : state.state === 'unknown' ? '確認中' : '未接続'}</small>}
    </div> : <div className="row"><h2>Agent assistant</h2><button aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? 'Collapse' : 'Ask Agent'}</button></div>}
    {open && <>
      <details className="agent-options" open={!dock || !ready || !selectionMatches || switchUncertain}>
      {!dock && <summary hidden>Settings</summary>}{dock && <summary>{models.find(m => m.id === state.modelId)?.display_name || state.modelId || 'モデル設定'}{state.modelId && models.find(m => m.id === state.modelId)?.data_flow === 'remote_authorized' && ' · OpenAI API'}</summary>}
      {!dock && <p role="status">{ready ? 'Ready' : state.state === 'ready' ? 'Checking availability' : state.state}</p>}
      <button disabled={sending || selecting} onClick={() => {
        if (state.state === 'idle' && modelId && !catalogError && !switchUncertain && !uncertain) void connect(modelId)
        else { attempted.current = false; setRefresh(value => value + 1) }
      }}>{dock ? '接続を確認' : 'Check availability'}</button>
      {catalogError && <p role="alert">会話モデルの一覧を取得できませんでした。接続を再確認してください。</p>}
      {models.length > 0 && <section aria-label="Assistant model selection">
        <label>{dock ? '会話モデル' : 'Conversation model'}<select value={modelId} disabled={sending || selecting || switchUncertain || uncertain} onChange={e => {
          const selected = e.target.value
          setPreferredModel(selected)
          if (selected && selected !== state.modelId && (state.sessionKey || state.state === 'idle')) void connect(selected)
          if (!saveAssistantModel(accountKey, selected)) setNotice('Model choice is kept for navigation, but this browser could not save it for a reload.')
        }}><option value="">Select a model</option>{models.map(m => <option key={m.id} value={m.id}>{m.display_name} · {m.data_flow === 'local_only' ? 'Internal LLM' : 'OpenAI API'}</option>)}</select></label>
        {preferredModel && !allowed(preferredModel) && <p role="alert">Your saved model is unavailable. Select an available model to continue.</p>}
        {!dock && <p>You can switch models while keeping this conversation and its personality.</p>}
        {switchUncertain && <button disabled={sending || selecting} onClick={() => void connect(modelId)}>
        {dock ? '切り替えを確認' : 'Check model switch'}
      </button>}
      </section>}
      {!dock && state.modelId && <p>Active conversation model: {models.find(m => m.id === state.modelId)?.display_name ?? state.modelId}</p>}
      </details>
      {dock ? <div ref={log} className="agent-log" role="log" aria-label="制作の相談">
        {!turns.length && !sending && <div className="agent-intro">
          <strong>何を作ろう？</strong><p>構図やカメラの動き、プロンプトを一緒に考えます。</p>
          {['構図を相談したい', 'カメラの動きを考えたい'].map(text => <button key={text} disabled={!!question || uncertain}
            onClick={() => { setQuestion(text + '。'); composer.current?.focus() }}>{text} ＋</button>)}
        </div>}
        {turns.map(turn => <div key={turn.answer.requestHandle}>
          <div className="agent-question">{turn.question}{turn.attached && <small>画像の下書き付き</small>}</div>
          <div className="assistant-answer"><small>Agent · {turn.answer.provenance.model} · {turn.answer.provenance.provider}</small>{turn.answer.text}</div>
          <AgentApply text={turn.answer.text}/>
        </div>)}
        {sending && <><div className="agent-question">{question}</div><p>返答を待っています…</p></>}
      </div> : <p>Text advice. Sending does not change your draft or generate media.</p>}
      <div className="agent-compose">
      {dock && <small>相談だけで生成や下書きの変更は行いません。</small>}
      {dock && !draft && <AgentContextButton disabled={sending||uncertain} append={s=>setQuestion(old=>old+'\n'+s)} />}
      {draft && <><label className="assistant-attach"><input type="checkbox" checked={attach} disabled={sending || uncertain} onChange={event => setAttach(event.target.checked)} />{dock ? 'ローカル画像の下書きを添付' : 'Attach current Image draft'}</label>
        {attach && <p>{dock ? 'プロンプト、画像サイズ、ステップ数、ガイダンス、ノイズ除去、指定したシード値がAgentの会話に含まれます。' : 'Includes prompts, size, steps, guidance, denoise and an explicit seed. The attached snapshot becomes Agent conversation content.'}</p>}
        {attach && !capturedDraft && <p role="alert">Complete valid Image settings before attaching the draft.</p>}</>}
      <label>{dock ? 'メッセージ' : 'Question'}<textarea ref={composer} placeholder={dock ? 'Agentに相談…' : undefined} value={question} maxLength={16384} disabled={sending || uncertain} onChange={event => setQuestion(event.target.value)} /></label>
      {notice && <p role="alert">{notice}</p>}
      {uncertain && <p role="alert">The outcome is unconfirmed. No automatic retry was made. Start a new conversation explicitly to send a new question.</p>}
      {validation.feedback}
      <button className="primary" disabled={sending || selecting}
        onClick={async () => {
          if (sending || selecting || !validation.check()) return
          if (!state.sessionKey || !ready || !selectionMatches || !validQuestion || switchUncertain || uncertain || attach && !capturedDraft) return
          const payload = JSON.parse(JSON.stringify({ requestId: crypto.randomUUID(), sessionKey: state.sessionKey,
            text: question, previousHandle: previous.current,
            ...(attach && capturedDraft ? { draft: capturedDraft, draftRevision: revision } : {}) }))
          setSending(true); setNotice('')
          try {
            const result = await api.assistantAsk(payload, csrf)
            if (!alive.current) return
            setTurns(old => [...old.slice(-29), {question, answer: result, attached: attach}])
            previous.current = result.requestHandle; setQuestion('')
            if (dock) setAttach(false)
          } catch (error) {
            if (!alive.current) return
            setNotice(error instanceof Error ? error.message : 'Assistant unavailable.')
            previous.current = undefined; setTurns([])
            setUncertain(!(error instanceof AssistantFailure) || error.uncertain)
          } finally { if (alive.current) setSending(false) }
        }}>{dock ? (sending ? '送信中…' : '送信 ↑') : sending ? 'Waiting for advice…' : 'Send question'}</button>
      <button disabled={sending || selecting} onClick={async () => {
        if (sending || selecting) return
        if (models.length > 0 && !modelId) { setNotice('Conversation model: choose an available model before starting a new conversation.'); return }
        validation.clear()
        setSelecting(true)
        try {
          let saved = true
          if (models.length > 0) {
            const result = await api.assistantStart(modelId, csrf)
            if (!alive.current) return
            setPreferredModel(result.modelId)
            saved = saveAssistantModel(accountKey, result.modelId)
            session.current = result.sessionKey
            setState({ available: false, state: 'unknown', sessionKey: result.sessionKey, modelId: result.modelId })
          }
          previous.current = undefined; pendingSwitch.current = null; setTurns([]); setQuestion(''); setNotice(saved ? '' : 'This browser could not save the model choice for a reload.'); setUncertain(false); setSwitchUncertain(false); setAttach(false); setRefresh(value => value + 1)
        } catch (error) { if (alive.current) setNotice(error instanceof Error ? error.message : 'New conversation could not be confirmed.') }
        finally { if (alive.current) setSelecting(false) }
      }}>{dock ? '新しい会話' : 'Start new conversation'}</button>
      </div>
      {!dock && models.length > 0 && <PersonalityEditor csrf={csrf} sessionKey={session.current} />}
      {!dock && answer && <div className="assistant-answer"><p>{answer.text}</p><small>{answer.provenance.model} · {answer.provenance.provider}</small></div>}
    </>}
  </section>
}
