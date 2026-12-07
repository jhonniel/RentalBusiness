const CONFETTI_COLORS = ['#12201a', '#1877f2', '#f5c451', '#e85d4c', '#3d8b6e', '#f7f3ea']

/**
 * Throws one burst of confetti on a full-screen canvas.
 * Returns a function that stops the animation and clears the canvas.
 */
export function burstConfetti(target: HTMLCanvasElement) {
  const context = target.getContext('2d')
  if (!context) {
    return () => {}
  }

  const pieces = Array.from({ length: 96 }, () => ({
    x: window.innerWidth * (0.2 + Math.random() * 0.6),
    y: window.innerHeight * 0.32,
    vx: (Math.random() - 0.5) * 16,
    vy: -7 - Math.random() * 11,
    size: 6 + Math.random() * 7,
    color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)] ?? '#12201a',
    spin: (Math.random() - 0.5) * 0.35,
    angle: Math.random() * Math.PI,
  }))
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const resize = () => {
    target.width = Math.floor(window.innerWidth * ratio)
    target.height = Math.floor(window.innerHeight * ratio)
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
  }
  resize()
  let frame = 0
  let raf = 0
  const tick = () => {
    frame += 1
    context.clearRect(0, 0, window.innerWidth, window.innerHeight)
    for (const piece of pieces) {
      piece.vy += 0.28
      piece.x += piece.vx
      piece.y += piece.vy
      piece.vx *= 0.99
      piece.angle += piece.spin
      context.save()
      context.globalAlpha = Math.max(0, 1 - frame / 130)
      context.translate(piece.x, piece.y)
      context.rotate(piece.angle)
      context.fillStyle = piece.color
      context.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2)
      context.restore()
    }
    if (frame < 140) {
      raf = requestAnimationFrame(tick)
      return
    }
    context.clearRect(0, 0, window.innerWidth, window.innerHeight)
  }
  raf = requestAnimationFrame(tick)
  window.addEventListener('resize', resize)
  return () => {
    cancelAnimationFrame(raf)
    window.removeEventListener('resize', resize)
    context.clearRect(0, 0, window.innerWidth, window.innerHeight)
  }
}
