const DURATION_MS = 500
const SAMPLES = 200
const STOPS = [0, 0.05, 0.1, 1] as const
const SPEEDS = [1.45, 1.85, 0.4, 1.95] as const
const ACTIVE_ATTRIBUTE = 'data-workbench-theme-ripple'
const CLIP_PROPERTY = '--workbench-theme-ripple-clip'

// Integrate inverse speed over distance. The two cuts mark 5% and 10% of the radius,
// and smoothstep joins the short acceleration, deceleration and long acceleration.
const elapsed = [0]
let previousInverseSpeed = 1 / SPEEDS[0]
for (let index = 1; index <= SAMPLES; index += 1) {
  const distance = index / SAMPLES
  const segment = distance < STOPS[1] ? 0 : distance < STOPS[2] ? 1 : 2
  const fraction = (distance - STOPS[segment]) / (STOPS[segment + 1]! - STOPS[segment])
  const eased = fraction * fraction * (3 - 2 * fraction)
  const inverseSpeed = 1 / (SPEEDS[segment] + (SPEEDS[segment + 1]! - SPEEDS[segment]) * eased)
  elapsed.push(elapsed[index - 1]! + (previousInverseSpeed + inverseSpeed) / (2 * SAMPLES))
  previousInverseSpeed = inverseSpeed
}
const offsets = elapsed.map((time) => (time / elapsed[SAMPLES]!) * DURATION_MS)

function distanceAt(time: number) {
  if (time <= 0) return 0
  let low = 0
  let high = SAMPLES
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if (offsets[middle]! <= time) low = middle
    else high = middle
  }
  const fraction = (time - offsets[low]!) / (offsets[high]! - offsets[low]!)
  return (low + fraction) / SAMPLES
}

function circle(x: number, y: number, radius: number) {
  const diameter = radius * 2
  return `M${x - radius} ${y}a${radius} ${radius} 0 1 0 ${diameter} 0a${radius} ${radius} 0 1 0 ${-diameter} 0Z`
}

export function startWorkbenchThemeRipple(
  button: HTMLButtonElement,
  captureOppositeTheme: () => void,
  settleTheme: () => void,
) {
  if (!document.startViewTransition || !CSS.supports('clip-path', 'path(evenodd, "M0 0Z")')) return
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  if (motion.matches || document.hidden) return

  const root = document.documentElement
  const bounds = button.getBoundingClientRect()
  const x = bounds.left + bounds.width / 2
  const y = bounds.top + bounds.height / 2
  const width = window.innerWidth
  const height = window.innerHeight
  const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) + 2
  const starts = [performance.now()]
  let oppositeBase = false
  let transition: ViewTransition | undefined
  let frame = 0
  let active = true

  function stop(complete: boolean) {
    if (!active) return
    active = false
    cancelAnimationFrame(frame)
    motion.removeEventListener('change', onMotionChange)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    document.removeEventListener('click', onCapturedClick, true)
    if (complete) settleTheme()
    transition?.skipTransition()
    root.removeAttribute(ACTIVE_ATTRIBUTE)
    root.style.removeProperty(CLIP_PROPERTY)
  }

  function onMotionChange() {
    if (motion.matches) stop(true)
  }

  function onVisibilityChange() {
    if (document.hidden) stop(true)
  }

  function onCapturedClick(event: MouseEvent) {
    // The viewport snapshot routes pointer clicks to the document rather than to the
    // button underneath. Forward only primary clicks inside the live switch bounds.
    if (
      (event.target !== root && event.target !== document.body) ||
      event.detail === 0 ||
      event.button !== 0
    )
      return
    const { left, right, top, bottom } = button.getBoundingClientRect()
    if (
      event.clientX < left ||
      event.clientX > right ||
      event.clientY < top ||
      event.clientY > bottom
    )
      return
    event.preventDefault()
    button.click()
  }

  function draw(now: number) {
    while (starts.length > 0 && now - starts[0]! >= DURATION_MS) {
      starts.shift()
      oppositeBase = !oppositeBase
    }
    if (starts.length === 0) {
      stop(true)
      return
    }

    // The new view is live and the old view is frozen. Each concentric wave flips the
    // visible theme inside its circle, so one even-odd clip produces all overlapping rings.
    const paths = oppositeBase ? [`M0 0H${width}V${height}H0Z`] : []
    for (const start of starts) {
      const currentRadius = Math.round(radius * distanceAt(now - start) * 100) / 100
      if (currentRadius > 0) paths.push(circle(x, y, currentRadius))
    }
    root.style.setProperty(CLIP_PROPERTY, `path(evenodd, "${paths.join(' ') || 'M0 0Z'}")`)
    frame = requestAnimationFrame(draw)
  }

  root.setAttribute(ACTIVE_ATTRIBUTE, '')
  document.addEventListener('click', onCapturedClick, true)
  try {
    transition = document.startViewTransition(() => {
      if (active) captureOppositeTheme()
    })
  } catch {
    stop(false)
    return
  }

  motion.addEventListener('change', onMotionChange)
  document.addEventListener('visibilitychange', onVisibilityChange)
  const finish = () => stop(true)
  void transition.ready.then(() => {
    if (!active) return
    const now = performance.now()
    const captureTime = now - starts.at(-1)!
    for (let index = 0; index < starts.length; index += 1)
      starts[index] = starts[index]! + captureTime
    draw(now)
  }, finish)
  void transition.finished.then(finish, finish)
  void transition.updateCallbackDone.catch(finish)

  return {
    pulse() {
      starts.push(performance.now())
    },
    cancel() {
      stop(false)
    },
  }
}
