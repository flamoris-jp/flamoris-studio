// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import LocalWait from './LocalWait'
import { api } from './api'

test('review requires confirmation and an uncertain response never retries', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const id = 'a'.repeat(32)
  vi.spyOn(api, 'externalImportAvailability').mockResolvedValue({ available: true })
  vi.spyOn(api, 'externalWait').mockResolvedValueOnce({ wait: id }).mockResolvedValue({ wait: null })
  const detach = vi.spyOn(api, 'detachWait').mockRejectedValue(new Error())
  const click = async (label: string) => {
    const target = Array.from(host.querySelectorAll('button')).find(b => b.textContent === label)!
    await act(async () => target.click())
  }
  try {
    await act(async () => root.render(<LocalWait csrf="token" showCheck />))
    expect(host.textContent).toContain(id)
    await click('待機を解除…')
    await click('戻る')
    expect(detach).not.toHaveBeenCalled()
    await click('待機を解除…')
    await click('このJOBの待機だけ解除する')
    expect(detach).toHaveBeenCalledWith(id, 'token')
    await click('再確認')
    expect(host.textContent).toContain('解除できる待機はありません')
    expect(detach).toHaveBeenCalledTimes(1)
  } finally {
    await act(async () => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
