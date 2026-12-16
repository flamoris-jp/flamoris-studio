// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { api, type Asset } from './api'
import { MediaStage } from './MediaStage'

let host: HTMLDivElement, root: Root
function asset(id: string, video = false): Asset {
  return { id, executionId: id, displayName: id, mediaKind: video ? 'video' : 'image',
    mimeType: video ? 'video/mp4' : 'image/png', sizeBytes: 12, width: 10, height: 10,
    createdAt: '', hasThumbnail: true, previewUrl: '/preview/' + id,
    downloadUrl: '/download/' + id, thumbnailUrl: '/thumb/' + id }
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(api, 'externalImportAvailability').mockResolvedValue({ available: false })
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('compare full images, save the selected take, then focus a new result', async () => {
  vi.spyOn(api, 'assets').mockResolvedValue({items: [asset('a'), asset('b'), asset('c')], nextOffset: null})
  await act(async () => root.render(<MediaStage csrf="csrf" kind="image" active execution={null}/>))
  expect(api.assets).toHaveBeenCalledWith(0, 'image')
  await act(async () => host.querySelector<HTMLButtonElement>('.stage-tools button')!.click())
  await act(async () => host.querySelector<HTMLButtonElement>('[title="c"]')!.click())
  const previews = () => [...host.querySelectorAll('.stage-glass img')].map(img => img.getAttribute('src'))
  expect(previews()).toEqual(['/preview/a', '/preview/c'])
  expect(host.querySelector('a')?.getAttribute('href')).toBe('/download/c')
  await act(async () => root.render(<MediaStage csrf="csrf" kind="image" active execution={{
    id: 'new', state: 'completed', submittedAt: '', assets: [asset('new')],
  }}/>))
  expect(previews()).toEqual(['/preview/new'])
})

test('hidden video stage neither requests history nor keeps a player mounted', async () => {
  vi.spyOn(api, 'assets').mockResolvedValue({items: [asset('wrong'), asset('take', true)], nextOffset: null})
  const show = (active: boolean) => act(async () => root.render(<MediaStage csrf="csrf" kind="video" active={active} execution={null}/>))
  await show(false)
  expect(api.assets).not.toHaveBeenCalled()
  await show(true)
  expect(api.assets).toHaveBeenCalledWith(0, 'video')
  expect(host.querySelectorAll('video')).toHaveLength(1)
  expect(host.querySelector('video')?.getAttribute('src')).toBe('/preview/take')
  await show(false)
  expect(host.querySelector('video')).toBeNull()
})
