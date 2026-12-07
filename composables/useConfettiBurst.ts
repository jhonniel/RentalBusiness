import { burstConfetti } from '~/utils/confetti'

/**
 * Confetti for a full-screen canvas. Bind `canvas` to a fixed, pointer-events-none
 * canvas, then call `celebrate()`. Skipped when the visitor prefers reduced motion.
 */
export function useConfettiBurst() {
  const canvas = ref<HTMLCanvasElement | null>(null)
  let stopBurst: (() => void) | null = null

  function clear() {
    stopBurst?.()
    stopBurst = null
  }

  async function celebrate() {
    clear()
    if (!import.meta.client || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return
    }
    await nextTick()
    if (canvas.value) {
      stopBurst = burstConfetti(canvas.value)
    }
  }

  onBeforeUnmount(clear)

  return { canvas, celebrate, clear }
}
