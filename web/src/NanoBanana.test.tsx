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
const generate = () => host.querySelector<HTMLButtonElement>('button.primary')!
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

test('Image navigation retains the in-memory Nano draft and only the paid action submits it', async () => {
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
  expect(host.querySelectorAll('input[type=checkbox]')).toHaveLength(1)
  expect(generate().textContent).toBe('Googleで有料生成')
  await show(false)
  expect(generate().disabled).toBe(true)
  await send()
  await show(true)
  expect(prompt().value).toBe('A moonlit arch')
  expect(host.textContent).toContain('USD 0.1134')
  await send()
  expect(submit).not.toHaveBeenCalled()
  await act(async () => generate().click())
  expect(submit).toHaveBeenCalledOnce()
  expect(submit).toHaveBeenCalledWith({
    direction: { kind: 'image', mode: 'normal', aspect: '9:16', resolution: '4K', transparent: true, prompt: 'A moonlit arch', images: [{ id: input.id }] },
    workflowId: 'nano-banana-3', prompt: 'A moonlit arch', references: [input.id],
    image_size: '4K', aspect_ratio: '9:16', transparent: true, accept_google_charge: true,
  })
  expect(api.uploadInput).toHaveBeenCalledOnce()
  expect(store).not.toHaveBeenCalled()
})

test('A different account cannot submit the previous Nano draft', async () => {
  await prepare()
  expect(host.querySelector('img')).not.toBeNull()
  await show(true, 'owner-b')
  expect(prompt().value).toBe('')
  expect(host.querySelector('img')).toBeNull()
  await act(async () => generate().click())
  expect(submit).not.toHaveBeenCalled()
})

test('layer mode sends one image and requires a paid button click',async()=>{
  await prepare()
  const layer=[...host.querySelectorAll('button')].find(b=>b.textContent==='自動レイヤー分解')!
  await act(async()=>layer.click())
  expect(submit).not.toHaveBeenCalled()
  await act(async()=>generate().click())
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({
    layers:true, transparent:false,references:[input.id],prompt:expect.stringContaining('3 to 6')
  }))
})

test('shared drafts save managed references, restore settings, and do not trigger generation', async () => {
  const call = vi.spyOn(api, 'sharedMedia').mockImplementation(async (action) => {
    if (action === 'save') return {id:'shared'}
    if (action === 'list') return {items:[]}
    return {draft:{kind:'image',mode:'normal',aspect:'16:9',resolution:'2K',prompt:'From MCP',images:[{id:input.id,name:'湖',role:'背景'}]}}
  })
  await prepare()
  const title = host.querySelector<HTMLInputElement>('[aria-label="共有する下書きの名前"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title,'湖')
    title.dispatchEvent(new Event('input',{bubbles:true}))
  })
  const press = (name:string) => act(async () => {
    Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes(name))!.click()
  })
  await press('下書きを共有')
  expect(call).toHaveBeenCalledWith('save',expect.objectContaining({draft: expect.objectContaining({images:[{id:input.id}]})}),'csrf')
  expect(JSON.stringify(call.mock.calls)).not.toContain('base64')
  await press('湖 を開く')
  expect(prompt().value).toBe('From MCP')
  expect(host.textContent).toContain('【湖】')
  expect(submit).not.toHaveBeenCalled()
})
