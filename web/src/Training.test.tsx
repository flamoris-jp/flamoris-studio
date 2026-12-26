// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import Training from './Training'
import { api } from './api'

test('YuE2 requires explicit inclusion of tracks without metadata and displays receipt', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  vi.spyOn(api, 'trainingIndex').mockResolvedValue({ datasets: [{ name: 'Album', kind: 'music', start: true }], recent: [] })
  vi.spyOn(api, 'trainingSources').mockResolvedValue([{ id: 'track', name: 'song.wav', roles: ['media'], bytes: 120 }])
  const submit = vi.spyOn(api, 'trainingSubmit').mockResolvedValue({
    id: 'receipt123', name: 'Trial', dataset: 'Album', kind: 'music', count: 1, created: new Date().toISOString(),
  })
  try {
    await act(async () => root.render(<Training active csrf="token" />))
    const select = host.querySelector('select')!
    await act(async () => {
      select.value = 'Album'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    host.querySelector<HTMLInputElement>('input[name=name]')!.value = 'Trial'
    await act(async () => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
    const button = host.querySelector<HTMLButtonElement>('button[type=submit]')!
    await act(async () => button.click())
    expect(submit).not.toHaveBeenCalled()
    await act(async () => host.querySelector<HTMLInputElement>('input[type=checkbox][required]')!.click())
    await act(async () => button.click())
    expect(submit).toHaveBeenCalledWith({ dataset: 'Album', name: 'Trial', kind: 'music',
      rank: 2, steps: 96, seed: 42, seconds: 8,
      items: [{ id: 'track', allow_missing: true }] }, 'token')
    expect(host.textContent).toContain('receipt123')
    const start = vi.spyOn(api, 'trainingStart').mockResolvedValue({ status: 'queued' })
    const buttonStart = host.querySelector<HTMLButtonElement>('article button.primary')!
    await act(async () => { buttonStart.click(); buttonStart.click() })
    expect(start).toHaveBeenCalledTimes(1)
    expect(host.textContent).toContain('queued')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.restoreAllMocks()
  }
})
