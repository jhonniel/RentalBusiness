import { describe, expect, it } from 'vitest'
import { REVEAL_SOUND_RETRY_MS, createRevealSound } from '../../utils/reveal-sound'
import type { RevealSoundAudio } from '../../utils/reveal-sound'

/** Stand-in for the browser's audio element. `allowed` is whether the browser lets it play. */
function fakeAudio(allowed: () => boolean) {
  const calls = { load: 0, play: 0, started: 0, pause: 0 }
  const audio: RevealSoundAudio = {
    preload: '',
    volume: 1,
    currentTime: 5,
    load() {
      calls.load += 1
    },
    play() {
      calls.play += 1
      if (!allowed()) {
        return Promise.reject(new Error('NotAllowedError'))
      }
      calls.started += 1
      return Promise.resolve()
    },
    pause() {
      calls.pause += 1
    },
  }
  return { audio, calls }
}

/** Stand-in for `window`: remembers listeners and lets a test fire an event. */
function fakeTarget() {
  const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>()
  return {
    addEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
      if (listener) {
        listeners.set(type, (listeners.get(type) ?? new Set()).add(listener))
      }
    },
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
      if (listener) {
        listeners.get(type)?.delete(listener)
      }
    },
    fire(type: string) {
      for (const listener of [...(listeners.get(type) ?? [])]) {
        if (typeof listener === 'function') {
          listener({ type } as Event)
        }
      }
    },
    count() {
      return [...listeners.values()].reduce((total, set) => total + set.size, 0)
    },
  }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe('createRevealSound', () => {
  it('downloads the sound ahead of time without playing it', () => {
    const { audio, calls } = fakeAudio(() => true)
    const sound = createRevealSound({ createAudio: () => audio, target: fakeTarget() })

    sound.prepare()

    expect(calls.load).toBe(1)
    expect(calls.play).toBe(0)
    expect(audio.preload).toBe('auto')
    expect(audio.volume).toBeGreaterThan(0)
    expect(audio.volume).toBeLessThan(1)
  })

  it('plays from the start when the browser allows it', async () => {
    const { audio, calls } = fakeAudio(() => true)
    const target = fakeTarget()
    const sound = createRevealSound({ createAudio: () => audio, target })

    await sound.play()

    expect(calls.started).toBe(1)
    expect(audio.currentTime).toBe(0)
    expect(target.count()).toBe(0)
  })

  it('plays when the finger lifts if the browser refused during the scratch', async () => {
    let allowed = false
    const { audio, calls } = fakeAudio(() => allowed)
    const target = fakeTarget()
    const sound = createRevealSound({ createAudio: () => audio, target })

    await sound.play()
    expect(calls.started).toBe(0)
    expect(target.count()).toBeGreaterThan(0)

    allowed = true
    target.fire('touchend')
    await settle()

    expect(calls.started).toBe(1)
    expect(target.count()).toBe(0)
  })

  it('keeps listening when the first event still does not unlock sound', async () => {
    let allowed = false
    const { audio, calls } = fakeAudio(() => allowed)
    const target = fakeTarget()
    const sound = createRevealSound({ createAudio: () => audio, target })

    await sound.play()
    target.fire('pointerup')
    await settle()
    expect(calls.started).toBe(0)
    expect(target.count()).toBeGreaterThan(0)

    allowed = true
    target.fire('touchend')
    await settle()
    expect(calls.started).toBe(1)
    expect(target.count()).toBe(0)
  })

  it('stays silent when the tap comes too late', async () => {
    let allowed = false
    let time = 1000
    const { audio, calls } = fakeAudio(() => allowed)
    const target = fakeTarget()
    const sound = createRevealSound({ createAudio: () => audio, target, now: () => time })

    await sound.play()
    const attempts = calls.play

    allowed = true
    time += REVEAL_SOUND_RETRY_MS + 1
    target.fire('click')
    await settle()

    expect(calls.play).toBe(attempts)
    expect(calls.started).toBe(0)
    expect(target.count()).toBe(0)
  })

  it('stops listening and stops the sound when it is thrown away', async () => {
    const { audio, calls } = fakeAudio(() => false)
    const target = fakeTarget()
    const sound = createRevealSound({ createAudio: () => audio, target })

    await sound.play()
    sound.dispose()

    expect(target.count()).toBe(0)
    expect(calls.pause).toBe(1)
    target.fire('click')
    await settle()
    expect(calls.started).toBe(0)
  })

  it('stays silent when the browser has no sound support', async () => {
    const target = fakeTarget()
    const sound = createRevealSound({
      createAudio: () => {
        throw new Error('Audio is not defined')
      },
      target,
    })

    expect(() => sound.prepare()).not.toThrow()
    await expect(sound.play()).resolves.toBeUndefined()
    expect(() => sound.dispose()).not.toThrow()
    expect(target.count()).toBe(0)
  })
})
