// @vitest-environment jsdom
import React, { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import LegacyMusicResult from './Music'
import { api, type Asset, type Execution } from './api'

const REQUEST = '00000000-0000-4000-8000-000000000001'
const created: Execution = { id: '00000000-0000-4000-8000-000000000002', category: 'music', operation: 'music.generate', state: 'queued', submittedAt: '', assets: [] }
let host: HTMLDivElement, root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('crypto', { randomUUID: () => REQUEST })
  sessionStorage.clear(); window.location.hash = ''
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); sessionStorage.clear(); window.location.hash = ''; vi.restoreAllMocks(); vi.unstubAllGlobals() })
async function show(owner = 'owner-a', observer = vi.fn()) {
  function Editor() {
    const [execution, setExecution] = useState<Execution | null>(null)
    return <LegacyMusicResult csrf="csrf" accountKey={owner} execution={execution} onExecution={value => { observer(value); setExecution(value) }} />
  }
  await act(async () => root.render(<Editor key={owner} />))
  return observer
}

test('retired editors render nothing and make no network requests on a clean session', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  await show()
  expect(host.childElementCount).toBe(0)
  expect(fetch).not.toHaveBeenCalled()
})

test('an old uncertain request is looked up by UUID without replay, even after a failed lookup', async () => {
  const key = 'flamoris.music.pending:owner-a'
  sessionStorage.setItem(key, REQUEST)
  const lookup = vi.spyOn(api, 'musicRequest').mockRejectedValueOnce(new Error()).mockResolvedValue(created)
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const observed = await show()
  expect(host.querySelector('form')).toBeNull()
  expect(sessionStorage.getItem(key)).toBe(REQUEST)
  expect(host.textContent).toContain('No resubmission')
  await act(async () => host.querySelector('button')!.click())
  expect(lookup.mock.calls).toEqual([[REQUEST], [REQUEST]])
  expect(observed).toHaveBeenCalledWith(created)
  expect(fetch).not.toHaveBeenCalled()
  expect(host.textContent).toContain('Request cancellation')
})

test('a historical transcription retains MIDI download and optional ABC warning', async () => {
  const key = 'flamoris.music.pending:owner-a'
  sessionStorage.setItem(key, REQUEST)
  const midi = {id: 'midi', mediaKind: 'midi', mimeType: 'audio/midi', displayName: 'melody.mid', downloadUrl: '/owned/midi'} as Asset
  vi.spyOn(api, 'musicRequest').mockResolvedValue({...created, operation: 'music.transcribe',
    state: 'completed', warnings: ['abc_unavailable'], assets: [midi]})
  await show()
  expect(host.textContent).toContain('Transcription result')
  expect(host.textContent).toContain('ABC score was unavailable')
  expect(host.querySelector('a')?.getAttribute('href')).toBe('/owned/midi')
  expect(host.querySelector('form')).toBeNull()
  expect(sessionStorage.getItem(key)).toBeNull()
})

test('switching accounts discards a late legacy receipt', async () => {
  sessionStorage.setItem('flamoris.music.pending:owner-a', REQUEST)
  let resolve!: (value: Execution) => void
  vi.spyOn(api, 'musicRequest').mockReturnValue(new Promise<Execution>(done => { resolve = done }))
  const previous = await show()
  const current = await show('owner-b')
  await act(async () => resolve(created))
  expect(previous).not.toHaveBeenCalled()
  expect(current).not.toHaveBeenCalled()
  expect(host.childElementCount).toBe(0)
})
