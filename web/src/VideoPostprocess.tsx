import { useEffect, useRef, useState } from 'react'
import { api, type Asset, type Execution, type ManagedInput, type PostprocessInput } from './api'

type Mode = "upscale" | "interpolate"
export function postprocessPayload(mode: Mode, source: ManagedInput | null, width: string, height: string, seed: string): PostprocessInput | null {
  if (!source?.available || source.mimeType !== "video/mp4" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(source.id)) return null
  if (mode === "interpolate") return { mode, sourceInputId: source.id }
  if (![width,height,seed].every(value => value.trim())) return null
  const w = Number(width), h = Number(height), s = Number(seed)
  if (![w,h,s].every(Number.isSafeInteger) || w < 64 || h < 64 || w > 1920 || h > 1920 || w % 2 || h % 2 || w*h > 1920*1080 || s < 0 || s > 4294967295) return null
  return { mode, sourceInputId: source.id, width: w, height: h, seed: s }
}

export default function VideoPostprocess({mode,visible,csrf,execution,locked,authorized,onBusy,onError,onSubmit}: {
  mode: Mode; visible: boolean; csrf: string; execution: Execution | null; locked: boolean; authorized: () => boolean;
  onBusy: (busy: boolean) => void; onError: (message: string) => void; onSubmit: (payload: PostprocessInput) => Promise<void>
}) {
  const [availability,setAvailability] = useState({upscale:false,interpolate:false})
  const [source,setSource] = useState<ManagedInput | null>(null)
  const [assets,setAssets] = useState<Asset[]>([])
  const [chosen,setChosen] = useState("")
  const [nextOffset,setNextOffset] = useState<number | null>(null)
  const [loadingAssets,setLoadingAssets] = useState(false)
  const [width,setWidth] = useState(""), [height,setHeight] = useState(""), [seed,setSeed] = useState("42")
  const mounted = useRef(false), busy = useRef(false)
  const current = () => mounted.current && authorized()
  async function refresh() {
    try {
      const [status,page] = await Promise.all([api.postprocessDiscovery(), api.assets(0,"video")])
      if (current()) { setAvailability(status); setAssets(page.items.filter(item => item.mimeType === "video/mp4")); setNextOffset(page.nextOffset) }
    } catch { if (current()) { setAvailability({upscale:false,interpolate:false}); onError("Postprocessing availability could not be checked.") } }
  }
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => { if (visible) void refresh() }, [visible])
  async function prepare(operation: () => Promise<ManagedInput>) {
    if (busy.current || locked || !current()) return
    busy.current = true; onBusy(true); onError(""); setSource(null)
    try {
      const input = await operation()
      if (!input.available || input.mimeType !== "video/mp4") throw new Error("Source video unavailable.")
      if (current()) setSource(input)
    } catch (failure) { if (current()) onError(failure instanceof Error ? failure.message : "Video input preparation failed.") }
    finally { busy.current = false; if (current()) onBusy(false) }
  }
  async function loadMore() {
    if (nextOffset === null || loadingAssets || locked || !current()) return
    setLoadingAssets(true)
    try {
      const page = await api.assets(nextOffset, "video")
      if (current()) {
        setAssets(old => [...old, ...page.items.filter(item => item.mimeType === "video/mp4" && !old.some(existing => existing.id === item.id))])
        setNextOffset(page.nextOffset)
      }
    } catch { if (current()) onError("Could not load more video Assets.") }
    finally { if (current()) setLoadingAssets(false) }
  }
  const previous = execution?.state === "completed" ? execution.assets.find(asset => asset.mimeType === "video/mp4") : undefined
  const payload = postprocessPayload(mode,source,width,height,seed)
  return <div hidden={!visible}><h2>{mode === "upscale" ? "SeedVR2 3B upscale" : "RIFE 4.26 frame interpolation"}</h2>
    <p>{mode === "upscale" ? "Enlarge a clip while preserving its aspect ratio and duration." : "Double the frame rate, preserving dimensions and duration."} Original AAC audio is retained.</p>
    {!availability[mode] && <p role="status">This postprocessing profile is unavailable.</p>}
    <button type="button" disabled={locked} onClick={refresh}>Check again</button>
    <form onSubmit={event => { event.preventDefault(); if (payload && availability[mode] && !locked) void onSubmit(payload) }}>
      <fieldset disabled={locked || !availability[mode]}>
        <label>Upload MP4 (up to 8 MiB)<input type="file" accept=".mp4,video/mp4" onChange={event => { const file = event.target.files?.[0]; if (file) void prepare(() => api.uploadVideo(file,csrf)) }} /></label>
        <label>Choose video Asset<select value={chosen} onChange={event => setChosen(event.target.value)}><option value="">Select a video</option>{assets.map(asset => <option key={asset.id} value={asset.id}>{asset.displayName}</option>)}</select></label>
        {nextOffset !== null && <button type="button" disabled={loadingAssets} onClick={loadMore}>Load more video Assets</button>}
        <button type="button" disabled={!chosen} onClick={() => prepare(() => api.createInput(chosen,csrf))}>Use selected Asset</button>
        {previous && <button type="button" onClick={() => prepare(() => api.createInput(previous.id,csrf))}>Use current video result</button>}
        <p role="status">{source?.available ? "Source video ready" : "Choose a source video."}</p>
        {mode === "upscale" && <div className="fields"><label>Width<input type="number" min="64" max="1920" step="2" value={width} onChange={event => setWidth(event.target.value)} /></label><label>Height<input type="number" min="64" max="1920" step="2" value={height} onChange={event => setHeight(event.target.value)} /></label><label>Seed<input type="number" min="0" max="4294967295" step="1" value={seed} onChange={event => setSeed(event.target.value)} /></label></div>}
        <small>Initial limits: 96 input frames, up to 10 seconds, 1920×1080-equivalent pixels; imported Assets up to 64 MiB. RIFE accepts source FPS up to 24. SeedVR2: choose target width and height with the same aspect ratio as the source, larger than the source and at most 4× each source dimension.</small>
      </fieldset>
      <button className="primary" disabled={!payload || !availability[mode] || locked}>{mode === "upscale" ? "Upscale video" : "Interpolate video"}</button>
    </form>
  </div>
}
