import { synth, parseOnly } from 'abcjs'

export function midi(abc: string) {
  if (abc.length > 32768 || /^\s*%%(?:include|abc-include|write|exec|midi)\b/im.test(abc)) throw Error()
  const tunes = parseOnly(abc)
  if (tunes.length !== 1 || tunes[0].warnings?.length) throw Error()
  const tune = tunes[0]
  if (!tune.lines.some(line => line.staff?.some(s => s.voices?.some(v =>
    v.some(n => n.el_type === 'note' && n.pitches?.length))))) throw Error()
  const data = synth.getMidiFile(tune, { midiOutputType: 'binary', chordsOff: true }) as unknown
  if (!(data instanceof Uint8Array) || data.length < 24) throw Error()
  return data
}
