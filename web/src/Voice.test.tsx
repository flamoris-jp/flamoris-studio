import { expect, test } from 'vitest'
import { voicePayload } from './Voice'
const source = { id: '00000000-0000-4000-8000-000000000001', available: true, mimeType: 'audio/wav', thumbnailUrl: null }
const reference = { ...source, id: '00000000-0000-4000-8000-000000000002' }
const draft = { mode: 'singing' as const, diffusion_steps: '30', length_adjust: '1', inference_cfg_rate: '0.7', auto_f0_adjust: false, semi_tone_shift: '0' }
test('voice payload requires two available WAVs and bounded controls', () => {
  expect(voicePayload(draft, source, reference)).toMatchObject({ mode: 'singing', sourceInputId: source.id, referenceInputId: reference.id, length_adjust: 1 })
  expect(voicePayload(draft, source, null)).toBeNull()
  expect(voicePayload({ ...draft, diffusion_steps: '101' }, source, reference)).toBeNull()
  expect(voicePayload({ ...draft, mode: 'speech', semi_tone_shift: '1' }, source, reference)).toBeNull()
})
