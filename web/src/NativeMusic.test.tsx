// @vitest-environment jsdom
import React, { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import NativeMusic from './NativeMusic'
import { api, type Execution, type Asset } from './api'
const id = '00000000-0000-4000-8000-000000000001'
const limits = {maxDuration:120,maxSteps:64,samplers:['dpm_2'],schedulers:['sgm_uniform']}
const queued: Execution = {id:'00000000-0000-4000-8000-000000000002',category:'music',operation:'music.native.generate',state:'queued',submittedAt:'',assets:[]}
let host: HTMLDivElement, root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('crypto', {randomUUID:()=>id})
  sessionStorage.clear();host=document.createElement('div');document.body.append(host);root=createRoot(host)
  vi.spyOn(api,'nativeMusicDiscovery').mockResolvedValue({compose:true,generate:true,limits})
})
afterEach(async () => {await act(async()=>root.unmount());host.remove();sessionStorage.clear();vi.restoreAllMocks();vi.unstubAllGlobals()})
async function show(execution: Execution | null = null, observer = vi.fn(), authorized=()=>true) {
  function Harness() {
    const [value,setValue]=useState<Execution|null>(execution)
    return <NativeMusic csrf="csrf" accountKey="owner-a" execution={value} onExecution={next=>{setValue(next);observer(next)}} authorized={authorized} />
  }
  await act(async()=>root.render(<Harness />));return observer
}
async function edit(label:string,text:string) {
  const element=host.querySelector(`[aria-label="${label}"]`) as HTMLTextAreaElement|HTMLSelectElement
  await act(async()=>{Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element),'value')!.set!.call(element,text);element.dispatchEvent(new Event(element instanceof HTMLSelectElement?'change':'input',{bubbles:true}))})
}
async function submit(){await act(async()=>{host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))})}
test('mounted native editor submits all three stage settings once through Studio',async()=>{
  const send=vi.spyOn(api,'nativeMusicSubmit').mockResolvedValue(queued)
  await show();await edit('Song and score: Style','Japanese folk');await submit()
  expect(send).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledWith(expect.objectContaining({style:'Japanese folk',composition:expect.objectContaining({seed:0}),semantic:expect.objectContaining({seed:0,cfg_scale:null}),acoustic:expect.objectContaining({seed:0})}),'generate',id,'csrf')
  await submit();expect(send).toHaveBeenCalledOnce()
  expect(sessionStorage.getItem('flamoris.native-music.pending:owner-a')).toBe(id)
})
test('compose action uses its own operation without acoustic execution',async()=>{
  const send=vi.spyOn(api,'nativeMusicSubmit').mockResolvedValue({...queued,operation:'music.compose'})
  await show();await edit('Native Music operation','compose');await edit('Song and score: Style','folk');await submit()
  expect(send.mock.lastCall?.[1]).toBe('compose')
})
test('unavailable profile keeps edits and does not submit',async()=>{
  vi.mocked(api.nativeMusicDiscovery).mockResolvedValue({compose:false,generate:false})
  const send=vi.spyOn(api,'nativeMusicSubmit')
  await show();await edit('Song and score: Style','private draft');await submit()
  expect(send).not.toHaveBeenCalled();expect(host.querySelector('[role="alert"]')?.textContent).toContain('unavailable')
})
test('unknown request is recovered read-only and never replayed',async()=>{
  sessionStorage.setItem('flamoris.native-music.pending:owner-a',id)
  const send=vi.spyOn(api,'nativeMusicSubmit')
  const read=vi.spyOn(api,'nativeMusicRequest').mockResolvedValue({...queued,state:'submission_unknown'})
  await show();await submit()
  expect(read).toHaveBeenCalledExactlyOnceWith(id);expect(send).not.toHaveBeenCalled()
})
test('ambiguous submission retains the fence and account exit suppresses late output',async()=>{
  let resolve!:(value:Execution)=>void
  vi.spyOn(api,'nativeMusicSubmit').mockImplementation(()=>new Promise(value=>{resolve=value}))
  let allowed=true
  const observed=await show(null,vi.fn(),()=>allowed)
  await edit('Song and score: Style','folk');await submit()
  allowed=false
  await act(async()=>resolve(queued))
  expect(observed).not.toHaveBeenCalledWith(queued)
})
test('owned ABC output loads into the editable provided-score route',async()=>{
  const score={id,executionId:queued.id,mimeType:'text/vnd.abc',mediaKind:'score',downloadUrl:'/owned',previewUrl:'/owned',displayName:'score.abc'} as Asset
  const read=vi.spyOn(api,'nativeMusicScore').mockResolvedValue('X:1\nK:C\nEFGA|')
  await show({...queued,operation:'music.compose',state:'completed',assets:[score]})
  const button=[...host.querySelectorAll('button')].find(b=>b.textContent==='Edit this ABC')!
  await act(async()=>button.click())
  expect(read).toHaveBeenCalledExactlyOnceWith(queued.id,id)
  expect((host.querySelector('[aria-label="Song and score: ABC score"]') as HTMLTextAreaElement).value).toContain('EFGA')
})
