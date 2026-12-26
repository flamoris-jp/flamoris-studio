import Training from './Training'
import LocalWait from './LocalWait'
import { StudioContext, type Direction, type Transfer } from './Direction'
import NanoBanana from './NanoBanana'
import { useEffect, useRef, useState } from 'react'
import { api, imageUploadLimit, imageUploadTypes, type Asset, type Session, type Discovery, type Execution, type ImageSettings, type ImageStyle, type ImagePreferences, type Workflow } from './api'
import Logs from './Logs'
import { MediaStage } from './MediaStage'
import Gallery from './Gallery'
import { WorkflowPicker, ReferencePicker, referenceFields, workflowPayload, roleSpec, legalSeed, DeclaredFields } from './WorkflowImage'
import Assistant from './Assistant'
import Intelligence from './Intelligence'
import LegacyMusicResult from './Music'
import NativeMusic from './NativeMusic'
import Video from './Video'
import Voice from './Voice'
import Speech, { initialSpeechDraft, type SpeechDraft } from './Speech'

const sections = ['Image', 'Video', 'Assistant', 'Intelligence', 'Music', 'Speech', 'Voice Conversion', 'LoRA Training', 'Assets'] as const
type ImageForm = ImageSettings & { sampler: string; scheduler: string; denoise: number; loras: NonNullable<ImageSettings['loras']> }
type OptionalWorkflowFields = 'steps' | 'cfg' | 'sampler' | 'scheduler' | 'denoise'
export type DeclaredImageSubmission = { workflowId: string; workflowKind: string; definitionVersion: number; definitionDigest: string; additionalParameters: Record<string, unknown>; imageInputs: Record<string, string> }
export type ImageSubmission = DeclaredImageSubmission | Omit<ImageForm, 'seed' | OptionalWorkflowFields> & Partial<Pick<ImageForm, OptionalWorkflowFields>> & { seed?: number }
type NumericKey = 'width' | 'height' | 'steps' | 'cfg' | 'seed' | 'denoise'
export type ImageDraft = Omit<ImageForm, NumericKey | 'loras'> & Record<NumericKey, string> & {
  loras: { name: string; strengthModel: string; strengthClip: string }[]
}
const numberValue = (value: string) => value.trim() === '' ? NaN : Number(value)
const integer = (value: string, min: number, max: number) =>
  value.trim() !== '' && Number.isSafeInteger(numberValue(value)) && numberValue(value) >= min && numberValue(value) <= max
const decimal = (value: string, min: number, max: number) =>
  value.trim() !== '' && Number.isFinite(numberValue(value)) && numberValue(value) >= min && numberValue(value) <= max
const token = (value: string) => /^[a-zA-Z0-9_]{1,80}$/.test(value)
export const initialImageDraft = (checkpoint = ''): ImageDraft => ({ positivePrompt: '', negativePrompt: '', width: '512', height: '512', steps: '20', cfg: '7', seed: '', denoise: '1', sampler: 'euler', scheduler: 'normal', checkpoint, loras: [] })
export function restoreImageDraft(old: ImageDraft, settings: Partial<ImageSettings>): ImageDraft {
  const numeric = (key: NumericKey) => typeof settings[key] === 'number' ? String(settings[key]) : old[key]
  return { ...old,
    workflowId: settings.workflowId, workflowKind: settings.workflowKind,
    definitionVersion: settings.definitionVersion, definitionDigest: settings.definitionDigest,
    imageInputs: settings.imageInputs,
    referenceInputId: settings.referenceInputId, characterInputId: settings.characterInputId, styleInputId: settings.styleInputId, controlInputId: settings.controlInputId, additionalParameters: settings.additionalParameters,
    positivePrompt: typeof settings.positivePrompt === 'string' ? settings.positivePrompt : old.positivePrompt,
    negativePrompt: typeof settings.negativePrompt === 'string' ? settings.negativePrompt : old.negativePrompt,
    checkpoint: typeof settings.checkpoint === 'string' ? settings.checkpoint : old.checkpoint,
    width: numeric('width'), height: numeric('height'), steps: numeric('steps'), cfg: numeric('cfg'), seed: numeric('seed'), denoise: numeric('denoise'),
    sampler: typeof settings.sampler === 'string' ? settings.sampler : old.sampler,
    scheduler: typeof settings.scheduler === 'string' ? settings.scheduler : old.scheduler,
    loras: Array.isArray(settings.loras) ? settings.loras.map(lora => ({ name: lora.name, strengthModel: String(lora.strengthModel), strengthClip: String(lora.strengthClip) })) : old.loras,
  }
}
export function withRandomSeed(old: ImageDraft, entropy: Uint32Array): ImageDraft {
  const candidate = entropy[0] * 2097152 + (entropy[1] & 2097151)
  return { ...old, seed: String(String(candidate) === old.seed ? (candidate + 1) % Number.MAX_SAFE_INTEGER : candidate) }
}

export function imagePayload(form: ImageDraft, report?: (message: string) => void): Exclude<ImageSubmission, DeclaredImageSubmission> | null {
  const checks: [boolean, string][] = [
    [Object.values(referenceFields).some(field => Boolean(form[field])), 'Reference images: remove the attached images or choose a template that supports them.'],
    [!form.positivePrompt.trim(), 'Positive prompt: describe the image you want to generate.'],
    [form.positivePrompt.length > 20000, 'Positive prompt: use at most 20000 characters.'],
    [form.negativePrompt.length > 20000, 'Negative prompt: use at most 20000 characters.'],
    [!form.checkpoint, 'Model: choose an available image model.'],
    [!integer(form.width, 64, 4096) || numberValue(form.width) % 8 !== 0, 'Width: enter a whole number from 64 to 4096 in multiples of 8.'],
    [!integer(form.height, 64, 4096) || numberValue(form.height) % 8 !== 0, 'Height: enter a whole number from 64 to 4096 in multiples of 8.'],
    [!integer(form.steps, 1, 150), 'Steps: enter a whole number from 1 to 150.'],
    [form.seed.trim() !== '' && !integer(form.seed, 0, Number.MAX_SAFE_INTEGER), 'Seed: leave blank for Auto or enter a whole number from 0 to 9007199254740991.'],
    [!decimal(form.cfg, 0, 100), 'CFG: enter a number from 0 to 100.'],
    [!decimal(form.denoise, 0, 1), 'Denoise: enter a number from 0 to 1.'],
    [!token(form.sampler), 'Sampler: use 1 to 80 letters, numbers or underscores.'],
    [!token(form.scheduler), 'Scheduler: use 1 to 80 letters, numbers or underscores.'],
    [form.loras.length > 16, 'LoRA layers: use at most 16 layers.'],
    [form.loras.some(lora => !lora.name || !decimal(lora.strengthModel, -20, 20) || !decimal(lora.strengthClip, -20, 20)), 'LoRA layers: choose a model for each layer and enter strengths from -20 to 20.'],
  ]
  const problems = checks.filter(([invalid]) => invalid)
  if (problems.length) { problems.forEach(([, message]) => report?.(message)); return null }
  return { positivePrompt: form.positivePrompt, negativePrompt: form.negativePrompt,
    checkpoint: form.checkpoint, sampler: form.sampler, scheduler: form.scheduler,
    width: numberValue(form.width), height: numberValue(form.height),
    steps: numberValue(form.steps), cfg: numberValue(form.cfg), seed: form.seed.trim() === '' ? undefined : numberValue(form.seed), denoise: numberValue(form.denoise),
    loras: form.loras.map(lora => ({ ...lora, strengthModel: numberValue(lora.strengthModel), strengthClip: numberValue(lora.strengthClip) })) }
}

export default function App() {
  const director=useRef<Direction|null>(null)
  const [offer,setOffer]=useState<Transfer|null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [googleImage, setGoogleImage] = useState(false)
  const [nanoStatus, setNanoStatus] = useState<'idle' | 'checking' | 'ready' | 'off' | 'error'>('idle')
  const [nanoAttempt, retryNano] = useState(0)
  const [chatOpen, setChatOpen] = useState(() => !window.matchMedia?.('(max-width: 1149px)').matches)
  const [section, setSection] = useState<string>('Image')
  const [discovery, setDiscovery] = useState<Discovery | null>(null)
  const [execution, setExecution] = useState<Execution | null>(null)
  const [resultSettings, setResultSettings] = useState<{id: string; settings: Partial<ImageSettings>} | null>(null)
  const [error, setError] = useState('')
  const [diagnosticReference, setDiagnosticReference] = useState('')
  const [logReference, setLogReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<ImageDraft>(() => initialImageDraft())
  const [speechForm, setSpeechForm] = useState<SpeechDraft>(() => initialSpeechDraft())
  const [speechExecution, setSpeechExecution] = useState<Execution | null>(null)
  const [musicExecution, setMusicExecution] = useState<Execution | null>(null)
  const [canOfferFrame, setCanOfferFrame] = useState(false)
  const [frameOffer, setFrameOffer] = useState<Asset | null>(null)
  const [videoExecution, setVideoExecution] = useState<Execution | null>(null)
  const [voiceExecution, setVoiceExecution] = useState<Execution | null>(null)
  const [preferencesReady, setPreferencesReady] = useState(false)
  const [preferencesError, setPreferencesError] = useState('')
  const accountEpoch = useRef(0)
  const signingOut = useRef(false)
  const imageDraftEpoch = useRef(0)
  const currentAccount = (version: number) => accountEpoch.current === version && !signingOut.current
  useEffect(() => {
    signingOut.current = false
    accountEpoch.current += 1
    return () => { accountEpoch.current += 1 }
  }, [session?.authenticated, session?.accountKey ?? session?.userName])
  useEffect(() => {
    setDiagnosticReference(''); setLogReference('')
    if (!session?.authenticated) return
    let active = true
    const report = async (kind: 'network_failure' | 'script_error' | 'unhandled_rejection' | 'http_failure', status?: number) => {
      const id = await api.reportDiagnostic(kind, session.csrfToken, status)
      if (active && id) setDiagnosticReference(id)
    }
    const failure = (event: Event) => {
      const detail = (event as CustomEvent).detail
      if (detail?.requestId && /^[a-f0-9]{32}$/.test(detail.requestId)) setDiagnosticReference(detail.requestId)
      else if (detail?.kind === 'network_failure') void report('network_failure')
      else if (detail?.kind === 'http_failure' && Number.isInteger(detail.status) && detail.status >= 400 && detail.status <= 599) void report('http_failure', detail.status)
    }
    const scriptError = (event: ErrorEvent) => { if (event instanceof ErrorEvent) void report('script_error') }
    const rejection = () => { void report('unhandled_rejection') }
    window.addEventListener('studio-request-failure', failure)
    window.addEventListener('error', scriptError)
    window.addEventListener('unhandledrejection', rejection)
    return () => {
      active = false
      window.removeEventListener('studio-request-failure', failure)
      window.removeEventListener('error', scriptError)
      window.removeEventListener('unhandledrejection', rejection)
    }
  }, [session?.authenticated, session?.accountKey ?? session?.userName, session?.csrfToken])
  useEffect(() => { api.session().then(setSession).catch(() => setError('Studio is unavailable.')) }, [])
  useEffect(() => {
    if (!session?.authenticated) return
    let active = true
    const version = accountEpoch.current
    setDiscovery(null)
    setGoogleImage(false)
    setNanoStatus('idle')
    api.discovery().then(value => { if (active && currentAccount(version)) setDiscovery(value) })
      .catch(() => { if (active && currentAccount(version)) setDiscovery({ available: false, checkpoints: [], loras: [], templates: [] }) })
    return () => { active = false }
  }, [session?.authenticated, session?.accountKey ?? session?.userName])
  const nanoReady = nanoStatus === 'ready' || (nanoStatus === 'idle' && discovery?.nanoBanana === true)
  useEffect(() => {
    if (!session?.authenticated || !googleImage) return
    const version = accountEpoch.current
    let active = true
    setNanoStatus('checking')
    api.nanoAvailability().then(value => {
      if (active && currentAccount(version)) setNanoStatus(value.nanoBanana === true ? 'ready' : 'off')
    }).catch(() => {
      if (active && currentAccount(version)) setNanoStatus('error')
    })
    return () => { active = false }
  }, [session?.authenticated, session?.accountKey ?? session?.userName, googleImage, nanoAttempt])
  useEffect(() => { if (discovery?.checkpoints.length) setForm(old => old.checkpoint ? old : { ...old, checkpoint: discovery.checkpoints[0].name }) }, [discovery])
  useEffect(() => {
    if (!session?.authenticated) { setPreferencesReady(false); return }
    let active = true
    setPreferencesReady(false)
    const draftVersion = imageDraftEpoch.current
    api.imagePreferences().then(preferences => {
      if (!active) return
      if (draftVersion === imageDraftEpoch.current) setForm(old => ({ ...old, ...Object.fromEntries(Object.entries(preferences).map(([key, value]) => [key, String(value)])) }))
      setPreferencesReady(true)
    }).catch(() => { if (active) setPreferencesError('Could not load Image defaults.') })
    return () => { active = false }
  }, [session?.authenticated, session?.userName])
  useEffect(() => {
    if (!preferencesReady || !session?.authenticated) return
    const values = { width: form.width, height: form.height, steps: form.steps, cfg: form.cfg }
    if (!integer(values.width, 64, 4096) || Number(values.width) % 8 ||
      !integer(values.height, 64, 4096) || Number(values.height) % 8 ||
      !integer(values.steps, 1, 150) || !decimal(values.cfg, 0, 100)) return
    const timer = window.setTimeout(() => {
      const preferences: ImagePreferences = { width: Number(values.width), height: Number(values.height), steps: Number(values.steps), cfg: Number(values.cfg) }
      api.saveImagePreferences(preferences, session.csrfToken).catch(() => setPreferencesError('Could not save Image defaults.'))
    }, 500)
    return () => window.clearTimeout(timer)
  }, [preferencesReady, session?.authenticated, session?.userName, session?.csrfToken, form.width, form.height, form.steps, form.cfg])
  const useSettings = (settings: Partial<ImageSettings>) => {
    if (!Object.keys(settings).length) { setError('Saved Image settings are unavailable.'); return }
    setGoogleImage(false)
    setForm(old => restoreImageDraft(old, settings)); setSection('Image'); window.location.hash = ''
  }
  useEffect(() => {
    if (!session?.authenticated) return
    let active = true
    const version = accountEpoch.current
    const id = window.location.hash.match(/^#execution\/([0-9a-f-]{36})$/)?.[1]
    if (id) api.result(id).then(value => {
      if (!active || !currentAccount(version)) return
      if (value.operation === 'audio.voice.convert') { setVoiceExecution(value); setSection('Voice Conversion') }
      else if (value.category === 'speech') { setSpeechExecution(value); setSection('Speech') }
      else if (value.category === 'music') { setMusicExecution(value); setSection('Music') }
      else if (value.category === 'video') { setVideoExecution(value); setSection('Video') }
      else setExecution(value)
    }).catch(() => {
      if (active && currentAccount(version)) { window.location.hash = ''; setError('Saved execution is unavailable.') }
    })
    return () => { active = false }
  }, [session?.authenticated, session?.accountKey ?? session?.userName])
  useEffect(() => {
    if (!execution || ['completed', 'failed', 'cancelled', 'busy', 'submission_unknown'].includes(execution.state)) return
    let active = true, inflight = false
    const version = accountEpoch.current
    const timer = window.setInterval(() => {
      if (document.hidden || inflight || !currentAccount(version)) return
      inflight = true
      api.execution(execution.id).then(async value => {
        if (!active || !currentAccount(version)) return
        if (value.state === 'completed') {
          try {
            const result = await api.result(value.id)
            if (active && currentAccount(version)) setExecution(result)
          } catch {
            if (active && currentAccount(version)) { setExecution(value); setError('Result is temporarily unavailable.') }
          }
        } else setExecution(value)
      }).catch(() => { if (active && currentAccount(version)) setError('Status is temporarily unavailable.') })
        .finally(() => { inflight = false })
    }, 2500)
    return () => { active = false; clearInterval(timer) }
  }, [execution?.id, execution?.state, session?.authenticated, session?.accountKey ?? session?.userName])
  if (!session) return <div className="center"><h1>FLAMORIS Studio</h1><p>{error || 'Connecting…'}</p></div>
  if (!session.authenticated) return <Account allowRegistration={session.allowRegistration} onReady={setSession} />
  const visual = section === 'Image' || section === 'Video'
  return <div className={visual ? "layout creative" : "layout"}><aside><div className="brand">✦ <strong>FLAMORIS</strong><small>STUDIO</small></div><p className="eyebrow">WORKSPACE</p>
    <nav aria-label="Creative domains">{sections.map(name => <button key={name} aria-current={section === name ? 'page' : undefined} onClick={() => setSection(name)}>{name}</button>)}</nav>
    <div className="account-footer"><span>{session.userName}</span><button onClick={() => { setLogReference(''); setSection('Logs') }}>Logs</button><button onClick={() => setSection('Account')}>Account settings</button><button onClick={async () => { signingOut.current = true; try { await api.logout(session.csrfToken); accountEpoch.current += 1; try { sessionStorage.removeItem(`flamoris.speech.pending:${session.accountKey ?? session.userName ?? ''}`); sessionStorage.removeItem(`flamoris.music.pending:${session.accountKey ?? session.userName ?? ''}`); sessionStorage.removeItem(`flamoris.native-music.pending:${session.accountKey ?? session.userName ?? ''}`); sessionStorage.removeItem(`flamoris.video.pending:${session.accountKey ?? session.userName ?? ''}`); sessionStorage.removeItem(`flamoris.voice.pending:${session.accountKey ?? session.userName ?? ''}`) } catch {} setGoogleImage(false); setForm(initialImageDraft()); setSpeechForm(initialSpeechDraft()); setSpeechExecution(null); setMusicExecution(null); setVideoExecution(null); setFrameOffer(null); setOffer(null); setCanOfferFrame(false); setVoiceExecution(null); setExecution(null); setResultSettings(null); setDiscovery(null); setBusy(false); setError(''); window.location.hash = ''; setSession(await api.session()) } catch { signingOut.current = false; setError('Could not sign out.') } }}>Sign out</button></div></aside>
    <main><header><div><span className="eyebrow">CREATIVE CONTROL PLANE</span><h1>{section}</h1></div></header>
    {diagnosticReference && section !== 'Logs' && <div className="diagnostic-notice" role="status">Error reference: <code>{diagnosticReference}</code> <button onClick={() => { setLogReference(diagnosticReference); setSection('Logs') }}>View logs</button><button aria-label="Dismiss error reference" onClick={() => setDiagnosticReference('')}>×</button></div>}
    {(section === 'Image' || section === 'Video' || section === 'Assets') &&
      <LocalWait key={JSON.stringify([session.accountKey ?? session.userName, section])} csrf={session.csrfToken} showCheck={section === 'Assets'} />}
    <StudioContext.Provider value={{current:director,account:session.accountKey??session.userName??'',offer,
      nano:nanoReady&&!busy,video:canOfferFrame,transfer:value=>{
        if(signingOut.current)return
        setOffer(value)
        if(!value)return
        setFrameOffer(null)
        if(value.kind==='image'){setGoogleImage(true);setSection('Image')}
        else setSection('Video')
      }}}>
    <div className={visual ? 'studio-split' : undefined}>
      {visual && <div className="agent-rail" data-expanded={chatOpen}>
        <Assistant key={session.accountKey ?? session.userName} accountKey={session.accountKey ?? session.userName ?? ''}
          csrf={session.csrfToken} draft={section === 'Image' && !googleImage ? form : undefined}
          dock={{ open: chatOpen, toggle: () => setChatOpen(value => !value) }} />
      </div>}
    <div className={visual ? 'studio-media' : undefined}>
    <div hidden={section !== 'Intelligence'}><Intelligence key={session.userName} csrf={session.csrfToken} active={section === 'Intelligence'} /></div>
    <div hidden={section !== 'Speech'}><Speech key={session.accountKey ?? session.userName} csrf={session.csrfToken} accountKey={session.accountKey ?? session.userName ?? ''} form={speechForm} setForm={setSpeechForm} execution={speechExecution} onExecution={setSpeechExecution} authorized={() => !signingOut.current} /></div>
    <div hidden={section !== 'Music'}><NativeMusic key={'native-' + (session.accountKey ?? session.userName)} csrf={session.csrfToken} accountKey={session.accountKey ?? session.userName ?? ''} execution={musicExecution?.operation === 'music.compose' || musicExecution?.operation === 'music.native.generate' ? musicExecution : null} onExecution={setMusicExecution} authorized={() => !signingOut.current} /><LegacyMusicResult key={session.accountKey ?? session.userName} csrf={session.csrfToken} accountKey={session.accountKey ?? session.userName ?? ''} execution={musicExecution?.operation === 'music.compose' || musicExecution?.operation === 'music.native.generate' ? null : musicExecution} onExecution={setMusicExecution} authorized={() => !signingOut.current} /></div>
    <div hidden={section !== 'Video'}><Video key={session.accountKey ?? session.userName} csrf={session.csrfToken} accountKey={session.accountKey ?? session.userName ?? ''} active={section === 'Video'}
      onFrameAvailability={setCanOfferFrame} frameOffer={frameOffer} onDismissFrame={() => setFrameOffer(null)}
      execution={videoExecution} onExecution={setVideoExecution} authorized={() => !signingOut.current} /></div>
    <div hidden={section !== 'Voice Conversion'}><Voice key={session.accountKey ?? session.userName} csrf={session.csrfToken} accountKey={session.accountKey ?? session.userName ?? ''} execution={voiceExecution} onExecution={setVoiceExecution} authorized={() => !signingOut.current} /></div>
    <div hidden={section !== 'LoRA Training'}><Training key={session.accountKey ?? session.userName} active={section === 'LoRA Training'} csrf={session.csrfToken} /></div>
    {section === 'Voice Conversion' || section === 'Intelligence' || section === 'Speech' || section === 'Music' || section === 'Video' ? null : section === 'Logs' ? <Logs key={session.accountKey ?? session.userName} initialRequestId={logReference} /> : section === 'Account' ? <AccountSettings session={session} onChanged={setSession} /> : section === 'Assets' ? <Gallery csrf={session.csrfToken} onUseSettings={useSettings} /> : section === 'Assistant' ? <Assistant key={session.accountKey ?? session.userName} accountKey={session.accountKey ?? session.userName ?? ''} csrf={session.csrfToken} initiallyOpen /> : null}
    <div hidden={section !== 'Image'}><div className="workbench">
      <MediaStage csrf={session.csrfToken} key={session.accountKey ?? session.userName} kind="image" active={section === 'Image'} execution={execution}
        details={asset => resultSettings?.id === asset.id && <div className="job-status"><button onClick={() => setResultSettings(null)}>設定を閉じる</button><dl className="settings-list">{Object.entries(resultSettings.settings).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{Array.isArray(value) ? value.map((lora, index) => `${index + 1}. ${lora.name} (model ${lora.strengthModel}, CLIP ${lora.strengthClip})`).join('\n') || 'None' : value && typeof value === "object" ? JSON.stringify(value, null, 2) : String(value)}</dd></div>)}</dl></div>}
        actions={asset => <>
            {canOfferFrame && asset.mediaKind === 'image' && imageUploadTypes.includes(asset.mimeType) &&
              (asset.sizeBytes === null || asset.sizeBytes <= imageUploadLimit) &&
              <button type="button" onClick={() => {
                if (signingOut.current) return
                setOffer(null); setFrameOffer(asset); setSection('Video')
              }}>動画に使う ↗</button>}
            {asset.origin !== 'external' && asset.mediaKind === 'image' && ['image/png','image/jpeg','image/webp'].includes(asset.mimeType) && <><button onClick={async () => { const version = accountEpoch.current; try { const detail = await api.asset(asset.id); if (!currentAccount(version)) return; if (!Object.keys(detail.settings).length) { setError('Saved Image settings are unavailable.'); return } setResultSettings({id: asset.id, settings: detail.settings}) } catch { if (currentAccount(version)) setError('Could not load settings.') } }}>設定を見る</button><button onClick={async () => { const version = accountEpoch.current, draftVersion = imageDraftEpoch.current; try { const detail = await api.asset(asset.id); if (currentAccount(version) && draftVersion === imageDraftEpoch.current) useSettings(detail.settings) } catch { if (currentAccount(version)) setError('Could not restore settings.') } }}>設定を再利用</button></>}
        </>}>
      {execution && execution.category !== 'speech' && <section className="job-status"><div className="row"><div><strong>生成状況</strong></div><span className="badge">{execution.state.replace('_', ' ')}</span></div>
        {['queued', 'running', 'submitting', 'cancel_requested'].includes(execution.state) && <button onClick={async () => { const version = accountEpoch.current; try { const value = await api.cancel(execution.id, session.csrfToken); if (currentAccount(version)) setExecution(value) } catch (e) { if (currentAccount(version)) setError(e instanceof Error ? e.message : 'Cancellation failed.') } }}>Request cancellation</button>}
        {execution.state === 'submission_unknown' && <p>Submission could not be confirmed. No automatic retry was made.</p>}
        {execution.state === 'completed' && !execution.assets.length && <p>No files were returned.</p>}
      </section>}
      </MediaStage>
      <div className="inspector">
        <h2>画像をつくる</h2>
        <div className="methods" aria-label="画像の生成方法">
          <button type="button" disabled={busy} aria-pressed={!googleImage} onClick={() => setGoogleImage(false)}>ローカル</button>
          <button type="button" disabled={busy} aria-pressed={googleImage} onClick={() => setGoogleImage(true)}>Nano Banana 3 · 有料</button>
        </div>
      {preferencesError && <p role="alert" className="error">{preferencesError}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {googleImage && !nanoReady && <div role="status" className="reference-note">
        {nanoStatus === 'off' ? '生成サーバーでNano Banana 3を利用できません。' :
          nanoStatus === 'error' ? 'Studioから生成サーバーに接続できませんでした。' : 'Nano Banana 3 の接続を確認中…'}
        {(nanoStatus === 'error' || nanoStatus === 'off') &&
          <button type="button" onClick={() => retryNano(x => x + 1)}>Google接続を再確認</button>}
      </div>}
      {(googleImage || nanoStatus !== 'idle' || nanoReady) && <NanoBanana connected={nanoReady} active={section === 'Image' && googleImage} key={session.accountKey ?? session.userName}
        csrf={session.csrfToken} busy={busy} submit={async payload => {
          const version = accountEpoch.current
          setBusy(true); setError(''); setExecution(null); setResultSettings(null)
          try {
            const created = await api.submit(payload, session.csrfToken)
            if (currentAccount(version)) {
              setExecution(created)
              window.location.hash = `execution/${created.id}`
            }
          } catch (e) {
            if (currentAccount(version)) setError(e instanceof Error ? e.message : 'Check job history before retrying.')
          } finally {
            if (currentAccount(version)) setBusy(false)
          }
        }} />}
        <div hidden={googleImage}>
      {discovery === null && <p role="status">ローカルの画像モデルを確認中…</p>}
      {discovery && !discovery.available && <section className="panel">
        <h2>ローカル画像生成を利用できません</h2>
        <p>Googleの画像生成は上の「Nano Banana 3」から選べます。</p>
        <button type="button" onClick={() => {
          const version = accountEpoch.current
          setDiscovery(null)
          api.discovery().then(value => { if (currentAccount(version)) setDiscovery(value) })
            .catch(() => { if (currentAccount(version)) setDiscovery({ available: false, checkpoints: [], loras: [], templates: [] }) })
        }}>Check again</button>
      </section>}
      <ImageEditor discovery={discovery ?? { available: false, checkpoints: [], loras: [], templates: [] }} busy={busy} form={form} setForm={setForm} csrf={session.csrfToken} onReset={() => { imageDraftEpoch.current += 1; setError('') }} onSubmit={async form => {
        const version = accountEpoch.current
        setBusy(true); setError(''); setExecution(null); setResultSettings(null)
        try { const created = await api.submit(form, session.csrfToken); if (currentAccount(version)) { setExecution(created); window.location.hash = `execution/${created.id}` } }
        catch (e) { if (currentAccount(version)) { setError(e instanceof Error ? e.message : 'Generation failed.'); api.discovery().then(value => { if (currentAccount(version)) setDiscovery(value) }).catch(() => {}) } }
        finally { if (currentAccount(version)) setBusy(false) }
      }} />
        </div>
      </div>
    </div></div>
      </div>
    </div></StudioContext.Provider></main></div>
}

function AccountSettings({ session, onChanged }: { session: Session; onChanged: (session: Session) => void }) {
  const [email, setEmail] = useState(session.userName ?? '')
  const [password, setPassword] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [message, setMessage] = useState('')
  const [passwordMessage, setPasswordMessage] = useState('')
  const [busy, setBusy] = useState(false)
  return <section className="panel"><h2>Login email</h2><p>Current email: {session.userName}</p>
    <form onSubmit={async event => {
      event.preventDefault(); setBusy(true); setMessage('')
      try {
        await api.changeEmail(email, password, session.csrfToken)
        onChanged(await api.session())
        setPassword('')
        setMessage('Email updated.')
      } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not update email.') }
      finally { setBusy(false) }
    }}>
      <label>New email<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label>Current password<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
      {message && <p role="status">{message}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Update email'}</button>
    </form>
    <h2>Change password</h2><p>Other signed-in sessions will be signed out.</p>
    <form onSubmit={async event => {
      event.preventDefault(); setBusy(true); setPasswordMessage('')
      try {
        await api.changePassword(currentPassword, newPassword, confirmPassword, session.csrfToken)
        setCurrentPassword(''); setNewPassword(''); setConfirmPassword('')
        setPasswordMessage('Password updated. Other sessions have been signed out.')
      } catch (e) { setPasswordMessage(e instanceof Error ? e.message : 'Could not update password.') }
      finally { setBusy(false) }
    }}>
      <label>Current password<input type="password" autoComplete="current-password" required value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} /></label>
      <label>New password<input type="password" autoComplete="new-password" required minLength={12} maxLength={256} value={newPassword} onChange={e => setNewPassword(e.target.value)} /></label>
      <label>Confirm new password<input type="password" autoComplete="new-password" required minLength={12} maxLength={256} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} /></label>
      {passwordMessage && <p role="status">{passwordMessage}</p>}
      <button className="primary" disabled={busy || newPassword !== confirmPassword}>{busy ? 'Saving…' : 'Update password'}</button>
    </form>
  </section>
}

function Account({ allowRegistration, onReady }: { allowRegistration: boolean; onReady: (session: Session) => void }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [register, setRegister] = useState(false)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  return <div className="center"><div className="login panel"><div className="brand">✦ <strong>FLAMORIS</strong><small>STUDIO</small></div>
    <h1>{register ? 'Create account' : 'Welcome back'}</h1><p>Sign in to your private Studio workspace.</p>
    <form onSubmit={async event => { event.preventDefault(); setBusy(true); setError(''); try {
      const session = await api.session(); await api.authenticate(register ? 'register' : 'login', email, password, session.csrfToken)
      onReady(await api.session())
    } catch (e) { setError(e instanceof Error ? e.message : 'Sign in failed.') } finally { setBusy(false) } }}>
      <label>Email<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label>Password<input type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 12 : undefined} value={password} onChange={e => setPassword(e.target.value)} /></label>
      {error && <p role="alert" className="error">{error}</p>}<button className="primary" disabled={busy}>{register ? 'Create account' : 'Sign in'}</button></form>
    {allowRegistration && <button className="text-button" onClick={() => { setRegister(!register); setError('') }}>{register ? 'Have an account? Sign in' : 'Need an account? Register'}</button>}
  </div></div>
}

export function ImageEditor({ discovery, onSubmit, onReset, busy, form, setForm, csrf }: { discovery: Discovery; onSubmit: (form: ImageSubmission) => void; onReset?: () => void; busy: boolean; form: ImageDraft; setForm: React.Dispatch<React.SetStateAction<ImageDraft>>; csrf: string }) {
  const [styles, setStyles] = useState<ImageStyle[]>([])
  const [selectedStyle, setSelectedStyle] = useState('')
  const [styleName, setStyleName] = useState('')
  const [styleError, setStyleError] = useState('')
  const [styleBusy, setStyleBusy] = useState(false)
  const [busyReferences, setBusyReferences] = useState<Record<string, boolean>>({})
  const [referenceAvailability, setReferenceAvailability] = useState<Record<string, boolean>>({})
  const referenceBusy = Object.values(busyReferences).some(Boolean)
  const [resetVersion, setResetVersion] = useState(0)
  const positivePrompt = useRef<HTMLTextAreaElement>(null)
  const [validationAttempt, setValidationAttempt] = useState(0)
  const validationFeedback = useRef<HTMLDivElement>(null)
  useEffect(() => { if (validationAttempt) validationFeedback.current?.focus() }, [validationAttempt])
  function clearInputs() {
    if (busy || referenceBusy || styleBusy) return
    onReset?.()
    setForm(initialImageDraft(discovery.checkpoints[0]?.name ?? ''))
    setSelectedStyle(''); setStyleName(''); setStyleError('')
    setValidationAttempt(0)
    setResetVersion(old => old + 1)
    positivePrompt.current?.form?.querySelectorAll('details').forEach(panel => { panel.open = false })
    positivePrompt.current?.focus()
  }
  const selected = discovery.workflows?.find(item => item.id === form.workflowId)
  const exactSelection = !form.workflowId ? (!form.workflowKind && form.definitionVersion == null && form.definitionDigest == null) : Boolean(selected?.selectable && (selected.kind === 'builtin' || selected.kind === 'registered-comfy') && form.workflowKind === selected.kind && selected.definitionVersion === form.definitionVersion && selected.definitionDigest === form.definitionDigest)
  const declared = selected?.recipeSchema === 10
  const validationMessages: string[] = []
  const report = (message: string) => { validationMessages.push(message) }
  const payload = selected ? workflowPayload(form, selected, report) : form.workflowId ? null : imagePayload(form, report)
  const spec = (role: string) => roleSpec(selected, role)
  const supports = (role: string) => !selected || Boolean(spec(role))
  const checkpoints = discovery.checkpoints.filter(item => !spec('checkpoint')?.enum || spec('checkpoint')!.enum!.includes(item.name))
  useEffect(() => { api.styles().then(page => setStyles(page.items)).catch(() => setStyleError('Could not load Styles.')) }, [])
  const set = <K extends keyof ImageDraft>(key: K, value: ImageDraft[K]) => setForm(old => ({ ...old, [key]: value }))
  const valid = declared ? Boolean(discovery.available && exactSelection && payload && !referenceBusy && (selected?.referenceRoles ?? []).every(key => Boolean(form.imageInputs?.[key]) && referenceAvailability[key] === true)) : discovery.available && !referenceBusy && (selected?.referenceRoles ?? []).every(role => Boolean(form[referenceFields[role]]) && referenceAvailability[role] === true) && exactSelection && payload !== null && discovery.checkpoints.some(item => item.name === form.checkpoint) &&
    form.loras.every(lora => discovery.loras.some(item => item.name === lora.name))
  const referenceRoles = Object.keys(referenceFields).filter(role => selected?.referenceRoles?.includes(role) || form[referenceFields[role]] || role === "initial_image" && (!selected || selected.kind === "builtin"))
  const referencesValid = (selected?.referenceRoles ?? []).every(role => Boolean(form[referenceFields[role]]) && referenceAvailability[role] === true)
  if (!discovery.available) report('Image service: unavailable. Use Check again before generating.')
  if (!exactSelection) report('Image template: reselect an available template; the saved selection is unavailable or has changed.')
  if (referenceBusy) report('Reference images: preparation is still in progress. Wait for it to finish, then press Generate again.')
  for (const role of selected?.referenceRoles ?? []) {
    const id = declared ? form.imageInputs?.[role] : form[referenceFields[role]]
    if (!id || referenceAvailability[role] !== true) {
      const label = declared ? selected?.parameters[role]?.label ?? role : { initial_image: 'Initial image', character_image: 'Character reference', style_image: 'Visual style reference', control_image: 'Pose / structure reference' }[role] ?? 'Reference image'
      report(`${label}: ${id ? 'the selected image is expired, unavailable or still being checked. Upload or choose an available image.' : 'upload or choose an image required by this template.'}`)
    }
  }
  if (!declared && !discovery.checkpoints.some(item => item.name === form.checkpoint)) report('Model: choose an installed image model from the list.')
  if (!declared && form.loras.some(lora => !discovery.loras.some(item => item.name === lora.name))) report('LoRA layers: a selected model is unavailable. Choose an installed LoRA or remove the layer.')
  if (!valid && !validationMessages.length) report('Image settings: the selected template cannot accept this draft. Reselect the template and check its parameters.')
  const style = styles.find(item => item.id === selectedStyle)
  async function styleAction(action: 'save' | 'update' | 'duplicate' | 'delete') {
    setStyleError(''); setStyleBusy(true)
    try {
      if (action === 'delete') {
        if (!style || !window.confirm(`Delete Style “${style.name}”?`)) return
        await api.deleteStyle(style.id, csrf)
        setStyles(old => old.filter(item => item.id !== style.id)); setSelectedStyle(''); setStyleName('')
      } else {
        const name = styleName.trim()
        if (!name) { setStyleError('Enter a Style name.'); return }
        const values = { name, positivePrompt: form.positivePrompt, negativePrompt: form.negativePrompt }
        if (action !== 'duplicate' && !values.positivePrompt.trim()) { setStyleError('Enter a Positive prompt first.'); return }
        const saved = action === 'update' && style ? await api.updateStyle(style.id, values, csrf) :
          action === 'duplicate' && style ? await api.duplicateStyle(style.id, name, csrf) : await api.createStyle(values, csrf)
        setStyles(old => [...old.filter(item => item.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)))
        setSelectedStyle(saved.id); setStyleName(saved.name)
      }
    } catch (e) { setStyleError(e instanceof Error ? e.message : 'Style operation failed.') }
    finally { setStyleBusy(false) }
  }
  return <form className="panel editor" aria-label="Local image" noValidate onSubmit={event => {
    event.preventDefault()
    if (busy) return
    if (!valid || !payload) { setValidationAttempt(old => old + 1); return }
    setValidationAttempt(0)
    onSubmit(payload)
  }}><div className="row"><div><span className="eyebrow">IMAGE GENERATOR</span><h2>Compose your image</h2></div><span className="badge">{discovery.available ? 'Service ready' : 'Service unavailable'}</span></div>
    <WorkflowPicker discovery={discovery} form={form} setForm={setForm} disabled={busy || referenceBusy} />
    {form.workflowId && !exactSelection && <p role="alert">This image template is unavailable. Your draft is preserved; select a ready template.</p>}
    {declared && selected && <DeclaredFields item={selected} form={form} setForm={setForm} csrf={csrf} busy={busy} referenceBusy={referenceBusy} busyReferences={busyReferences}
      onAvailability={(key, available) => setReferenceAvailability(old => old[key] === available ? old : ({ ...old, [key]: available }))}
      onBusy={(key, working) => setBusyReferences(old => ({ ...old, [key]: working }))} />}
    {!declared && <>
    <label>モデル<select required value={form.checkpoint} onChange={e => set('checkpoint', e.target.value)}><option value="">Choose a model</option>{form.checkpoint && !checkpoints.some(x => x.name === form.checkpoint) && <option value={form.checkpoint} disabled>{form.checkpoint} (unavailable for this template)</option>}{checkpoints.map(x => <option key={x.id} value={x.name}>{x.name}</option>)}</select></label>
    <details><summary>保存したプロンプト・スタイル</summary><div className="style-box"><div className="fields"><label>Style<select value={selectedStyle} onChange={e => { const found = styles.find(item => item.id === e.target.value); setSelectedStyle(e.target.value); setStyleName(found?.name ?? ''); if (found) setForm(old => ({ ...old, positivePrompt: found.positivePrompt, negativePrompt: found.negativePrompt })) }}><option value="">Choose a saved Style</option>{styles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Style name<input maxLength={100} value={styleName} onChange={e => setStyleName(e.target.value)} placeholder="Name this prompt recipe" /></label></div>
      <div className="row style-actions"><button type="button" disabled={styleBusy} onClick={() => styleAction('save')}>Save as new</button><button type="button" disabled={!style || styleBusy} onClick={() => styleAction('update')}>Update selected</button><button type="button" disabled={!style || styleBusy} onClick={() => styleAction('duplicate')}>Duplicate</button><button type="button" disabled={!style || styleBusy} onClick={() => styleAction('delete')}>Delete</button></div>
      {styleError && <p role="alert" className="error">{styleError}</p>}<small>Applying a Style changes the prompts; edits afterward are your own draft.</small></div></details>
    <label>描きたいもの<textarea ref={positivePrompt} required maxLength={20000} rows={4} placeholder="被写体、背景、光の雰囲気など…" value={form.positivePrompt} onChange={e => set('positivePrompt', e.target.value)} /></label>
    <label>入れたくないもの（任意）<textarea maxLength={20000} rows={2} value={form.negativePrompt} onChange={e => set('negativePrompt', e.target.value)} /></label>
    {referenceRoles.length > 0 && <details open={referenceRoles.some(role => selected?.referenceRoles?.includes(role) || form[referenceFields[role]])}>
    <summary>参照画像を準備する</summary>
    {referenceRoles.map(role => <ReferencePicker key={`${role}-${resetVersion}`} enabled={Boolean(discovery.managedInputReady && selected?.referenceRoles?.includes(role))}
      label={{ initial_image: "Initial image (img2img)", character_image: "Character reference", style_image: "Visual style reference", control_image: "Pose / structure reference" }[role]}
      help={selected?.referenceRoles?.includes(role) ? ({ initial_image: "Redraw this image. Lower denoise keeps more of the original.", character_image: "Use this character's appearance as a guide. Exact identity is not guaranteed.", style_image: "Use the colors and drawing style of this image as a guide.", control_image: "Upload a prepared pose, depth or edge map matching this workflow's ControlNet model. A photograph is not automatically converted." }[role]) : undefined}
      inputId={form[referenceFields[role]] as string | null | undefined} csrf={csrf} disabled={busy || (referenceBusy && !busyReferences[role])}
      onChange={id => { setForm(old => ({ ...old, [referenceFields[role]]: id })); setReferenceAvailability(old => ({ ...old, [role]: !id })) }}
      onAvailability={available => setReferenceAvailability(old => old[role] === available ? old : ({ ...old, [role]: available }))}
      onBusy={working => setBusyReferences(old => ({ ...old, [role]: working }))} />)}
    </details>}
    {Object.entries(referenceFields).some(([role, field]) => form[field] && !selected?.referenceRoles?.includes(role)) && <p role="alert">This workflow does not use every attached reference. Remove the reference images this workflow does not support, or choose another workflow.</p>}
    {!referencesValid && <p role="alert">Choose an available image for every reference used by this workflow.</p>}
    <div className="fields four">{(['width', 'height', 'steps', 'cfg'] as const).map(key => <label key={key}>{key}<input disabled={!supports(key)} type="number" min={spec(key)?.minimum ?? (key === 'steps' ? 1 : key === 'cfg' ? 0 : 64)} max={spec(key)?.maximum ?? (key === 'steps' ? 150 : key === 'cfg' ? 100 : 4096)} step={spec(key)?.multiple_of ?? (key === 'cfg' ? 'any' : key === 'steps' ? 1 : 8)} value={form[key]} onChange={e => set(key, e.target.value)} /></label>)}</div>
    <div className="size-presets"><span>Size presets</span>{[[512, 512], [768, 1024], [768, 1152], [768, 1344]].map(([width, height]) => <button type="button" disabled={!supports('width') || !supports('height')} key={`${width}-${height}`} onClick={() => setForm(old => ({ ...old, width: String(width), height: String(height) }))}>{width} × {height}</button>)}</div>
    <div className="fields"><label>Seed (blank = Auto)<input disabled={!supports("seed")} type="number" min={spec("seed")?.minimum ?? 0} max={Math.min(Number.MAX_SAFE_INTEGER, spec("seed")?.maximum ?? Number.MAX_SAFE_INTEGER)} step={spec("seed")?.multiple_of ?? 1} value={form.seed} onChange={e => set('seed', e.target.value)} /></label><button type="button" disabled={!supports("seed")} onClick={() => { if (selected) { const seed = legalSeed(spec("seed")); if (seed !== null) set("seed", String(seed)) } else { const bits = new Uint32Array(2); crypto.getRandomValues(bits); setForm(old => withRandomSeed(old, bits)) } }}>Randomize seed</button><button type="button" onClick={() => set('seed', '')}>Auto seed</button></div>
    <details key={`advanced-${resetVersion}`}><summary>Advanced generation settings</summary><div className="fields"><label>Sampler<input disabled={!supports("sampler")} value={form.sampler} maxLength={80} onChange={e => set('sampler', e.target.value)} /></label><label>Scheduler<input disabled={!supports("scheduler")} value={form.scheduler} maxLength={80} onChange={e => set('scheduler', e.target.value)} /></label><label>Denoise<input disabled={!supports("denoise")} type="number" min={spec("denoise")?.minimum ?? 0} max={spec("denoise")?.maximum ?? 1} step="any" value={form.denoise} onChange={e => set('denoise', e.target.value)} /></label></div></details>
    <div className="row"><strong>LoRA layers</strong><button type="button" disabled={form.loras.length >= 16 || !discovery.loras.length || (selected !== undefined && (spec("loras")?.max_items ?? 0) === 0)} onClick={() => set('loras', [...form.loras, { name: discovery.loras[0].name, strengthModel: '1', strengthClip: '1' }])}>+ Add LoRA</button></div>
    {form.loras.map((lora, index) => <div className="fields lora" key={index}><label>LoRA {index + 1}<select value={lora.name} onChange={e => set('loras', form.loras.map((x, i) => i === index ? { ...x, name: e.target.value } : x))}>{!discovery.loras.some(x => x.name === lora.name) && <option value={lora.name} disabled>{lora.name} (unavailable)</option>}{discovery.loras.map(x => <option key={x.id} value={x.name}>{x.name}</option>)}</select></label>
      {(['strengthModel', 'strengthClip'] as const).map(key => <label key={key}>{key}<input type="number" min="-20" max="20" step="any" value={lora[key]} onChange={e => set('loras', form.loras.map((x, i) => i === index ? { ...x, [key]: e.target.value } : x))} /></label>)}
      <button type="button" onClick={() => set('loras', form.loras.filter((_, i) => i !== index))}>Remove</button>{index > 0 && <button type="button" onClick={() => set('loras', form.loras.map((x, i) => i === index ? form.loras[index - 1] : i === index - 1 ? lora : x))}>Move up</button>}</div>)}
    {selected && form.loras.length > 0 && (spec('loras')?.max_items ?? 0) === 0 && <p role="alert">This template does not support the LoRA draft. Remove the layers or select a compatible template.</p>}
    </>}
    <small id="image-clear-help">Clear inputs resets prompts, reference, template, LoRAs and generation settings.</small>
    {validationAttempt > 0 && !valid && <div ref={validationFeedback} role="alert" tabIndex={-1} className="error" aria-label="Image generation needs attention"><strong>Check these settings before generating</strong><ul>{[...new Set(validationMessages)].map(message => <li key={message}>{message}</li>)}</ul><p>Your draft is preserved. No generation was submitted.</p></div>}
    <div className="row actions"><button type="button" aria-describedby="image-clear-help" disabled={busy || referenceBusy || styleBusy} onClick={clearInputs}>Clear inputs</button><button className="primary" disabled={busy}>{busy ? 'Submitting…' : 'Generate image ↗'}</button></div>
  </form>
}
