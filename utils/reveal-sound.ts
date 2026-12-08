/** The "ta-da" played when a scratched voucher is revealed. */
export const VOUCHER_REVEAL_SOUND = '/sounds/voucher-tada.mp3'

/** A sound the browser held back may still start when the finger lifts, but not later than this. */
export const REVEAL_SOUND_RETRY_MS = 1500

const REVEAL_SOUND_VOLUME = 0.7
/** What a browser accepts as "the visitor did something", which is when it allows sound. */
const GESTURE_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'] as const

export type RevealSoundAudio = Pick<HTMLAudioElement, 'preload' | 'volume' | 'currentTime' | 'load' | 'play' | 'pause'>
export type RevealSoundTarget = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

export interface RevealSoundOptions {
  createAudio: () => RevealSoundAudio
  /** Where taps and key presses are listened for, normally `window`. */
  target: RevealSoundTarget
  now?: () => number
}

/**
 * Plays one short sound, working around browsers that only allow sound from a tap.
 *
 * Scratching reveals the voucher while the finger is still moving, which phones do not
 * count as a tap. When the browser refuses, the sound starts as soon as the finger lifts.
 * It is dropped if that takes too long, so it never plays out of nowhere later.
 */
export function createRevealSound(options: RevealSoundOptions) {
  const now = options.now ?? (() => Date.now())
  let audio: RevealSoundAudio | null = null
  let stopWaiting: (() => void) | null = null

  function element() {
    if (!audio) {
      audio = options.createAudio()
      audio.preload = 'auto'
      audio.volume = REVEAL_SOUND_VOLUME
    }
    return audio
  }

  function cancelWait() {
    stopWaiting?.()
    stopWaiting = null
  }

  async function start() {
    const target = element()
    target.currentTime = 0
    await target.play()
  }

  function waitForGesture() {
    const deadline = now() + REVEAL_SOUND_RETRY_MS
    const retry = () => {
      if (now() > deadline) {
        cancelWait()
        return
      }
      // Not every one of these events unlocks sound in every browser, so keep listening until one works.
      start().then(cancelWait, () => {})
    }
    for (const type of GESTURE_EVENTS) {
      options.target.addEventListener(type, retry, true)
    }
    stopWaiting = () => {
      for (const type of GESTURE_EVENTS) {
        options.target.removeEventListener(type, retry, true)
      }
    }
  }

  /** Starts downloading the sound so it plays without a delay. */
  function prepare() {
    try {
      element().load()
    }
    catch {
      // No sound support: the reveal simply stays silent.
    }
  }

  async function play() {
    cancelWait()
    try {
      await start()
    }
    catch {
      waitForGesture()
    }
  }

  function dispose() {
    cancelWait()
    try {
      audio?.pause()
    }
    catch {
      // Nothing was playing.
    }
    audio = null
  }

  return { prepare, play, dispose }
}
