import { useState } from 'react'

function download(blob: Blob, filename: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export default function MidiExport({ abc, name = 'score', includeABC = false }: {
  abc: string | (() => Promise<string>); name?: string; includeABC?: boolean
}) {
  const [status, show] = useState('')
  const busy = status === 'Converting…'
  async function save() {
    show('Converting…')
    let worker: Worker | undefined
    let timer = 0
    try {
      const source = typeof abc === 'string' ? abc : await abc()
      const data = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
        worker = new Worker(new URL('./midi.worker.ts', import.meta.url), { type: 'module' })
        timer = window.setTimeout(reject, 10000)
        worker.onmessage = e => e.data ? resolve(e.data) : reject()
        worker.onerror = reject
        worker.postMessage(source)
      })
      download(new Blob([data], {type:'audio/midi'}), name + '.mid')
      show('')
    } catch { show('MIDI export failed. Check for a single valid ABC tune with notes and no MIDI directives.') }
    finally { clearTimeout(timer); worker?.terminate() }
  }
  return <>{includeABC && typeof abc === 'string' && <button type="button" onClick={() =>
    download(new Blob([abc], {type:'text/vnd.abc'}), name + '.abc')}>Download ABC</button>}
    <button type="button" disabled={busy} onClick={save} title="Written notes only, without automatic backing">Download MIDI</button>
    <small role="status">{status}</small></>
}
