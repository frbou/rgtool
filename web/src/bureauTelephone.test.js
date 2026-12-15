import { describe, it, expect, vi } from 'vitest'
vi.mock('./api.js', () => ({ api: {} }))
import { plusRecent } from './bureauTelephone.js'

describe('bureau du téléphone', () => {
  it('compare des dates ISO de formats différents (UTC du téléphone, heure locale avec décalage de RG)', () => {
    expect(plusRecent('2026-12-15T10:00:00.000Z', '2026-12-15T10:30:00+01:00')).toBe(true) // 10:00 UTC > 09:30 UTC
    expect(plusRecent('2026-12-15T09:00:00.000Z', '2026-12-15T10:30:00+01:00')).toBe(false)
    expect(plusRecent('2026-12-15T09:00:00.000Z', '')).toBe(true) // rien côté RG : le téléphone l'emporte
    expect(plusRecent('', '2026-12-15T10:30:00+01:00')).toBe(false)
  })
})
