export type Session = { authenticated: boolean; userName: string | null; csrfToken: string; allowRegistration: boolean; accountKey?: string | null }
export type Model = { id: string; name: string }
export type ParameterSpec = { type: string; label?: string; model_kind?: string; role?: string; required?: boolean; default?: unknown; minimum?: number; maximum?: number; multiple_of?: number; enum?: (string | number | boolean)[]; pattern?: string; min_length?: number; max_length?: number; max_items?: number; min_items?: number; max_bytes?: number }
export type Workflow = { id: string; kind: string; name: string; selectable: boolean; referenceRoles?: string[]; recipeSchema?: number; liveProviderVerified?: boolean | null; reason: string | null; definitionVersion: number | null; definitionDigest: string | null; image: { mode: string; profile: string; dimensions: { mode: string; width?: number; height?: number } }; parameters: Record<string, ParameterSpec> }
export type PostprocessInput = { sourceInputId: string; mode: "interpolate" | "upscale"; width?: number; height?: number; seed?: number }
export type ManagedInput = { id: string; mimeType?: string; sizeBytes?: number; available: boolean; expiresAt?: string; thumbnailUrl: string | null; sourceAssetId?: string | null }
export type Discovery = { nanoBanana?: boolean; available: boolean; templates: string[]; checkpoints: Model[]; loras: Model[]; workflows?: Workflow[]; managedInputReady?: boolean }
export type VideoWorkflow = Omit<Workflow, 'image'> & { video: { profile: 'wan-video-v1' | 'minimax-h3-video-v1' | 'ltx-video-v1'; mode: 'i2v' | 'flf2v' } }
export type VideoDiscovery = { omni?: boolean; available: boolean; workflows: VideoWorkflow[]; managedInputReady: boolean }
export type OmniInput = {
  direction?: import("./SharedMedia").Draft
  workflowId: 'gemini-omni-1.2-flash'; videoInputId?:string; silent?:boolean; prompt: string; aspect_ratio: string; mode: string
  duration: number; resolution: string; imageInputs: Record<string, string>; accept_google_charge: true
}
export type VideoInput = { workflowId: string; definitionVersion: number; definitionDigest: string; additionalParameters: Record<string, unknown>; imageInputs: Record<string, string> }
export type OutputRole = { port: string; role: string; index: number }
export type AssetKind = 'all' | 'image' | 'video' | 'music' | 'speech' | 'other'
export type Asset = { id: string; executionId: string; displayName: string; mimeType: string; mediaKind: string; sizeBytes: number | null; width: number | null; height: number | null; createdAt: string; hasThumbnail: boolean; previewUrl: string; downloadUrl: string; thumbnailUrl: string; source?: 'generation'; origin?: 'studio' | 'external'; previewKind?: 'image' | 'audio' | 'video' | 'file'; outputRole?: OutputRole | null; category?: Exclude<AssetKind, 'all'> }
export type ImageSettings = { imageInputs?: Record<string, string>; workflowId?: string; workflowKind?: string; definitionVersion?: number | null; definitionDigest?: string | null; referenceInputId?: string | null; characterInputId?: string | null; styleInputId?: string | null; controlInputId?: string | null; additionalParameters?: Record<string, unknown>; positivePrompt: string; negativePrompt: string; checkpoint: string; width: number; height: number; steps: number; cfg: number; seed: number; sampler?: string; scheduler?: string; denoise?: number; loras?: { name: string; strengthModel: number; strengthClip: number }[] }
export type ImagePreferences = Pick<ImageSettings, 'width' | 'height' | 'steps' | 'cfg'>
export type ImageStyle = { id: string; name: string; positivePrompt: string; negativePrompt: string; createdAt: string; updatedAt: string }
export type AssetDetail = Asset & { state: string; submittedAt: string; settings: Partial<ImageSettings>; referenceInput?: ManagedInput | null; referenceInputs?: Record<string, ManagedInput>; workflowAvailable?: boolean; attachments?: Asset[] }
export type AssetPage = { items: Asset[]; nextOffset: number | null }
export type Deletion = { results: { id: string; deleted: boolean; error?: string }[] }
export type Execution = { googleFailure?: { code: string; reason?: string | null }; id: string; state: string; submittedAt: string; assets: Asset[]; category?: string; operation?: string; warnings?: string[] }
export type VoiceInput = { sourceInputId: string; referenceInputId: string; mode: "speech" | "singing"; diffusion_steps: number; length_adjust: number; inference_cfg_rate: number; auto_f0_adjust: boolean; semi_tone_shift: number }
export type SpeechInput = { text: string; caption: string; seconds: number | null; steps: number; seed: number | null; referenceInputId?: string; cfg_scale_speaker?: number; speaker_kv_scale?: number }

const receiptMessages = new Map(Object.entries({
  receipt_metadata: 'The generation service returned an invalid upload receipt.',
  receipt_identity: 'The returned image identity did not match this upload.',
  receipt_provenance: 'The returned image source did not match this upload.',
  receipt_media: 'The returned image format did not match the uploaded file.',
  receipt_size: 'The returned image size did not match the uploaded file.',
  receipt_digest: 'The uploaded image checksum could not be verified.',
  receipt_timestamps: 'The generation service returned invalid creation or expiry times.',
  receipt_lifetime: 'The generation service returned an image lifetime outside the 24-hour limit.',
  receipt_clock: 'The generation service clock is ahead of Studio beyond the allowed tolerance. Ask the operator to check server time synchronization.',
  receipt_expired: 'The uploaded image receipt has already expired. Ask the operator to check server time synchronization.',
}))

async function observedFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const connection = /^\/api\/assistant\/(availability|models|start|switch)$/.test(path)
  let response: Response
  try { response = await fetch(path, { credentials: 'same-origin', ...options }) }
  catch (failure) {
    if (!connection && !(failure instanceof DOMException && failure.name === 'AbortError')) typeof window !== 'undefined' && window.dispatchEvent(new CustomEvent('studio-request-failure', { detail: { kind: 'network_failure' } }))
    throw failure
  }
  if (!response.ok && (!connection || response.status === 401)) notifyHTTPFailure(response)
  return response
}
function responseReference(response: Response): string | undefined {
  const requestId = response.headers?.get('X-Request-ID') ?? undefined
  return requestId && /^[a-f0-9]{32}$/.test(requestId) ? requestId : undefined
}
function notifyHTTPFailure(response: Response) {
  const reference = responseReference(response)
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('studio-request-failure', { detail: { requestId: reference, kind: reference ? undefined : 'http_failure', status: response.status } }))
}
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await observedFetch(path, options)
  const reference = responseReference(response)
  if (!response.ok) {
    const rawBody = await response.json().catch(() => ({}))
    const body = rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {}
    if (response.status === 401) throw new HTTPFailure('Session expired. Refresh and sign in again.', 401, undefined, reference)
    let reason = typeof body.detail === 'string' ? new Map(Object.entries({
      'Reference storage quota reached': 'reference_quota',
      'Reference storage is busy': 'reference_busy',
      'Reference upload was incomplete': 'incomplete_upload',
      'Image upload metadata could not be verified': 'upload_receipt_invalid',
      'Image upload was rejected by the generation service': 'upload_rejected',
    })).get(body.detail) : undefined
    if (response.status === 422 && reason === 'upload_receipt_invalid' && typeof body.reason === 'string' && receiptMessages.has(body.reason)) reason = body.reason
    throw new HTTPFailure(body.message || body.error || `Request failed (${response.status}).`, response.status, reason, reference)
  }
  const text = await response.text()
  return (text ? JSON.parse(text) : undefined) as T
}
const post = <T>(path: string, body: unknown, csrf: string) => request<T>(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf }, body: JSON.stringify(body),
})
async function syncExternal(cursor: number, csrf: string, signal?: AbortSignal) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal?.addEventListener('abort', cancel, { once: true })
  if (signal?.aborted) controller.abort()
  const deadline = globalThis.setTimeout(cancel, 110000)
  try {
    return await request<{ imported: number; nextCursor: number; hasMore: boolean }>('/api/generation/external-import/sync', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf },
      body: JSON.stringify({ cursor }), signal: controller.signal,
    })
  } finally {
    clearTimeout(deadline)
    signal?.removeEventListener('abort', cancel)
  }
}
export const imageUploadLimit = 8 * 1024 * 1024
export const imageUploadTypes = ['image/png', 'image/jpeg', 'image/webp']
async function uploadInput(file: File, csrf: string): Promise<ManagedInput> {
  if (!imageUploadTypes.includes(file.type) || file.size < 1 || file.size > imageUploadLimit) throw new Error('Choose one PNG, JPEG or WebP image up to 8 MiB.')
  const controller = new AbortController()
  const deadline = globalThis.setTimeout(() => controller.abort(), 100000)
  try {
    return await request<ManagedInput>('/api/generation/inputs/upload', {
      method: 'POST', headers: { 'Content-Type': file.type, 'X-CSRF-TOKEN': csrf }, body: file, signal: controller.signal,
    })
  } finally { clearTimeout(deadline) }
}
export class HTTPFailure extends Error {
  status: number
  reason?: string
  requestId?: string
  constructor(message: string, status: number, reason?: string, requestId?: string) {
    super(message + (requestId ? ` Reference: ${requestId}` : ''))
    this.status = status; this.reason = reason; this.requestId = requestId
  }
}
export function imageUploadError(failure: unknown): string {
  let message = 'Could not confirm the image upload. Check your connection before trying again.'
  if (failure instanceof HTTPFailure) {
    const status = failure.status
    if (status === 401) message = 'Your session expired (HTTP 401). Sign in again before uploading.'
    else if (status === 403) message = 'The upload was not authorized (HTTP 403). Refresh Studio before trying again.'
    else if (status === 409 && failure.reason === 'reference_quota') message = 'Reference-image storage is full (HTTP 409). Keep any already attached image; try again after storage is freed.'
    else if (status === 409 && failure.reason === 'reference_busy') message = 'Reference storage is busy (HTTP 409). Wait for the other operation to finish before trying again.'
    else if (status === 409) message = 'The image upload was refused (HTTP 409).'
    else if (status === 413) message = 'The server rejected the upload size (HTTP 413). Studio accepts images up to 8 MiB.'
    else if (status === 415) message = 'This image format is not supported (HTTP 415). Choose a PNG, JPEG or WebP image.'
    else if (status === 422) message = receiptMessages.has(failure.reason ?? '') ? `${receiptMessages.get(failure.reason!)} (HTTP 422).` : new Map(Object.entries({
      incomplete_upload: 'The image upload was incomplete (HTTP 422).',
      upload_receipt_invalid: 'Studio could not verify the uploaded image (HTTP 422).',
      upload_rejected: 'The generation service rejected the image upload (HTTP 422).',
    })).get(failure.reason ?? '') ?? 'The image upload failed validation (HTTP 422).'
    else if (status === 429) message = 'Another reference file is uploading (HTTP 429). Wait for it to finish before trying again.'
    else if (status >= 500) message = `The upload service could not confirm the image (HTTP ${status}).`
  }
  return message + ' Your draft is preserved. No automatic retry was made.'
}
export type AgentModel = { id: string; display_name: string; data_flow: "local_only" | "remote_authorized" }
export type Personality = { revision: number; display_name: string; sections: { title: string; content: string }[]; can_edit: boolean; scope: "shared_agent"; updated_at: string; sessionKey: string }
export type AssistantAvailability = { available: boolean; state: 'idle' | 'ready' | 'offline' | 'busy' | 'unknown' | 'unavailable'; sessionKey?: string; expiresAt?: string; sessionExpiresAt?: string; modelId?: string; remoteConsent?: boolean }
export type AssistantAnswer = { requestHandle: string; sessionKey: string; text: string; provenance: { model: string; provider: string; execution_id?: string } }
export class AssistantFailure extends Error {
  uncertain: boolean
  constructor(message: string, uncertain: boolean, readonly requestId?: string) { super(message + (requestId ? ` Reference: ${requestId}` : '')); this.uncertain = uncertain }
}
export type IntelligenceModel = { id: string; contextTokens: number; maxOutputTokens: number; available: boolean }
export type IntelligenceDiscovery = { available: boolean; models: IntelligenceModel[]; capabilities: string[]; dataFlow?: string; reason?: string }
export type IntelligenceInput = { requestId: string; modelId: string; capabilityId: string; input: string; instruction: string; maxOutputTokens: number; temperature: number }
export type IntelligenceAnswer = { requestId: string; executionId: string; text: string; finishReason: 'stop' | 'length'; modelId: string; capabilityId: string; elapsedMs: number; usage: { input_tokens: number; output_tokens: number; total_tokens: number } | null }
export class IntelligenceFailure extends Error {
  constructor(message: string, readonly uncertain: boolean, readonly requestId?: string) { super(message + (requestId ? ` Reference: ${requestId}` : '')) }
}
async function intelligenceExecute(payload: IntelligenceInput, csrf: string): Promise<IntelligenceAnswer> {
  const controller = new AbortController()
  // The backend's 150-second bound cannot bound a stalled browser/proxy connection.
  // Aborting receipt is uncertain; it does not prove provider cancellation.
  const deadline = globalThis.setTimeout(() => controller.abort(), 170000)
  try {
    let response: Response
    try {
      response = await observedFetch('/api/intelligence/execute', { credentials: 'same-origin', method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf }, body: JSON.stringify(payload) })
    } catch { throw new IntelligenceFailure('Inference outcome could not be confirmed. No automatic retry was made.', true) }
    let body: Record<string, unknown>
    try { body = await response.json() }
    catch { throw new IntelligenceFailure('Inference outcome could not be confirmed. No automatic retry was made.', true) }
    if (!response.ok) {
      const message = typeof body.message === 'string' ? body.message : typeof body.detail === 'string' ? body.detail : 'Inference unavailable.'
      const uncertain = typeof body.uncertain === 'boolean' ? body.uncertain : response.status >= 500 || response.status === 401 || /already recorded|result withheld/.test(message)
      throw new IntelligenceFailure(message, uncertain, responseReference(response))
    }
    if (body.requestId !== payload.requestId || body.modelId !== payload.modelId || body.capabilityId !== payload.capabilityId || typeof body.text !== 'string' || !['stop', 'length'].includes(String(body.finishReason))) {
      throw new IntelligenceFailure('Inference result could not be confirmed.', true)
    }
    return body as IntelligenceAnswer
  } finally { globalThis.clearTimeout(deadline) }
}
async function assistantAsk(payload: unknown, csrf: string): Promise<AssistantAnswer> {
  let response: Response
  try {
    response = await observedFetch('/api/assistant/ask', { credentials: 'same-origin', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf }, body: JSON.stringify(payload) })
  } catch { throw new AssistantFailure('Assistant outcome could not be confirmed.', true) }
  if (!response.ok) {
    const body = await response.json().catch(() => { throw new AssistantFailure('Assistant outcome could not be confirmed.', true) })
    const message = typeof body.detail === 'string' ? body.detail : 'Assistant request failed.'
    throw new AssistantFailure(message, response.status >= 500 || response.status === 401 || /already recorded|result withheld/.test(message), responseReference(response))
  }
  try { return await response.json() as AssistantAnswer }
  catch { throw new AssistantFailure('Assistant outcome could not be confirmed.', true) }
}
export type DiagnosticEvent = {
  id: number; time: string; requestId: string; level: string; component: string;
  operation: string; phase: string; route: string; method: string; reason?: string;
  status?: number; elapsedMs?: number;
  exceptions?: { type: string; frames: { file: string; line: number; function: string }[] }[];
}
export type DiagnosticPage = { items: DiagnosticEvent[]; nextCursor: number | null; canViewAll: boolean; scope: string }
export type DiagnosticQuery = { requestId?: string; level?: string; component?: string; before?: number; scope?: string }
export const api = {
  trainingScore: <T>(id: string, i: number) => request<T>('/api/training/' + id + '/scores/' + i),
  trainingDerive: <T>(id: string, data: unknown, csrf: string) => post<T>('/api/training/' + id + '/derive', data, csrf),
  trainingStart: <T>(id: string, csrf: string) => post<T>('/api/training/' + id + '/start', {}, csrf),
  trainingStatus: <T>(id: string) => request<T>('/api/training/' + id + '/status'),
  trainingIndex: <T>() => request<T>('/api/training'),
  trainingSources: <T>(dataset: string, kind: string) => request<T>('/api/training/sources?' + new URLSearchParams({dataset, kind})),
  trainingSubmit: <T>(data: unknown, csrf: string) => post<T>('/api/training', data, csrf),
  sharedMedia: <T>(action:string, payload:unknown, csrf:string) => post<T>("/api/generation/media",{action,payload},csrf),
  exchangeUsage: () => request<ExchangeUsage>('/api/diagnostics/exchange'),
  logs: (query: DiagnosticQuery = {}) => request<DiagnosticPage>(`/api/diagnostics/logs?${new URLSearchParams(Object.entries(query).filter(([, value]) => value !== undefined && value !== '').map(([key, value]) => [key, String(value)]))}`),
  reportDiagnostic: async (kind: 'network_failure' | 'script_error' | 'unhandled_rejection' | 'http_failure', csrf: string, status?: number) => {
    try {
      const response = await fetch('/api/diagnostics/client', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf }, body: JSON.stringify({ kind, status }) })
      const id = response.headers?.get('X-Request-ID')
      return response.ok && id && /^[a-f0-9]{32}$/.test(id) ? id : undefined
    } catch { return undefined }
  },
  intelligenceDiscovery: () => request<IntelligenceDiscovery>('/api/intelligence/discovery'),
  intelligenceExecute,
  assistantModels: (csrf: string) => post<{ models: AgentModel[]; defaultModelId?: string }>('/api/assistant/models', {}, csrf),
  assistantStart: (modelId: string, csrf: string, onlyIfIdle = false) => post<{ sessionKey: string; modelId: string }>('/api/assistant/start', onlyIfIdle ? { modelId, onlyIfIdle } : { modelId }, csrf),
  assistantSwitch: (payload: { requestId: string; sessionKey: string; expectedModelId: string; modelId: string }, csrf: string) => post<{ sessionKey: string; modelId: string; remoteConsent: boolean }>('/api/assistant/switch', payload, csrf),
  personality: (csrf: string) => post<Personality>('/api/assistant/personality', {}, csrf),
  personalityHistory: (csrf: string, beforeRevision?: number) => post<{ versions: Personality[]; beforeRevision: number | null }>('/api/assistant/personality/history', { ...(beforeRevision ? { beforeRevision } : {}) }, csrf),
  personalitySave: (payload: unknown, csrf: string) => post<{ revision: number; duplicate: boolean }>('/api/assistant/personality/save', payload, csrf),
  assistantAvailability: (csrf: string) => post<AssistantAvailability>('/api/assistant/availability', {}, csrf),
  assistantAsk,
  session: () => request<Session>('/api/session'),
  authenticate: (action: 'login' | 'register', email: string, password: string, csrf: string) => post(`/api/auth/${action}`, { email, password }, csrf),
  logout: (csrf: string) => post('/api/auth/logout', {}, csrf),
  changeEmail: (email: string, currentPassword: string, csrf: string) =>
    post<{ userName: string }>('/api/account/email', { email, currentPassword }, csrf),
  changePassword: (currentPassword: string, newPassword: string, confirmPassword: string, csrf: string) =>
    post<{ ok: boolean }>('/api/account/password', { currentPassword, newPassword, confirmPassword }, csrf),
  nanoAvailability: () => request<{ nanoBanana: boolean }>('/api/generation/image/nano-availability'),
  discovery: () => request<Discovery>('/api/generation/image/discovery'),
  postprocessDiscovery: () => request<{ interpolate: boolean; upscale: boolean }>("/api/generation/video/postprocess/discovery"),
  postprocessSubmit: (input: PostprocessInput, requestId: string, csrf: string) => post<Execution>("/api/generation/video/postprocess/jobs", { ...input, requestId }, csrf),
  postprocessRequest: (id: string) => request<Execution>(`/api/generation/video/postprocess/requests/${encodeURIComponent(id)}`),
  uploadVideo: async (file: File, csrf: string) => {
    if (!/\.mp4$/i.test(file.name) || file.size < 1 || file.size > 8 * 1024 * 1024) throw new Error("Choose an MP4 up to 8 MiB.")
    const controller = new AbortController(), deadline = globalThis.setTimeout(() => controller.abort(), 100000)
    try { return await request<ManagedInput>("/api/generation/inputs/upload", { method: "POST", headers: { "Content-Type": "video/mp4", "X-CSRF-TOKEN": csrf }, body: file, signal: controller.signal }) }
    finally { globalThis.clearTimeout(deadline) }
  },
  videoDiscovery: () => request<VideoDiscovery>('/api/generation/video/discovery'),
  videoSubmit: (input: VideoInput | OmniInput, requestId: string, csrf: string) => post<Execution>('/api/generation/video/jobs', { ...input, requestId }, csrf),
  videoRequest: (requestId: string) => request<Execution>(`/api/generation/video/requests/${encodeURIComponent(requestId)}`),
  musicRequest: (requestId: string) => request<Execution>(`/api/generation/music/requests/${encodeURIComponent(requestId)}`),
  nativeMusicDiscovery: () => request<{compose: boolean; generate: boolean; limits?: import('./YuE2NativeControls').NativeYuE2Limits}>('/api/generation/music/native/discovery'),
  nativeMusicSubmit: (parameters: Record<string, unknown>, operation: 'compose' | 'generate', requestId: string, csrf: string) => post<Execution>('/api/generation/music/native/jobs', {parameters, operation, requestId}, csrf),
  nativeMusicRequest: (id: string) => request<Execution>(`/api/generation/music/native/requests/${encodeURIComponent(id)}`),
  nativeMusicScore: async (executionId: string, assetId: string) => {
    const response = await fetch(`/api/executions/${encodeURIComponent(executionId)}/assets/${encodeURIComponent(assetId)}/download`, {credentials: 'same-origin', redirect: 'error'})
    if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'text/vnd.abc' || !response.body) throw new Error('Score unavailable')
    const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0
    try {
      while (true) { const {done, value} = await reader.read(); if (done) break; size += value.length; if (size > 131072) { await reader.cancel(); throw new Error('Score too large') }; chunks.push(value) }
    } finally { reader.releaseLock() }
    const bytes = new Uint8Array(size); let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
    return new TextDecoder('utf-8', {fatal: true}).decode(bytes)
  },
  voiceDiscovery: () => request<{ available: boolean }>("/api/generation/voice/discovery"),
  voiceSubmit: (input: VoiceInput, requestId: string, csrf: string) => post<Execution>("/api/generation/voice/jobs", { ...input, requestId }, csrf),
  voiceRequest: (id: string) => request<Execution>(`/api/generation/voice/requests/${encodeURIComponent(id)}`),
  speechDiscovery: () => request<{ available: boolean; referenceAvailable?: boolean; speakerControlsAvailable?: boolean; referenceSpeakerControlsAvailable?: boolean }>('/api/generation/speech/discovery'),
  speechSubmit: (input: SpeechInput, requestId: string, csrf: string) => post<Execution>('/api/generation/speech/jobs', { ...input, requestId }, csrf),
  speechRequest: (requestId: string) => request<Execution>(`/api/generation/speech/requests/${encodeURIComponent(requestId)}`),
  imagePreferences: () => request<ImagePreferences>('/api/generation/image/preferences'),
  saveImagePreferences: (preferences: ImagePreferences, csrf: string) => request<ImagePreferences>('/api/generation/image/preferences', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf }, body: JSON.stringify(preferences) }),
  styles: () => request<{ items: ImageStyle[] }>('/api/generation/image/styles'),
  createStyle: (style: Pick<ImageStyle, 'name' | 'positivePrompt' | 'negativePrompt'>, csrf: string) => post<ImageStyle>('/api/generation/image/styles', style, csrf),
  updateStyle: (id: string, style: Pick<ImageStyle, 'name' | 'positivePrompt' | 'negativePrompt'>, csrf: string) => request<ImageStyle>(`/api/generation/image/styles/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf }, body: JSON.stringify(style) }),
  duplicateStyle: (id: string, name: string, csrf: string) => post<ImageStyle>(`/api/generation/image/styles/${encodeURIComponent(id)}/duplicate`, { name }, csrf),
  deleteStyle: (id: string, csrf: string) => request<{ ok: boolean }>(`/api/generation/image/styles/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'X-CSRF-TOKEN': csrf } }),
  createInput: (assetId: string, csrf: string) => post<ManagedInput>('/api/generation/inputs', { assetId }, csrf),
  uploadInput,
  uploadReferenceAudio: async (file: File, csrf: string) => {
    if (file.size < 1 || file.size > 8 * 1024 * 1024 || !/\.wav$/i.test(file.name))
      throw new Error('Choose one PCM16 WAV up to 8 MiB and 30 seconds.')
    const controller = new AbortController()
    const deadline = globalThis.setTimeout(() => controller.abort(), 100000)
    try {
      return await request<ManagedInput>('/api/generation/inputs/upload', {
        method: 'POST', headers: { 'Content-Type': 'audio/wav', 'X-CSRF-TOKEN': csrf },
        body: file, signal: controller.signal,
      })
    } finally { globalThis.clearTimeout(deadline) }
  },
  input: (id: string) => request<ManagedInput>(`/api/generation/inputs/${encodeURIComponent(id)}`),
  deleteInput: (id: string, csrf: string) => request<ManagedInput>(`/api/generation/inputs/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'X-CSRF-TOKEN': csrf } }),
  submit: (image: unknown, csrf: string) => post<Execution>('/api/generation/image/jobs', image, csrf),
  execution: (id: string) => request<Execution>(`/api/executions/${encodeURIComponent(id)}`),
  result: (id: string) => request<Execution>(`/api/executions/${encodeURIComponent(id)}/result`),
  cancel: (id: string, csrf: string) => post<Execution>(`/api/executions/${encodeURIComponent(id)}/cancel`, {}, csrf),
  assets: (offset = 0, kind: AssetKind = 'all') => request<AssetPage>(`/api/assets?offset=${offset}${kind === 'all' ? '' : `&kind=${kind}`}`),
  syncExternal,
  externalWait: () => request<{ wait: string | null }>('/api/generation/external-import/wait', { cache: 'no-store' }),
  detachWait: (jobId: string, csrf: string) => post<{ detached: string }>('/api/generation/external-import/detach', { jobId, confirm: 'local-only' }, csrf),
  externalImportAvailability: () => request<{ available: boolean }>('/api/generation/external-import'),
  importExternal: (jobId: string, csrf: string) => post<Execution>('/api/generation/external-import', { jobId }, csrf),
  asset: (id: string) => request<AssetDetail>(`/api/assets/${encodeURIComponent(id)}`),
  deleteAssets: (ids: string[], csrf: string) => post<Deletion>('/api/assets/delete', { ids }, csrf),
}

export type ExchangeUsage = {
  active: number; job_limit: number; history: number; reserved_bytes: number; quota_bytes: number
  free_bytes: number; reserve_bytes: number; file_bytes: number; grace_seconds: number
  cloud_on_ack: boolean; automatic_copies: boolean; blocked_by: null | 'job_limit' | 'reserved_bytes' | 'disk_space'
}
