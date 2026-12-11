// @vitest-environment jsdom
import React, { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import YuE2NativeControls, { initialNativeYuE2Draft, nativeYuE2Fields, nativeYuE2Payload, type NativeYuE2Draft, type NativeYuE2Limits } from './YuE2NativeControls'
import contract from './fixtures/yue2-native-controls'
const limits: NativeYuE2Limits = { maxDuration: 120, maxSteps: 64, samplers: ['dpm_2', 'euler'], schedulers: ['sgm_uniform'] }
let host: HTMLDivElement, root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals() })
const valid = (): NativeYuE2Draft => ({ ...initialNativeYuE2Draft(limits), style: 'Japanese folk' })
async function edit(label: string, text: string) {
  const element = host.querySelector(`[aria-label="${label}"]`) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')!.set!.call(element, text)
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}
async function show(onChange = vi.fn()) {
  function Harness() {
    const [draft, setDraft] = useState(valid())
    return <YuE2NativeControls draft={draft} limits={limits} onChange={value => { setDraft(value); onChange(value) }} />
  }
  await act(async () => root.render(<Harness />))
  return onChange
}
test('all 25 controls and default payload match the Controller preparation contract', () => {
  expect(nativeYuE2Fields.map(f => f.key).sort()).toEqual(contract.controls.map(c => c.path.join('.')).sort())
  const payload = nativeYuE2Payload(valid(), limits)!
  for (const control of contract.controls) {
    const [group, name] = control.path
    const actual = name ? (payload[group] as Record<string, unknown>)[name] : payload[group]
    if ('default' in control.schema) expect(actual).toEqual(control.schema.default)
  }
  expect(payload).toMatchObject({ style: 'Japanese folk', semantic: { cfg_scale: null }, composition: { seed: 0 }, acoustic: { seed: 0 } })
})
test('stage seeds and sampling values remain independent', () => {
  const payload = nativeYuE2Payload({ ...valid(), 'composition.seed': '11', 'semantic.seed': '22', 'acoustic.seed': '33', 'acoustic.steps': '48' }, limits)
  expect(payload).toMatchObject({ composition: { seed: 11, temperature: 0.7 }, semantic: { seed: 22, temperature: 1 }, acoustic: { seed: 33, steps: 48 } })
})
test.each([
  ['style', ' '], ['lyrics', '\ud800'], ['lyrics', '\u0000'], ['lyrics', 'x'.repeat(4097)], ['style', 'x'.repeat(1025)],
  ['composition.seed', '9007199254740992'], ['composition.seed', '9007199254740991.1'], ['semantic.seed', ''], ['acoustic.seed', '-1'],
  ['semantic.max_duration', '121'], ['semantic.max_duration', 'NaN'], ['semantic.temperature', 'Infinity'],
  ['acoustic.steps', '65'], ['acoustic.steps', '1.5'], ['acoustic.denoise', '-0.1'], ['acoustic.scheduler', 'arbitrary'], ['mode', 'off'],
])('rejects invalid field %s without constructing a payload', (field, value) => {
  expect(nativeYuE2Payload({ ...valid(), [field]: value }, limits)).toBeNull()
})
test('provided score preserves exact edits; switching mode preserves draft and sends empty ABC', () => {
  const abc = 'X:1\nK:C\nCDEF|'
  const draft = { ...valid(), score_source: 'provided', abc }
  expect(nativeYuE2Payload(draft, limits)?.abc).toBe(abc)
  for (const score_source of ['off', 'generate']) expect(nativeYuE2Payload({ ...draft, score_source }, limits)?.abc).toBe('')
  expect(draft.abc).toBe(abc)
  for (const score of ['', '%%exec command', '%%include external', 'C\x7fD']) expect(nativeYuE2Payload({ ...draft, abc: score }, limits)).toBeNull()
})
test('nullable automatic CFG is distinct from explicit zero', () => {
  expect(nativeYuE2Payload(valid(), limits)).toMatchObject({ semantic: { cfg_scale: null } })
  expect(nativeYuE2Payload({ ...valid(), 'semantic.cfg_scale': '0' }, limits)).toMatchObject({ semantic: { cfg_scale: 0 } })
})
test('operator bounds narrow initial defaults and payload acceptance', () => {
  const small = { ...limits, maxDuration: 5, maxSteps: 8 }
  expect(nativeYuE2Payload({ ...initialNativeYuE2Draft(small), style: 'folk' }, small)).toMatchObject({ semantic: { max_duration: 5 }, acoustic: { steps: 8 } })
  expect(nativeYuE2Payload(valid(), small)).toBeNull()
  expect(nativeYuE2Payload(valid(), { ...limits, samplers: ['euler'] })).toBeNull()
  expect(nativeYuE2Payload(valid(), { ...limits, maxDuration: NaN })).toBeNull()
})
test('Unicode scalar count matches Python and missing/unknown fields fail closed', () => {
  expect(nativeYuE2Payload({ ...valid(), style: '😀'.repeat(1024) }, limits)).not.toBeNull()
  expect(nativeYuE2Payload({ ...valid(), unexpected: 'value' }, limits)).toBeNull()
  const draft = valid(); delete draft.mode
  expect(nativeYuE2Payload(draft, limits)).toBeNull()
})
test('controls expose separate groups, preserve ABC across mode changes, and perform no I/O', async () => {
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
  const changed = await show()
  expect([...host.querySelectorAll('legend')].map(node => node.textContent)).toEqual(['Song and score', 'Composition', 'Music generation', 'Audio synthesis'])
  await edit('Composition: Seed', '11'); await edit('Music generation: Seed', '22'); await edit('Audio synthesis: Seed', '33')
  await edit('Song and score: Score source', 'provided')
  expect(host.querySelector('[aria-label="Composition: Seed"]')).toBeNull()
  await edit('Song and score: ABC score', 'X:1\nK:C\nEFGA|')
  await edit('Song and score: Score source', 'off'); await edit('Song and score: Score source', 'provided')
  expect((host.querySelector('[aria-label="Song and score: ABC score"]') as HTMLTextAreaElement).value).toContain('EFGA')
  const draft = changed.mock.lastCall![0] as NativeYuE2Draft
  expect(nativeYuE2Payload(draft, limits)).toMatchObject({ composition: { seed: 11 }, semantic: { seed: 22 }, acoustic: { seed: 33 } })
  expect(fetch).not.toHaveBeenCalled(); expect(host.querySelector('form')).toBeNull()
})
test('disabled controls and invalid limits cannot enable actions', async () => {
  await act(async () => root.render(<YuE2NativeControls draft={valid()} limits={limits} disabled onChange={vi.fn()} />))
  expect([...host.querySelectorAll('fieldset')].every(field => field.disabled)).toBe(true)
  await act(async () => root.render(<YuE2NativeControls draft={valid()} limits={{ ...limits, schedulers: [] }} onChange={vi.fn()} />))
  expect(host.querySelector('[role="status"]')?.textContent).toBe('Music controls unavailable')
  expect(host.querySelector('input')).toBeNull()
})
