export type FrameReport = {
  durationMs: number
  frames: number
  fps: number
  frameMs: { p50: number; p95: number; p99: number; max: number }
  /** Frames slower than each budget (ms). 16.7 ≈ one dropped frame at 60 Hz. */
  slowFrames: { over17: number; over33: number; over50: number; over100: number }
  /** Long Animation Frames (>50 ms) reported by the browser, when supported. */
  longAnimationFrames: {
    count: number
    totalMs: number
    blockingMs: number
    worstMs: number
    /**
     * Where the time of those frames went. `scriptMs` only counts scripts the
     * browser attributes (5 ms or longer); `otherMs` is what is left: paint
     * and the rest of the rendering pipeline.
     */
    scriptMs: number
    forcedLayoutMs: number
    styleAndLayoutMs: number
    otherMs: number
    /** The entry points that spent the most script time, worst first. */
    topScripts: { source: string; count: number; ms: number }[]
  }
}

export type ReactReport = {
  /** Profiler callbacks only fire in development builds of React. */
  available: boolean
  commits: number
  renderMs: number
  /** Commits whose render took longer than one frame (16 ms). */
  slowCommits: number
  worstCommitMs: number
}

type LongFrame = {
  duration: number
  blockingDuration: number
  scriptMs: number
  forcedLayoutMs: number
  styleAndLayoutMs: number
  scripts: { source: string; ms: number }[]
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const readLongFrame = (entry: any): LongFrame => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scripts: any[] = entry.scripts ?? []

  return {
    duration: entry.duration,
    blockingDuration: entry.blockingDuration ?? 0,
    scriptMs: scripts.reduce((sum, script) => sum + script.duration, 0),
    forcedLayoutMs: scripts.reduce(
      (sum, script) => sum + (script.forcedStyleAndLayoutDuration ?? 0),
      0
    ),
    styleAndLayoutMs: entry.styleAndLayoutStart
      ? entry.startTime + entry.duration - entry.styleAndLayoutStart
      : 0,
    scripts: scripts.map((script) => ({
      source: [script.invoker, script.sourceFunctionName]
        .filter(Boolean)
        .join(' → '),
      ms: script.duration,
    })),
  }
}

const percentile = (sorted: number[], p: number) =>
  sorted.length === 0
    ? 0
    : sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]

const round = (value: number) => Math.round(value * 10) / 10

export const createFrameRecorder = () => {
  let frameId = 0
  let startedAt = 0
  let lastFrameAt = 0
  let deltas: number[] = []
  let longFrames: LongFrame[] = []
  let observer: PerformanceObserver | undefined

  const tick = (now: number) => {
    deltas.push(now - lastFrameAt)
    lastFrameAt = now
    frameId = requestAnimationFrame(tick)
  }

  const start = () => {
    stop()
    deltas = []
    longFrames = []
    startedAt = lastFrameAt = performance.now()
    frameId = requestAnimationFrame(tick)
    try {
      observer = new PerformanceObserver((list) => {
        list
          .getEntries()
          .forEach((entry) => longFrames.push(readLongFrame(entry)))
      })
      observer.observe({ type: 'long-animation-frame', buffered: false })
    } catch {
      observer = undefined
    }
  }

  const stop = (): FrameReport => {
    if (frameId) cancelAnimationFrame(frameId)
    frameId = 0
    observer
      ?.takeRecords()
      .forEach((entry) => longFrames.push(readLongFrame(entry)))
    observer?.disconnect()
    observer = undefined

    const durationMs = performance.now() - startedAt
    const sorted = [...deltas].sort((a, b) => a - b)
    const over = (budget: number) => deltas.filter((d) => d > budget).length

    const sumOf = (pick: (frame: LongFrame) => number) =>
      longFrames.reduce((sum, frame) => sum + pick(frame), 0)
    const longTotal = sumOf((f) => f.duration)
    const scriptMs = sumOf((f) => f.scriptMs)
    const styleAndLayoutMs = sumOf((f) => f.styleAndLayoutMs)
    const bySource = new Map<string, { count: number; ms: number }>()
    longFrames.forEach((frame) =>
      frame.scripts.forEach(({ source, ms }) => {
        const entry = bySource.get(source) ?? { count: 0, ms: 0 }
        bySource.set(source, { count: entry.count + 1, ms: entry.ms + ms })
      })
    )

    return {
      durationMs: round(durationMs),
      frames: deltas.length,
      fps: round(durationMs > 0 ? (deltas.length * 1000) / durationMs : 0),
      frameMs: {
        p50: round(percentile(sorted, 0.5)),
        p95: round(percentile(sorted, 0.95)),
        p99: round(percentile(sorted, 0.99)),
        max: round(sorted[sorted.length - 1] ?? 0),
      },
      slowFrames: {
        over17: over(17.5),
        over33: over(33.4),
        over50: over(50),
        over100: over(100),
      },
      longAnimationFrames: {
        count: longFrames.length,
        totalMs: round(longTotal),
        blockingMs: round(sumOf((f) => f.blockingDuration)),
        worstMs: round(Math.max(0, ...longFrames.map((f) => f.duration))),
        scriptMs: round(scriptMs),
        forcedLayoutMs: round(sumOf((f) => f.forcedLayoutMs)),
        styleAndLayoutMs: round(styleAndLayoutMs),
        otherMs: round(Math.max(0, longTotal - scriptMs - styleAndLayoutMs)),
        topScripts: [...bySource.entries()]
          .map(([source, { count, ms }]) => ({ source, count, ms: round(ms) }))
          .sort((a, b) => b.ms - a.ms)
          .slice(0, 8),
      },
    }
  }

  return { start, stop }
}

export const createReactRecorder = () => {
  let commits = 0
  let renderMs = 0
  let slowCommits = 0
  let worstCommitMs = 0
  let available = false

  return {
    onRender: (_id: string, _phase: string, actualDuration: number) => {
      available = true
      commits += 1
      renderMs += actualDuration
      if (actualDuration > 16) slowCommits += 1
      worstCommitMs = Math.max(worstCommitMs, actualDuration)
    },
    reset: () => {
      commits = 0
      renderMs = 0
      slowCommits = 0
      worstCommitMs = 0
    },
    snapshot: (): ReactReport => ({
      available,
      commits,
      renderMs: round(renderMs),
      slowCommits,
      worstCommitMs: round(worstCommitMs),
    }),
  }
}
