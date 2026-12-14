import { it, expect, vi } from 'vitest'
vi.mock('./api.js', () => ({ api: {} }))
const { versionPlusRecente } = await import('./relais.js')

it('versions : stable, beta, beta plus ancienne que la stable', () => {
  expect(versionPlusRecente('1.64.0', '1.63.0')).toBe(true)
  expect(versionPlusRecente('1.63.0', '1.63.0')).toBe(false)
  expect(versionPlusRecente('1.10.0', '1.9.9')).toBe(true)
  expect(versionPlusRecente('1.64.0-beta.1', '1.63.0')).toBe(true)
  expect(versionPlusRecente('1.64.0', '1.64.0-beta.3')).toBe(true)
  expect(versionPlusRecente('1.64.0-beta.2', '1.64.0-beta.10')).toBe(false)
  expect(versionPlusRecente('1.64.0-beta.10', '1.64.0-beta.2')).toBe(true)
  expect(versionPlusRecente('1.64.0-beta.1', '1.64.0')).toBe(false)
})
