export type CollageTier = 'lumo' | 'anchor' | 'medium-card' | 'medium' | 'small'

export interface CollagePackInput {
  id: string
  width: number
  height: number
  tier: CollageTier
  /** Preferred horizontal normalized center (0 = left, 1 = right), mainly for anchors. */
  preferredX?: number
}

export interface CollageRect {
  id: string
  x: number
  y: number
  width: number
  height: number
}

export interface CollagePackResult {
  positions: Record<string, { cx: number; cy: number }>
  height: number
}

interface SkylineNode {
  x: number
  width: number
  y: number
}

function mergeSkyline(nodes: SkylineNode[]): SkylineNode[] {
  const merged: SkylineNode[] = []
  for (const node of nodes) {
    if (node.width <= 0) continue
    const last = merged[merged.length - 1]
    if (last && Math.abs(last.y - node.y) < 0.5 && Math.abs(last.x + last.width - node.x) < 0.5) {
      last.width += node.width
    } else {
      merged.push({ ...node })
    }
  }
  return merged
}

function getBandY(skyline: SkylineNode[], xStart: number, xEnd: number): number {
  let maxY = 0
  for (const seg of skyline) {
    const segEnd = seg.x + seg.width
    if (segEnd <= xStart + 0.01) continue
    if (seg.x >= xEnd - 0.01) break
    if (seg.y > maxY) maxY = seg.y
  }
  return maxY
}

function insertIntoSkyline(
  skyline: SkylineNode[],
  xStart: number,
  width: number,
  newY: number,
): SkylineNode[] {
  const xEnd = xStart + width
  const next: SkylineNode[] = []

  for (const seg of skyline) {
    const segEnd = seg.x + seg.width
    if (segEnd <= xStart + 0.01 || seg.x >= xEnd - 0.01) {
      next.push(seg)
      continue
    }
    if (seg.x < xStart - 0.01) {
      next.push({ x: seg.x, width: xStart - seg.x, y: seg.y })
    }
    if (segEnd > xEnd + 0.01) {
      next.push({ x: xEnd, width: segEnd - xEnd, y: seg.y })
    }
  }

  next.push({ x: xStart, width, y: newY })
  next.sort((a, b) => a.x - b.x)
  return mergeSkyline(next)
}

function findLowestSegmentIndex(skyline: SkylineNode[]): number {
  let bestIdx = 0
  let bestY = skyline[0].y
  for (let i = 1; i < skyline.length; i += 1) {
    if (skyline[i].y < bestY - 0.5) {
      bestY = skyline[i].y
      bestIdx = i
    }
  }
  return bestIdx
}

function raiseDeadValley(skyline: SkylineNode[], idx: number): SkylineNode[] {
  const leftY = idx > 0 ? skyline[idx - 1].y : Number.POSITIVE_INFINITY
  const rightY = idx < skyline.length - 1 ? skyline[idx + 1].y : Number.POSITIVE_INFINITY
  const targetY = Math.min(leftY, rightY)
  if (!Number.isFinite(targetY)) return skyline
  const next = skyline.map((seg, i) => (i === idx ? { ...seg, y: targetY } : seg))
  return mergeSkyline(next)
}

function candidateXPositions(
  skyline: SkylineNode[],
  segIdx: number,
  itemW: number,
  totalW: number,
): number[] {
  const seg = skyline[segIdx]
  const xs = new Set<number>()

  const clampX = (raw: number) => Math.max(0, Math.min(raw, totalW - itemW))

  // Left-aligned on the valley segment
  xs.add(clampX(seg.x))
  // Right-aligned inside the valley segment
  xs.add(clampX(seg.x + seg.width - itemW))
  // Centered inside the valley segment when wider than item
  if (seg.width > itemW) {
    xs.add(clampX(seg.x + (seg.width - itemW) * 0.5))
  }
  // Aligned to every skyline boundary near the valley
  for (let i = Math.max(0, segIdx - 2); i <= Math.min(skyline.length - 1, segIdx + 2); i += 1) {
    xs.add(clampX(skyline[i].x))
    xs.add(clampX(skyline[i].x + skyline[i].width - itemW))
  }
  // Flush right edge candidate so right side gets filled naturally
  xs.add(clampX(totalW - itemW))

  return Array.from(xs)
}

function overlapAreaX(a: CollageRect, b: CollageRect): number {
  return Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
}

function overlapY(a: CollageRect, b: CollageRect, gap: number): boolean {
  return a.y < b.y + b.height + gap - 0.5 && a.y + a.height + gap - 0.5 > b.y
}

function hasAnyCollision(
  placed: CollageRect[],
  candidateIdx: number,
  nextX: number,
  containerWidth: number,
  gap: number,
): boolean {
  const item = placed[candidateIdx]
  if (nextX < -0.25 || nextX + item.width > containerWidth + 0.25) return true
  const probe: CollageRect = { ...item, x: nextX }
  for (let i = 0; i < placed.length; i += 1) {
    if (i === candidateIdx) continue
    const other = placed[i]
    if (!overlapY(probe, other, gap)) continue
    if (probe.x < other.x + other.width + gap - 0.5 && probe.x + probe.width + gap - 0.5 > other.x) {
      return true
    }
  }
  return false
}

/**
 * Gently expand/shift items horizontally across the container width where slack exists
 * so the left and right edges are balanced and no right-side empty margin lingers.
 */
function balanceHorizontalSlack(placed: CollageRect[], containerWidth: number, gap: number): void {
  if (placed.length === 0) return

  // Compute rightward slack for items that sit on the right half or on trailing shelves
  const maxContentRight = Math.max(...placed.map((r) => r.x + r.width))
  const globalMargin = containerWidth - maxContentRight
  if (globalMargin > 12) {
    // Spread items proportionally across [0, containerWidth] while preserving order & collision-free gap
    const scaleSpan = maxContentRight > 0 ? containerWidth / maxContentRight : 1
    // Process right-to-left so rightmost elements open room first
    const byRightEdge = placed
      .map((_, idx) => idx)
      .sort((a, b) => placed[b].x + placed[b].width - (placed[a].x + placed[a].width))

    for (const idx of byRightEdge) {
      const rect = placed[idx]
      const currentCenter = rect.x + rect.width / 2
      const targetCenter = Math.min(containerWidth - rect.width / 2, currentCenter * scaleSpan)
      let desiredX = Math.max(rect.x, targetCenter - rect.width / 2)
      desiredX = Math.min(desiredX, containerWidth - rect.width)

      // Binary step / clamp against nearest blocker to the right
      let step = desiredX
      while (step > rect.x + 1) {
        if (!hasAnyCollision(placed, idx, step, containerWidth, gap)) {
          rect.x = step
          break
        }
        step -= 4
      }
    }
  }

  // Second pass: pull rightmost item in each vertical slice closer to containerWidth if safe & balanced
  const sortedRightToLeft = placed
    .map((_, idx) => idx)
    .sort((a, b) => placed[b].x - placed[a].x)

  for (const idx of sortedRightToLeft) {
    const rect = placed[idx]
    // Find max valid x within containerWidth without colliding
    let limitX = containerWidth - rect.width
    for (let j = 0; j < placed.length; j += 1) {
      if (j === idx) continue
      const other = placed[j]
      if (!overlapY(rect, other, gap)) continue
      if (other.x >= rect.x + rect.width - 0.5) {
        limitX = Math.min(limitX, other.x - gap - rect.width)
      }
    }
    const slack = limitX - rect.x
    // Only pull items that already sit on the right side or have a wide gap to their right
    const rightRatio = (rect.x + rect.width) / Math.max(1, containerWidth)
    if (slack > 10 && rightRatio > 0.62) {
      const nextX = rect.x + slack * 0.72
      if (!hasAnyCollision(placed, idx, nextX, containerWidth, gap)) {
        rect.x = nextX
      }
    }
  }

  // Third pass: rebalance middle items between their left and right neighbors for crisp even gaps
  const centerOrder = placed
    .map((_, idx) => idx)
    .sort((a, b) => overlapAreaX(placed[a], placed[b]))

  for (const idx of centerOrder) {
    const rect = placed[idx]
    let minAllowed = 0
    let maxAllowed = containerWidth - rect.width

    for (let j = 0; j < placed.length; j += 1) {
      if (j === idx) continue
      const other = placed[j]
      if (!overlapY(rect, other, gap)) continue
      if (other.x + other.width <= rect.x + 0.5) {
        minAllowed = Math.max(minAllowed, other.x + other.width + gap)
      } else if (other.x >= rect.x + rect.width - 0.5) {
        maxAllowed = Math.min(maxAllowed, other.x - gap - rect.width)
      }
    }

    if (maxAllowed > minAllowed + 2) {
      const midX = minAllowed + (maxAllowed - minAllowed) * 0.5
      const blendedX = rect.x + (midX - rect.x) * 0.45
      if (!hasAnyCollision(placed, idx, blendedX, containerWidth, gap)) {
        rect.x = blendedX
      }
    }
  }
}

/**
 * Deterministic 2D lowest-valley skyline packer with gap-filling for heterogeneous collage elements.
 * Guarantees zero overlaps and at least `gap` spacing on all sides inside `[0, containerWidth]`.
 */
export function packCollage(
  items: CollagePackInput[],
  containerWidth: number,
  gap: number,
): CollagePackResult {
  if (items.length === 0 || containerWidth <= 40) {
    return { positions: {}, height: 0 }
  }

  const safeGap = Math.max(8, gap)
  // Virtual width includes one trailing gap so virtual boxes (w + gap, h + gap) fit cleanly
  const totalW = containerWidth + safeGap
  let skyline: SkylineNode[] = [{ x: 0, width: totalW, y: 0 }]

  // Build ordered pool while keeping anchors spread & medium/small items ready to drop into valleys
  const remaining = items.map((item) => ({
    ...item,
    vw: Math.min(totalW, Math.ceil(item.width) + safeGap),
    vh: Math.ceil(item.height) + safeGap,
    w: Math.min(containerWidth, Math.ceil(item.width)),
    h: Math.ceil(item.height),
  }))

  const placed: CollageRect[] = []
  let guard = 0
  const maxIterations = remaining.length * 16 + 50
  let consecutiveSmalls = 0

  while (remaining.length > 0 && guard < maxIterations) {
    guard += 1
    const segIdx = findLowestSegmentIndex(skyline)
    const valley = skyline[segIdx]

    // Candidate items that fit directly inside the lowest valley's horizontal span
    const directFits = remaining
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => item.vw <= valley.width + 0.5)

    const hasMediumOrLargerFit = directFits.some(({ item }) => item.tier !== 'small')

    let chosenIdx = -1
    let chosenX = valley.x
    let chosenY = valley.y

    if (directFits.length > 0) {
      // Among direct fits, keep priority near the front of the curated list,
      // while matching preferredX for anchors and interleaving small fillers cleanly between larger cards.
      let bestScore = Number.POSITIVE_INFINITY
      const valleyCenterNorm = (valley.x + valley.width * 0.5) / totalW

      for (const { item, idx } of directFits) {
        // Restrict deep lookahead so hierarchy holds and small tokens don't all drain into one early gap
        if (item.tier === 'anchor' && idx > 5) continue
        if (item.tier === 'small' && hasMediumOrLargerFit && idx > 6) continue

        let score = idx * 14
        if (item.tier === 'lumo' && placed.length === 0) {
          score -= 1000
        }
        // Favor smaller fillers gently when valley is tight (< 145px), unless we already placed 2 smalls in a row
        if (valley.width < 145 && item.tier === 'small' && consecutiveSmalls < 2) {
          score -= 22
        }
        if (item.tier === 'small' && consecutiveSmalls >= 2 && hasMediumOrLargerFit) {
          score += 55
        }
        // Favor larger cards when a broad open valley sits at top/mid height
        if (valley.width >= item.vw + 20 && (item.tier === 'anchor' || item.tier === 'medium-card')) {
          score -= 24
        }

        const cands = candidateXPositions(skyline, segIdx, item.vw, totalW)
        for (const cx of cands) {
          const cy = getBandY(skyline, cx, cx + item.vw)
          const candCenterNorm = (cx + item.w * 0.5) / containerWidth
          const zonePenalty =
            item.preferredX !== undefined ? Math.abs(candCenterNorm - item.preferredX) * 90 : 0
          const valleyPenalty =
            item.preferredX === undefined ? Math.abs(valleyCenterNorm - candCenterNorm) * 12 : 0

          // Evaluate skyline height balance (avoid piling everything on the left when right side is empty)
          const candScore = score + cy * 1.45 + zonePenalty + valleyPenalty
          if (candScore < bestScore) {
            bestScore = candScore
            chosenIdx = idx
            chosenX = cx
            chosenY = cy
          }
        }
      }
    }

    if (chosenIdx === -1) {
      // No item fits strictly inside this single narrow valley: check if an item spanning across neighbors fits low
      // If valley is narrower than the smallest remaining item, merge it up into neighbors to avoid dead pockets
      const minRemainingVW = Math.min(...remaining.map((r) => r.vw))
      if (valley.width < minRemainingVW - 0.5 && skyline.length > 1) {
        skyline = raiseDeadValley(skyline, segIdx)
        continue
      }

      // Otherwise place the highest-priority remaining item at the best low Y across the whole skyline
      let bestCrossScore = Number.POSITIVE_INFINITY
      const probePool = remaining.slice(0, Math.min(4, remaining.length))
      for (let i = 0; i < probePool.length; i += 1) {
        const item = probePool[i]
        const cands = candidateXPositions(skyline, segIdx, item.vw, totalW)
        // Also try left edge and right edge and segment edges globally
        for (const seg of skyline) {
          cands.push(Math.max(0, Math.min(seg.x, totalW - item.vw)))
          cands.push(Math.max(0, Math.min(seg.x + seg.width - item.vw, totalW - item.vw)))
        }
        const uniqueCands = Array.from(new Set(cands))
        for (const cx of uniqueCands) {
          const cy = getBandY(skyline, cx, cx + item.vw)
          const candCenterNorm = (cx + item.w * 0.5) / containerWidth
          const zonePenalty =
            item.preferredX !== undefined ? Math.abs(candCenterNorm - item.preferredX) * 75 : 0
          const totalScore = i * 16 + cy * 1.6 + zonePenalty
          if (totalScore < bestCrossScore) {
            bestCrossScore = totalScore
            chosenIdx = i
            chosenX = cx
            chosenY = cy
          }
        }
      }
    }

    if (chosenIdx === -1) {
      chosenIdx = 0
      chosenX = 0
      chosenY = getBandY(skyline, 0, remaining[0].vw)
    }

    const [picked] = remaining.splice(chosenIdx, 1)
    consecutiveSmalls = picked.tier === 'small' ? consecutiveSmalls + 1 : 0
    skyline = insertIntoSkyline(skyline, chosenX, picked.vw, chosenY + picked.vh)

    placed.push({
      id: picked.id,
      x: Math.max(0, Math.min(chosenX, containerWidth - picked.w)),
      y: chosenY,
      width: picked.w,
      height: picked.h,
    })
  }

  balanceHorizontalSlack(placed, containerWidth, safeGap)

  const positions: Record<string, { cx: number; cy: number }> = {}
  let maxBottom = 0
  for (const rect of placed) {
    positions[rect.id] = {
      cx: rect.x + rect.width * 0.5,
      cy: rect.y + rect.height * 0.5,
    }
    if (rect.y + rect.height > maxBottom) {
      maxBottom = rect.y + rect.height
    }
  }

  return {
    positions,
    height: Math.ceil(maxBottom),
  }
}
