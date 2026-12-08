import { VOUCHER_REVEAL_SOUND, createRevealSound } from '~/utils/reveal-sound'

/**
 * The "ta-da" for a voucher that was just scratched open.
 * Call `prepare()` when the scratch card shows up, then `play()` when it is revealed.
 */
export function useRevealSound(src: string = VOUCHER_REVEAL_SOUND) {
  let sound: ReturnType<typeof createRevealSound> | null = null

  function instance() {
    if (!import.meta.client || typeof Audio === 'undefined') {
      return null
    }
    sound ??= createRevealSound({ createAudio: () => new Audio(src), target: window })
    return sound
  }

  function prepare() {
    instance()?.prepare()
  }

  function play() {
    void instance()?.play()
  }

  onBeforeUnmount(() => {
    sound?.dispose()
    sound = null
  })

  return { prepare, play }
}
