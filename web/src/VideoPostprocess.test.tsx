import { expect, test } from 'vitest'
import { postprocessPayload } from './VideoPostprocess'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import VideoPostprocess from './VideoPostprocess'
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
  expect(postprocessPayload('upscale',source,'','','42')).toBeNull()
  expect(postprocessPayload('upscale',source,'512','','42')).toBeNull()
  expect(postprocessPayload('upscale',source,'512','320','42')).toMatchObject({width:512,height:320})
})

test('SeedVR2 starts with explicit target dimensions rather than a fixed resolution', () => {
  const markup = renderToStaticMarkup(createElement(VideoPostprocess, {
    mode: 'upscale', visible: true, csrf: '', execution: null, locked: false,
    authorized: () => true, onBusy: () => {}, onError: () => {}, onSubmit: async () => {},
  }))
  expect(markup).not.toContain('value="1920"')
  expect(markup).not.toContain('value="1080"')
  expect(markup).toContain('same aspect ratio as the source')
  expect(markup).toContain('at most 4×')
})
