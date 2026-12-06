import { describe, expect, it } from 'vitest'
import { DEFAULT_MAP_PDF_OPTIONS as defaults, MM_TO_PT, planMapPrint } from '../mapPrintLayout'
const bounds = { x: -125, y: -42, width: 940, height: 520 }
describe('physical map print layout', () => {
  it('fits an overview without changing the scene origin or aspect ratio', () => {
    const plan = planMapPrint(bounds, defaults)
    expect(plan.tiles).toHaveLength(1)
    expect(plan.tiles[0].source).toEqual(bounds)
    expect(bounds.width * plan.scale).toBeLessThanOrEqual(plan.content.width)
    expect(bounds.height * plan.scale).toBeLessThanOrEqual(plan.content.height)
    expect(plan.tiles[0].offsetX + bounds.x * plan.scale).toBeGreaterThanOrEqual(plan.content.x)
  })
  it('prints a 40-unit canonical cell at exactly one inch, overlaps adjacent pages and covers negative bounds', () => {
    const options = { ...defaults, mode: 'tiles' as const }
    const plan = planMapPrint(bounds, options)
    expect(plan.scale * 40).toBeCloseTo(72, 10)
    expect(plan.tiles.length).toBe(plan.rows * plan.columns)
    const first = plan.tiles[0], next = plan.tiles[1], last = plan.tiles[plan.tiles.length - 1]
    expect(first.source.x).toBe(bounds.x)
    expect(first.source.y).toBe(bounds.y)
    expect((first.source.x + first.source.width - next.source.x) * plan.scale).toBeCloseTo(options.overlapMm * MM_TO_PT)
    expect(last.source.x + last.source.width).toBeGreaterThanOrEqual(bounds.x + bounds.width)
    expect(last.source.y + last.source.height).toBeGreaterThanOrEqual(bounds.y + bounds.height)
  })
  it('handles exact page boundaries without adding a nearly empty tile', () => {
    const options = { ...defaults, mode: 'tiles' as const, overlapMm: 0 }
    const sample = planMapPrint({ x: 0, y: 0, width: 40, height: 40 }, options)
    const plan = planMapPrint({ x: -3, y: 5, width: sample.content.width / sample.scale * 2, height: sample.content.height / sample.scale }, options)
    expect(plan.columns).toBe(2); expect(plan.rows).toBe(1)
  })
  it.each([{ marginMm: NaN }, { marginMm: -1 }, { cellSizeMm: 0 }, { overlapMm: -1 }, { overlapMm: 300 }, { marginMm: 200 }])('rejects invalid settings %j', invalid => {
    expect(() => planMapPrint(bounds, { ...defaults, ...invalid })).toThrow()
  })
  it('rejects empty or extreme geometry before allocation', () => {
    expect(() => planMapPrint({ ...bounds, width: 0 }, defaults)).toThrow()
    expect(() => planMapPrint({ ...bounds, width: Infinity }, defaults)).toThrow()
    expect(() => planMapPrint({ ...bounds, width: 1000000 }, { ...defaults, mode: 'tiles' })).toThrow(/200/)
  })
})
