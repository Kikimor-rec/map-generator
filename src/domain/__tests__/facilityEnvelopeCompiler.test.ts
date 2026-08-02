import { describe, expect, it } from 'vitest'
import {
  compileFacilityEnvelopeV1,
  createFacilityCompilerWorkBudgetV1,
  estimateFacilityCompilerWorkV1,
  FACILITY_COMPILER_V1,
  FacilityCompilerError,
  validateFacilityCompilerInputV1,
  type FacilityCompilerInput,
} from '../facilityEnvelopeCompiler'
import type { MultiPolygon, Ring } from '../../geometry/types'
import {
  outpostModuleCompilerGold,
  stationRingSpokeCompilerGold,
} from '../__fixtures__/facilityEnvelopeCompilerGoldFixtures'

const U = 256

const rectangle = (
  x: number,
  y: number,
  width: number,
  height: number,
): MultiPolygon => ({
  polygons: [{
    outer: [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ],
    holes: [],
  }],
})

const inputFor = (geometry: MultiPolygon): FacilityCompilerInput => ({
  sections: [{ id: 'section-a', geometry }],
  connections: [],
})

function expectCompilerCode(input: FacilityCompilerInput, code: string): void {
  try {
    validateFacilityCompilerInputV1(input)
  } catch (error) {
    expect(error).toBeInstanceOf(FacilityCompilerError)
    expect((error as FacilityCompilerError).code).toBe(code)
    return
  }

  throw new Error(`Expected ${code}`)
}

describe('facility compiler v1 input contract', () => {
  it('accepts one aligned orthogonal section', () => {
    expect(validateFacilityCompilerInputV1({
      sections: [{ id: 'section-a', geometry: rectangle(0, 0, 1024, 512) }],
      connections: [],
    })).toEqual({ origin: { x: 0, y: 0 }, width: 4, height: 2 })
  })

  it('derives checked bounds with a negative origin', () => {
    expect(validateFacilityCompilerInputV1(inputFor(
      rectangle(-2 * U, -U, 3 * U, 2 * U),
    ))).toEqual({ origin: { x: -2 * U, y: -U }, width: 3, height: 2 })
  })

  it('rejects off-lattice geometry before allocation', () => {
    expect(() => validateFacilityCompilerInputV1(inputFor(
      rectangle(1, 0, 1024, 512),
    ))).toThrow('facility-compiler-off-lattice')
  })

  it('rejects diagonal edges with a stable code', () => {
    expectCompilerCode(inputFor({
      polygons: [{
        outer: [
          { x: 0, y: 0 },
          { x: 2 * U, y: U },
          { x: 2 * U, y: 2 * U },
          { x: 0, y: 2 * U },
        ],
      }],
    }), 'facility-compiler-diagonal-edge')
  })

  it('rejects self-intersecting rings with a stable code', () => {
    const selfIntersecting: Ring = [
      { x: 0, y: 0 },
      { x: 3 * U, y: 0 },
      { x: 3 * U, y: 3 * U },
      { x: U, y: 3 * U },
      { x: U, y: -U },
      { x: 2 * U, y: -U },
      { x: 2 * U, y: 2 * U },
      { x: 0, y: 2 * U },
    ]

    expectCompilerCode(inputFor({
      polygons: [{ outer: selfIntersecting }],
    }), 'facility-compiler-self-intersection')
  })

  it('rejects a non-adjacent collinear self-overlap', () => {
    expectCompilerCode(inputFor({
      polygons: [{
        outer: [
          { x: 0, y: 0 },
          { x: 4 * U, y: 0 },
          { x: 4 * U, y: 3 * U },
          { x: U, y: 3 * U },
          { x: U, y: 2 * U },
          { x: 3 * U, y: 2 * U },
          { x: 3 * U, y: 3 * U },
          { x: 0, y: 3 * U },
        ],
      }],
    }), 'facility-compiler-self-intersection')
  })

  it('validates a large simple orthogonal ring within a practical bound', { timeout: 10_000 }, () => {
    const outer: Ring = [{ x: 0, y: 0 }]
    for (let tooth = 0; tooth < 511; tooth += 1) {
      const left = tooth * 2 * U
      outer.push(
        { x: left + U, y: 0 },
        { x: left + U, y: U },
        { x: left + 2 * U, y: U },
        { x: left + 2 * U, y: 0 },
      )
    }
    outer.push(
      { x: 1_024 * U, y: 0 },
      { x: 1_024 * U, y: 3 * U },
      { x: 0, y: 3 * U },
    )

    const input = inputFor({ polygons: [{ outer, holes: [] }] })
    expect(estimateFacilityCompilerWorkV1(input)).toBe(6_306_816)
    expect(validateFacilityCompilerInputV1(input)).toEqual({
      origin: { x: 0, y: 0 }, width: 1_024, height: 3,
    })
  })

  it('rejects axis bounds over budget before allocation', () => {
    expectCompilerCode(
      inputFor(rectangle(0, 0, 4097 * U, U)),
      'facility-compiler-axis-budget',
    )
  })

  it('rejects mask area over budget before allocation', () => {
    expectCompilerCode(
      inputFor(rectangle(0, 0, 4096 * U, 1025 * U)),
      'facility-compiler-area-budget',
    )
  })

  it('rejects conservative vertex storage before building topology structures', () => {
    const left = { x: 0, y: 0 }
    const right = { x: U, y: 0 }
    const excessiveRing: Ring = Array.from(
      { length: 32_768 },
      (_, index) => index % 2 === 0 ? left : right,
    )

    expectCompilerCode(inputFor({
      polygons: [{ outer: excessiveRing }],
    }), 'facility-compiler-live-storage-budget')
  })

  it('rejects lazy ring storage by length before reading any point', () => {
    let pointReads = 0
    const excessiveRing = new Proxy({ length: 32_768 }, {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          pointReads += 1
          throw new Error('ring point must not be read')
        }
        return Reflect.get(target, property, receiver)
      },
    }) as unknown as Ring

    expect(() => estimateFacilityCompilerWorkV1(inputFor({
      polygons: [{ outer: excessiveRing }],
    }))).toThrow('facility-compiler-live-storage-budget')
    expect(pointReads).toBe(0)
  })

  it('rejects combined vertex and mask storage before building topology structures', () => {
    const mixedBudgetRing: Ring = [{ x: 0, y: U }]
    for (let x = 1; x <= 4_096; x += 1) mixedBudgetRing.push({ x: x * U, y: U })
    for (let y = 2; y <= 1_024; y += 1) {
      mixedBudgetRing.push({ x: 4_096 * U, y: y * U })
    }
    for (let x = 4_095; x >= 1; x -= 1) {
      mixedBudgetRing.push({ x: x * U, y: 1_024 * U })
    }
    mixedBudgetRing.push(
      { x: U, y: 0 },
      { x: 2 * U, y: 0 },
      { x: 2 * U, y: 2 * U },
      { x: 0, y: 2 * U },
    )

    expectCompilerCode(inputFor({
      polygons: [{ outer: mixedBudgetRing }],
    }), 'facility-compiler-live-storage-budget')
  })

  it('rejects a hole that is not strictly owned by its outer ring', () => {
    expectCompilerCode(inputFor({
      polygons: [{
        outer: rectangle(0, 0, 4 * U, 4 * U).polygons[0].outer,
        holes: [rectangle(3 * U, U, 2 * U, 2 * U).polygons[0].outer],
      }],
    }), 'facility-compiler-hole-ownership')
  })

  it('rejects a second hole before pairwise hole topology work', () => {
    const input = inputFor({
      polygons: [{
        outer: rectangle(0, 0, 8 * U, 6 * U).polygons[0].outer,
        holes: [
          rectangle(U, U, 3 * U, 3 * U).polygons[0].outer,
          rectangle(4 * U, 2 * U, 2 * U, 2 * U).polygons[0].outer,
        ],
      }],
    })

    expect(() => validateFacilityCompilerInputV1(input)).toThrow(
      'facility-compiler-v1-topology-limit: section section-a polygon 0 has 2 holes; compiler v1 supports at most 1',
    )
  })

  it('rejects a disjoint two-polygon source before polygon-pair topology work', () => {
    const input = inputFor({
      polygons: [
        rectangle(0, 0, 2 * U, 2 * U).polygons[0],
        rectangle(3 * U, 0, 2 * U, 2 * U).polygons[0],
      ],
    })

    expect(() => validateFacilityCompilerInputV1(input)).toThrow(
      'facility-compiler-v1-topology-limit: section section-a has 2 polygons; compiler v1 supports at most 1',
    )
  })

  it('publishes the versioned allocation contract', () => {
    expect(FACILITY_COMPILER_V1).toEqual({
      version: 1,
      latticeUnits: 256,
      maxAxisCells: 4096,
      maxAreaCells: 4_194_304,
      maxLiveBytes: 32 * 1024 * 1024,
      maxPolygonsPerSource: 1,
      maxHolesPerPolygon: 1,
      maxSources: 32,
      maxWorkUnits: 32 * 1024 * 1024,
    })
  })

  it('rejects source 33 before reading any source geometry', () => {
    let geometryReads = 0
    const sections = Array.from({ length: 33 }, (_, index) => ({
      id: `section-${index}`,
      get geometry(): MultiPolygon {
        geometryReads += 1
        throw new Error('source geometry must not be read')
      },
    }))

    expect(() => compileFacilityEnvelopeV1({ sections, connections: [] })).toThrow(
      'facility-compiler-source-budget',
    )
    expect(geometryReads).toBe(0)
  })

  it('rejects legal live storage when deterministic raster work is over budget', () => {
    const input = inputFor(rectangle(0, 0, 4_096 * U, 1_024 * U))

    expect(() => validateFacilityCompilerInputV1(input)).toThrow('facility-compiler-work-budget')
    expect(() => compileFacilityEnvelopeV1(input)).toThrow('facility-compiler-work-budget')
  })

  it('estimates and compiles nearby legal deterministic raster work', { timeout: 10_000 }, () => {
    const input = inputFor(rectangle(0, 0, 4_096 * U, 900 * U))

    expect(estimateFacilityCompilerWorkV1(input)).toBe(33_177_600)
    expect(compileFacilityEnvelopeV1(input).polygons).toHaveLength(1)
  })

  it('rejects unsafe work-estimate arithmetic', () => {
    const extent = Math.floor(Number.MAX_SAFE_INTEGER / U) * U
    const input = inputFor({
      polygons: [{
        outer: [
          { x: -extent, y: 0 },
          { x: extent, y: 0 },
          { x: extent, y: U },
          { x: -extent, y: U },
        ],
        holes: [],
      }],
    })

    expect(() => estimateFacilityCompilerWorkV1(input)).toThrow('facility-compiler-work-budget')
  })

  it('exposes a read-only budget that cannot be reset by callers', () => {
    const budget = createFacilityCompilerWorkBudgetV1()

    expect(budget.remaining).toBe(FACILITY_COMPILER_V1.maxWorkUnits)
    expect(Object.isFrozen(budget)).toBe(true)
    expect(() => {
      (budget as { remaining: number }).remaining = FACILITY_COMPILER_V1.maxWorkUnits
    }).toThrow()
  })

  it('atomically consumes the exact estimate from a shared budget', () => {
    const input = inputFor(rectangle(0, 0, 4 * U, 2 * U))
    const budget = createFacilityCompilerWorkBudgetV1()

    expect(estimateFacilityCompilerWorkV1(input)).toBe(72)
    expect(compileFacilityEnvelopeV1(input, budget).polygons).toHaveLength(1)
    expect(budget.remaining).toBe(FACILITY_COMPILER_V1.maxWorkUnits - 72)
  })

  it('rejects cumulative validation work with an explicit shared budget', () => {
    const input = inputFor(rectangle(0, 0, 2_048 * U, 1_024 * U))
    const budget = createFacilityCompilerWorkBudgetV1()

    expect(() => validateFacilityCompilerInputV1(input, budget)).not.toThrow()
    expect(() => validateFacilityCompilerInputV1(input, budget)).toThrow(
      'facility-compiler-work-budget',
    )
  })
})

describe('facility compiler v1 mask-to-vector output', () => {
  it.each([
    ['station ring/hub/spokes', stationRingSpokeCompilerGold],
    ['outpost modules', outpostModuleCompilerGold],
  ] as const)('matches the deterministic %s compiler gold', (_name, gold) => {
    const compiled = compileFacilityEnvelopeV1(gold.input)
    const permuted = compileFacilityEnvelopeV1({
      sections: [...gold.input.sections].reverse(),
      connections: [...gold.input.connections].reverse(),
    })

    expect(compiled).toEqual(gold.expectedGeometry)
    expect(JSON.stringify(permuted)).toBe(JSON.stringify(compiled))
    expect(compiled.polygons).toHaveLength(gold.expectedComponents)
    expect(compiled.polygons.reduce((count, polygon) => count + polygon.holes.length, 0))
      .toBe(gold.expectedHoles)
    expect(gold.input.connections.map(connection => connection.id).sort()).toEqual(
      [...gold.expectedLinkSourceIds].sort(),
    )
  })

  it('merges edge-touching sections into one exact canonical ring', () => {
    expect(compileFacilityEnvelopeV1({
      sections: [
        { id: 'left', geometry: rectangle(0, 0, 2 * U, 2 * U) },
        { id: 'right', geometry: rectangle(2 * U, 0, 2 * U, 2 * U) },
      ],
      connections: [],
    })).toEqual({
      polygons: [{
        outer: [
          { x: 0, y: 0 },
          { x: 4 * U, y: 0 },
          { x: 4 * U, y: 2 * U },
          { x: 0, y: 2 * U },
        ],
        holes: [],
      }],
    })
  })

  it('emits exact canonical coordinates from a negative origin', () => {
    expect(compileFacilityEnvelopeV1(inputFor(
      rectangle(-2 * U, -U, 3 * U, 2 * U),
    ))).toEqual({
      polygons: [{
        outer: [
          { x: -2 * U, y: -U },
          { x: U, y: -U },
          { x: U, y: U },
          { x: -2 * U, y: U },
        ],
        holes: [],
      }],
    })
  })

  it('preserves a lattice-aligned hole with canonical winding', () => {
    const ring: MultiPolygon = {
      polygons: [{
        outer: [
          { x: 0, y: 0 }, { x: 4 * U, y: 0 },
          { x: 4 * U, y: 4 * U }, { x: 0, y: 4 * U },
        ],
        holes: [[
          { x: U, y: U }, { x: U, y: 3 * U },
          { x: 3 * U, y: 3 * U }, { x: 3 * U, y: U },
        ]],
      }],
    }

    expect(compileFacilityEnvelopeV1({
      sections: [{ id: 'ring', geometry: ring }],
      connections: [],
    })).toEqual(ring)
  })

  it('is byte-identical under source permutation', () => {
    const left = { id: 'left', geometry: rectangle(-2 * U, 0, 2 * U, 2 * U) }
    const right = { id: 'right', geometry: rectangle(0, 0, 2 * U, 2 * U) }
    const first = compileFacilityEnvelopeV1({ sections: [left, right], connections: [] })
    const second = compileFacilityEnvelopeV1({ sections: [right, left], connections: [] })

    expect(JSON.stringify(first)).toBe(JSON.stringify(second))
  })

  it('is byte-identical across repeated runs', () => {
    const input = {
      sections: [
        { id: 'lower', geometry: rectangle(0, 2 * U, 2 * U, U) },
        { id: 'upper', geometry: rectangle(0, 0, U, 2 * U) },
      ],
      connections: [],
    }

    expect(JSON.stringify(compileFacilityEnvelopeV1(input))).toBe(
      JSON.stringify(compileFacilityEnvelopeV1(input)),
    )
  })

  it('compiles a coincident shared-boundary connection without adding a seam', () => {
    expect(compileFacilityEnvelopeV1({
      sections: [
        { id: 'left', geometry: rectangle(0, 0, 2 * U, 2 * U) },
        { id: 'right', geometry: rectangle(2 * U, 0, 2 * U, 2 * U) },
      ],
      connections: [{
        id: 'shared-boundary',
        geometry: rectangle(U, 0, 2 * U, 2 * U),
      }],
    })).toEqual({
      polygons: [{
        outer: [
          { x: 0, y: 0 },
          { x: 4 * U, y: 0 },
          { x: 4 * U, y: 2 * U },
          { x: 0, y: 2 * U },
        ],
        holes: [],
      }],
    })
  })

  it('keeps corner-touching sources as deterministically ordered polygons', () => {
    expect(compileFacilityEnvelopeV1({
      sections: [
        { id: 'lower-right', geometry: rectangle(U, U, U, U) },
        { id: 'upper-left', geometry: rectangle(0, 0, U, U) },
      ],
      connections: [],
    })).toEqual({
      polygons: [
        {
          outer: [
            { x: 0, y: 0 }, { x: U, y: 0 },
            { x: U, y: U }, { x: 0, y: U },
          ],
          holes: [],
        },
        {
          outer: [
            { x: U, y: U }, { x: 2 * U, y: U },
            { x: 2 * U, y: 2 * U }, { x: U, y: 2 * U },
          ],
          holes: [],
        },
      ],
    })
  })
})
