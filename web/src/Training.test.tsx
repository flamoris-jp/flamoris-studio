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
    id: 'receipt123', profile: 'sheetsage2-batch-v1', tracks: ['song.wav'], name: 'Trial', dataset: 'Album', kind: 'music', count: 1, created: new Date().toISOString(),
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
      target: 'composer',
      items: [{ id: 'track', allow_missing: true }] }, 'token')
    expect(host.textContent).toContain('receipt123')
    const start = vi.spyOn(api, 'trainingStart').mockResolvedValue({ status: 'queued' })
    const buttonStart = host.querySelector<HTMLButtonElement>('article button.primary')!
    await act(async () => { buttonStart.click(); buttonStart.click() })
    expect(start).toHaveBeenCalledTimes(1)
    expect(host.textContent).toContain('queued')
    vi.spyOn(api, 'trainingStatus').mockResolvedValue({ status: 'completed', tracks: ['ready'] })
    vi.spyOn(api, 'trainingScore').mockResolvedValue({abc:'X:1\nK:C\nC|', lyrics:'la',style:''})
    const derive = vi.spyOn(api, 'trainingDerive').mockResolvedValue({
      id:'child', name:'Composer', kind:'music', dataset:'Album', count:1, profile:'yue2-planner-v1',
      created:new Date().toISOString(), settings:{rank:4},
    })
    const click = (name:string) => act(async () => {
      Array.from(host.querySelectorAll('button')).find(b => b.textContent === name)!.click()
    })
    await click('Check status')
    await click('Review ABC')
    expect(host.querySelector('textarea')!.value).toContain('K:C')
    expect(host.textContent).toContain('Download MIDI')
    host.querySelector<HTMLInputElement>('article form input[name=name]')!.value = 'Composer'
    await click('Save composer training')
    expect(derive).toHaveBeenCalledWith('receipt123', {name:'Composer',items:[{index:0}],steps:96,seed:42,context:4096,rank:4}, 'token')
    expect(host.textContent).toContain('Start composer training')
    const target = host.querySelector<HTMLSelectElement>('article form select')!
    await act(async () => {
      target.value = 'singing'
      target.dispatchEvent(new Event('change',{bubbles:true}))
    })
    expect(host.textContent).toContain('Lyrics as sung')
    await click('Save singing training')
    expect(derive).toHaveBeenLastCalledWith('receipt123',expect.objectContaining({target:'singing',rank:2,steps:2}), 'token')
    expect(start).toHaveBeenCalledTimes(1)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.restoreAllMocks()
  }
})
