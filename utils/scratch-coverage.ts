export interface ScratchPoint {
  x: number
  y: number
}

/** Side of one tracking square, in pixels. Small enough to follow a finger-wide stroke. */
const CELL = 6

/**
 * Keeps track of how much of a scratch card has been rubbed away, by arithmetic alone.
 *
 * The card is divided into small squares, and each stroke marks the squares the brush passed over.
 * This replaces reading the card's pixels back from the screen, which makes phones stutter.
 */
export function createScratchCoverage(width: number, height: number, brush: number) {
  const cols = Math.max(1, Math.ceil(width / CELL))
  const rows = Math.max(1, Math.ceil(height / CELL))
  const cells = new Uint8Array(cols * rows)
  const radius = brush / 2
  let cleared = 0

  function stamp(x: number, y: number) {
    const firstCol = Math.max(0, Math.floor((x - radius) / CELL))
    const lastCol = Math.min(cols - 1, Math.floor((x + radius) / CELL))
    const firstRow = Math.max(0, Math.floor((y - radius) / CELL))
    const lastRow = Math.min(rows - 1, Math.floor((y + radius) / CELL))
    for (let row = firstRow; row <= lastRow; row += 1) {
      for (let col = firstCol; col <= lastCol; col += 1) {
        const index = row * cols + col
        if (cells[index]) {
          continue
        }
        const dx = (col + 0.5) * CELL - x
        const dy = (row + 0.5) * CELL - y
        if (dx * dx + dy * dy <= radius * radius) {
          cells[index] = 1
          cleared += 1
        }
      }
    }
  }

  /** Marks everything the brush touched while moving from one point to the next. */
  function mark(from: ScratchPoint, to: ScratchPoint) {
    const distance = Math.hypot(to.x - from.x, to.y - from.y)
    const steps = Math.max(1, Math.ceil(distance / CELL))
    for (let step = 0; step <= steps; step += 1) {
      const progress = step / steps
      stamp(from.x + (to.x - from.x) * progress, from.y + (to.y - from.y) * progress)
    }
  }

  /** Share of the card rubbed away, from 0 to 1. */
  function share() {
    return cleared / cells.length
  }

  return { mark, share }
}
