// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import NanoBanana from './NanoBanana'
import { api } from './api'

const input = { id: '00000000-0000-4000-8000-000000000002', available: true, thumbnailUrl: '/private-input' }
const submit = vi.fn(async (_payload: unknown) => {})
let host: HTMLDivElement, root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(api, 'uploadInput').mockResolvedValue(input)
  vi.spyOn(api, 'input').mockResolvedValue(input)
  submit.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function show(active: boolean, owner = 'owner-a') {
  await act(async () => root.render(
    <NanoBanana key={owner} active={active} busy={false} csrf="csrf" submit={submit} />
  ))
}
const prompt = () => host.querySelector('textarea')!
const consent = () => host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1]
async function prepare() {
  await show(true)
  host.querySelector('details')!.open = true
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(prompt(), 'A moonlit arch')
    prompt().dispatchEvent(new Event('input', { bubbles: true }))
    const picker = host.querySelector<HTMLInputElement>('input[type=file]')!
    Object.defineProperty(picker, 'files', { value: [new File(['fixture'], 'frame.png', { type: 'image/png' })] })
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
async function send() {
  await act(async () => {
    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
}

test('Image navigation retains the in-memory Nano draft but requires fresh payment consent', async () => {
  const store = vi.spyOn(Storage.prototype, 'setItem')
  await prepare()
  const [aspect, resolution] = host.querySelectorAll('select')
  expect(host.textContent).toContain('USD 0.0336')
  for (const [field, value] of [[aspect, '9:16'], [resolution, '2K'], [resolution, '4K']] as const) {
    await act(async () => {
      field.value = value
      field.dispatchEvent(new Event('change', { bubbles: true }))
    })
    if (value === '2K') expect(host.textContent).toContain('USD 0.0504')
  }
  await act(async () => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
  await act(async () => consent().click())
  expect(consent().checked).toBe(true)
  await show(false)
  expect(consent().disabled).toBe(true)
  await send()
  await show(true)
  expect(prompt().value).toBe('A moonlit arch')
  expect(host.textContent).toContain('USD 0.1134')
  expect(consent().checked).toBe(false)
  await send()
  expect(submit).not.toHaveBeenCalled()
  await act(async () => consent().click())
  await send()
  await send()
  expect(submit).toHaveBeenCalledOnce()
  expect(submit).toHaveBeenCalledWith({
    workflowId: 'nano-banana-3', prompt: 'A moonlit arch', references: [input.id],
    image_size: '4K', aspect_ratio: '9:16', transparent: true, accept_google_charge: true,
  })
  expect(api.uploadInput).toHaveBeenCalledOnce()
  expect(store).not.toHaveBeenCalled()
})

test('A different account sees neither the previous Nano draft nor its consent', async () => {
  await prepare()
  await act(async () => consent().click())
  expect(host.querySelector('img')).not.toBeNull()
  await show(true, 'owner-b')
  expect(prompt().value).toBe('')
  expect(host.querySelector('img')).toBeNull()
  expect(consent().checked).toBe(false)
  await send()
  expect(submit).not.toHaveBeenCalled()
})
