import { midi } from './midi'
self.onmessage = e => {
  try { self.postMessage(midi(e.data)) }
  catch { self.postMessage(null) }
}
