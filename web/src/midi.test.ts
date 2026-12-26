import { test, expect } from 'vitest'
import { midi } from './midi'

test('exports a single notated pitch with tempo and rejects empty or multiple tunes', () => {
  const abc = 'X:1\nM:4/4\nL:1/4\nQ:1/4=120\nK:C\nC4|\n'
  const data = midi(abc)
  expect(String.fromCharCode(...data.slice(0,4))).toBe('MThd')
  expect(Array.from(data).join(',')).toContain('255,81,3,7,161,32')
  expect(Array.from(data).join(',')).toContain('144,60,')
  expect(() => midi(abc.replace('C4','z4'))).toThrow()
  expect(() => midi(abc + abc)).toThrow()
})
