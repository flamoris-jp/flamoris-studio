/** Isolated Music editor controls. No routes, storage, discovery or submission. */
import React from 'react'

type Group = 'request' | 'composition' | 'semantic' | 'acoustic'
type Field = { key: string; label: string; group: Group; default: string;
  kind: 'text' | 'integer' | 'number' | 'select'; min?: number; max?: number;
  maxLength?: number; maxBytes?: number; options?: readonly string[]; nullable?: boolean }
const numeric = (group: Group, key: string, label: string, value: number, min: number, max: number, integer = false): Field =>
  ({ group, key: `${group}.${key}`, label, default: String(value), kind: integer ? 'integer' : 'number', min, max })
const seed = (group: Group) => numeric(group, 'seed', 'Seed', 0, 0, Number.MAX_SAFE_INTEGER, true)
export const nativeYuE2Fields: readonly Field[] = [
  { group: 'request', key: 'style', label: 'Style', default: '', kind: 'text', maxLength: 1024, maxBytes: 4096 },
  { group: 'request', key: 'lyrics', label: 'Lyrics', default: '', kind: 'text', maxLength: 4096, maxBytes: 16384 },
  { group: 'request', key: 'score_source', label: 'Score source', default: 'generate', kind: 'select', options: ['generate', 'provided', 'off'] },
  { group: 'request', key: 'mode', label: 'Planning mode', default: 'full', kind: 'select', options: ['full', 'melody'] },
  { group: 'request', key: 'abc', label: 'ABC score', default: '', kind: 'text', maxLength: 32768, maxBytes: 131072 },
  seed('composition'),
  numeric('composition', 'max_abc_tokens', 'ABC token limit', 8192, 1, 20000, true),
  numeric('composition', 'temperature', 'Temperature', 0.7, 0, 5),
  numeric('composition', 'top_p', 'Top P', 0.9, 0.01, 1),
  numeric('composition', 'top_k', 'Top K', 30, 1, 32768, true),
  numeric('composition', 'repetition_penalty', 'Repetition penalty', 1.005, 0.01, 10),
  numeric('composition', 'penalty_window', 'Penalty window', 100, 1, 20000, true),
  seed('semantic'),
  numeric('semantic', 'max_duration', 'Maximum seconds', 30, 0.04, 900),
  numeric('semantic', 'temperature', 'Temperature', 1, 0, 5),
  numeric('semantic', 'top_p', 'Top P', 0.95, 0.01, 1),
  numeric('semantic', 'top_k', 'Top K', 100, 1, 32768, true),
  numeric('semantic', 'repetition_penalty', 'Repetition penalty', 1.2, 0.01, 10),
  { ...numeric('semantic', 'cfg_scale', 'Guidance (blank: automatic)', 1, 0, 100), default: '', nullable: true },
  seed('acoustic'),
  numeric('acoustic', 'steps', 'Steps', 32, 1, 10000, true),
  numeric('acoustic', 'cfg', 'CFG', 1, 0, 100),
  { group: 'acoustic', key: 'acoustic.sampler_name', label: 'Sampler', default: 'dpm_2', kind: 'select' },
  { group: 'acoustic', key: 'acoustic.scheduler', label: 'Scheduler', default: 'sgm_uniform', kind: 'select' },
  numeric('acoustic', 'denoise', 'Denoise', 1, 0, 1),
]
export type NativeYuE2Draft = Record<string, string>
/** Backend-validated operator choices, never browser-authored policy. */
export type NativeYuE2Limits = { maxDuration: number; maxSteps: number; samplers: readonly string[]; schedulers: readonly string[] }
export function validNativeYuE2Limits(limits: NativeYuE2Limits): boolean {
  return Number.isFinite(limits.maxDuration) && limits.maxDuration >= 0.04 && limits.maxDuration <= 900 &&
    Number.isSafeInteger(limits.maxSteps) && limits.maxSteps >= 1 && limits.maxSteps <= 10000 &&
    [limits.samplers, limits.schedulers].every(items => Array.isArray(items) && items.length > 0 && items.length <= 256 && new Set(items).size === items.length && items.every(item => typeof item === 'string' && item.length > 0 && item.length <= 80)) &&
    limits.samplers.includes('dpm_2') && limits.schedulers.includes('sgm_uniform')
}
export function initialNativeYuE2Draft(limits: NativeYuE2Limits): NativeYuE2Draft {
  if (!validNativeYuE2Limits(limits)) throw new Error('Unsupported music limits')
  return { ...Object.fromEntries(nativeYuE2Fields.map(field => [field.key, field.default])),
    'semantic.max_duration': String(Math.min(30, limits.maxDuration)), 'acoustic.steps': String(Math.min(32, limits.maxSteps)) }
}
function options(field: Field, limits: NativeYuE2Limits) {
  return field.key === 'acoustic.sampler_name' ? limits.samplers : field.key === 'acoustic.scheduler' ? limits.schedulers : field.options || []
}
function ceiling(field: Field, limits: NativeYuE2Limits) {
  return field.key === 'semantic.max_duration' ? limits.maxDuration : field.key === 'acoustic.steps' ? limits.maxSteps : field.max
}
function boundedText(text: string, field: Field) {
  // Match Python Unicode scalar counts and UTF-8 byte bounds, including lone surrogates.
  return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(text) &&
    !/[\x00-\x08\x0b-\x1f]/.test(text) && [...text].length <= field.maxLength! && new TextEncoder().encode(text).length <= field.maxBytes!
}
export function nativeYuE2Payload(draft: NativeYuE2Draft, limits: NativeYuE2Limits): Record<string, unknown> | null {
  if (!validNativeYuE2Limits(limits) || Object.keys(draft).length !== nativeYuE2Fields.length) return null
  const payload: Record<string, unknown> = {}
  for (const field of nativeYuE2Fields) {
    const text = draft[field.key]
    if (typeof text !== 'string') return null
    let value: string | number | null = text
    if (field.kind === 'text') { if (!boundedText(text, field)) return null }
    else if (field.kind === 'select') { if (!options(field, limits).includes(text)) return null }
    else if (field.nullable && text === '') value = null
    else {
      if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null
      value = Number(text)
      if ((field.kind === 'integer' && !/^\d+$/.test(text)) || !Number.isFinite(value) || value < field.min! || value > ceiling(field, limits)! || (field.kind === 'integer' && !Number.isSafeInteger(value))) return null
    }
    const [group, name] = field.key.split('.')
    if (name) {
      if (!payload[group]) payload[group] = {}
      ;(payload[group] as Record<string, unknown>)[name] = value
    } else payload[group] = value
  }
  if (!draft.style.trim()) return null
  if (draft.score_source === 'provided') {
    if (!draft.abc.trim() || /\x7f/.test(draft.abc) || /^\s*%%(?:include|abc-include|write|exec)\b/im.test(draft.abc)) return null
  } else payload.abc = '' // Preserve the edited draft when toggling planning mode.
  return payload
}
const groups: readonly [Group, string][] = [['request', 'Song and score'], ['composition', 'Composition'], ['semantic', 'Music generation'], ['acoustic', 'Audio synthesis']]
export default function YuE2NativeControls({ draft, limits, disabled = false, compositionOnly = false, onChange }: {
  draft: NativeYuE2Draft; limits: NativeYuE2Limits; disabled?: boolean; compositionOnly?: boolean; onChange: (draft: NativeYuE2Draft) => void
}) {
  if (!validNativeYuE2Limits(limits)) return <p role="status">Music controls unavailable</p>
  return <section aria-label="YuE2 native controls">{groups.map(([group, title]) =>
    (compositionOnly && (group === 'semantic' || group === 'acoustic')) || (group === 'composition' && draft.score_source !== 'generate') ? null :
    <fieldset key={group} disabled={disabled}><legend>{title}</legend>{nativeYuE2Fields.filter(field => field.group === group && (field.key !== 'abc' || draft.score_source === 'provided')).map(field => {
      const change = (value: string) => onChange({ ...draft, [field.key]: value })
      return <label key={field.key}>{field.label}{field.kind === 'text' ?
        <textarea aria-label={`${title}: ${field.label}`} value={draft[field.key]} onChange={event => change(event.target.value)} /> : field.kind === 'select' ?
        <select aria-label={`${title}: ${field.label}`} value={draft[field.key]} onChange={event => change(event.target.value)}>{options(field, limits).map(item => <option key={item} value={item}>{item}</option>)}</select> :
        <input aria-label={`${title}: ${field.label}`} type="number" step={field.kind === 'integer' ? '1' : 'any'} min={field.min} max={ceiling(field, limits)} value={draft[field.key]} onChange={event => change(event.target.value)} />}</label>
    })}</fieldset>)}</section>
}
