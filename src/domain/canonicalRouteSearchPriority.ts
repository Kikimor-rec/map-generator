export interface CanonicalRouteDirectionTrace {
  readonly id: number
  readonly depth: number
  readonly order: number
  readonly ancestors: readonly CanonicalRouteDirectionTrace[]
}

export interface CanonicalRouteSearchPriority {
  readonly length: bigint
  readonly bends: number
  readonly newEdges: number
  readonly directionTrace: CanonicalRouteDirectionTrace
  readonly lexicalKey: string
}

export interface CanonicalRouteQueuePriority extends CanonicalRouteSearchPriority {
  readonly estimatedLength: bigint
}

function compareNumbers(left: number, right: number): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function compareBigInts(left: bigint, right: bigint): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function directionTraceAtDepth(
  trace: CanonicalRouteDirectionTrace,
  depth: number,
): CanonicalRouteDirectionTrace {
  let current = trace
  let distance = trace.depth - depth
  let bit = 0
  while (distance > 0) {
    if (distance % 2 === 1) current = current.ancestors[bit]
    distance = Math.floor(distance / 2)
    bit += 1
  }
  return current
}

function compareDirectionTraces(
  left: CanonicalRouteDirectionTrace,
  right: CanonicalRouteDirectionTrace,
): number {
  if (left === right) return 0
  const maximumPrefix = Math.min(left.depth, right.depth)
  let low = 0
  let high = maximumPrefix
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (directionTraceAtDepth(left, middle) === directionTraceAtDepth(right, middle)) low = middle
    else high = middle - 1
  }
  if (low === maximumPrefix) return compareNumbers(left.depth, right.depth)
  return compareNumbers(
    directionTraceAtDepth(left, low + 1).order,
    directionTraceAtDepth(right, low + 1).order,
  )
}

// Compacted traces record edge directions but not their variable lengths, so distinct
// equal-cost states can share a trace; the lexical key provides the total-order fallback.
export function compareCanonicalRouteSearchPriorities(
  left: CanonicalRouteSearchPriority,
  right: CanonicalRouteSearchPriority,
): number {
  return compareBigInts(left.length, right.length)
    || compareNumbers(left.bends, right.bends)
    || compareNumbers(left.newEdges, right.newEdges)
    || compareDirectionTraces(left.directionTrace, right.directionTrace)
    || compareStrings(left.lexicalKey, right.lexicalKey)
}

export function compareCanonicalRouteQueuePriorities(
  left: CanonicalRouteQueuePriority,
  right: CanonicalRouteQueuePriority,
): number {
  return compareBigInts(left.estimatedLength, right.estimatedLength)
    || compareNumbers(left.bends, right.bends)
    || compareNumbers(left.newEdges, right.newEdges)
    || compareDirectionTraces(left.directionTrace, right.directionTrace)
    || compareStrings(left.lexicalKey, right.lexicalKey)
}
