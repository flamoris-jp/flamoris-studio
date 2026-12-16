import { expect, test } from 'vitest'
import { compose } from './Direction'

test('prompt uses submitted image order even with empty slots and never includes handles', () => {
  const result = compose('【Tree】 behind 【Lamp】', [
    { id: 'secret-a', name: 'Lamp', role: '小物' },
    {},
    { id: 'secret-b', name: 'Tree', role: '背景' },
  ])
  expect(result.text).toBe(
    'Image 1 = 【Lamp】 — prop\nImage 2 = 【Tree】 — environment and lighting\n【Tree】 behind 【Lamp】',
  )
  expect(result.issue).toBe('')
})
test('duplicate, missing, and oversized references block submission', () => {
  expect(compose('【Missing】', []).issue).toBeTruthy()
  expect(
    compose('pose', [
      { id: '1', name: 'same' },
      { id: '2', name: 'same' },
    ]).issue,
  ).toBeTruthy()
  expect(compose('x'.repeat(4000), [{ id: '1', name: 'actor' }]).issue).toBeTruthy()
})
