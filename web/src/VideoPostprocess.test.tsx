import { expect, test } from 'vitest'
import { postprocessPayload } from './VideoPostprocess'
const source = { id: '00000000-0000-4000-8000-000000000001', available: true, mimeType: 'video/mp4', thumbnailUrl: null }
test('RIFE keeps dimensions and exposes no seed', () => {
  expect(postprocessPayload('interpolate', source, '', '', '')).toEqual({mode:'interpolate', sourceInputId:source.id})
})
test('SeedVR2 requires even bounded target dimensions', () => {
  expect(postprocessPayload('upscale',source,'1920','1080','42')).toMatchObject({width:1920,height:1080,seed:42})
  expect(postprocessPayload('upscale',source,'1080','1920','42')).not.toBeNull()
  expect(postprocessPayload('upscale',source,'1920','1920','42')).toBeNull()
  expect(postprocessPayload('upscale',source,'1919','1080','42')).toBeNull()
  expect(postprocessPayload('upscale',null,'1920','1080','42')).toBeNull()
  expect(postprocessPayload('interpolate',{...source,mimeType:'audio/wav'},'','','')).toBeNull()
})
