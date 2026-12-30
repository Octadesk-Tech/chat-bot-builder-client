import { Page, test } from '@playwright/test'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { BoardLab } from '../../lab'
import type { FrameReport, ReactReport } from '../../lab/perf'
import { blockHandle, openLab, zoomByWheel } from './helpers'

/**
 * Frame-time baseline for board navigation. Not a pass/fail test: it replays
 * the same scripted gestures on synthetic boards and writes a report, so two
 * runs (before and after a change) can be compared.
 *
 *   BOARD_LAB_SIZES=100,300   boards to measure (number of blocks)
 *   BOARD_LAB_LABEL=baseline  name of the report file
 *   BOARD_LAB_CPU=4           CPU slowdown factor (1 = this machine as is)
 *   BOARD_LAB_RUNS=3          repetitions per scenario; the median run is reported
 *   BOARD_LAB_ONLY='^pan'     only the scenarios whose name matches this regular
 *                             expression (case-insensitive)
 *   BOARD_LAB_FIXTURE=bot.json  measure this recorded typebot (the answer of
 *                             the real "get typebot" request) instead of the
 *                             synthetic boards. Only the pan and zoom
 *                             scenarios fit any bot; pick them with ONLY.
 *
 * Numbers are only comparable between runs on the same machine and the same
 * kind of build. Headless Chromium rasterises in software, so this measures
 * main-thread work (script, style, layout), not GPU compositing.
 */
const fixturePath = process.env.BOARD_LAB_FIXTURE
const fixture: { blocks: unknown[] } | undefined = fixturePath
  ? JSON.parse(fs.readFileSync(fixturePath, 'utf8'))
  : undefined
/** Id the recorded typebot is opened under (see lab/network.ts). */
const FIXTURE_ID = 'lab-fixture'
const sizes = fixture
  ? [fixture.blocks.length]
  : (process.env.BOARD_LAB_SIZES ?? '100,300').split(',').map(Number)
const label = process.env.BOARD_LAB_LABEL ?? 'baseline'
const cpuSlowdown = Number(process.env.BOARD_LAB_CPU ?? 1)
// A single run is noisy (the same gesture varied by 2x between runs here), so
// each scenario is repeated and the median run is the one reported.
const runs = Math.max(1, Number(process.env.BOARD_LAB_RUNS ?? 3))
const reportDir = path.join(__dirname, '..', 'lab-perf-reports')

const only = new RegExp(process.env.BOARD_LAB_ONLY ?? '', 'i')

type Measurement = {
  frames: FrameReport
  react: ReactReport
  /** The page the gesture ran on: time to open it and its size. */
  page: { loadMs: number; domNodes: number }
}
type Scenario = {
  name: string
  /** Measure with every block mounted, on screen or not. */
  allMounted?: boolean
  /** Measure with one of the lean block prototypes. */
  node?: 'lean' | 'lean-chakra'
  run: (page: Page) => Promise<void>
}

const FRAME = 16

const measure = async (
  page: Page,
  run: (page: Page) => Promise<void>
): Promise<Omit<Measurement, 'page'>> => {
  await page.evaluate(() => {
    const lab = window.__boardLab as BoardLab
    lab.react.reset()
    lab.perf.start()
  })
  await run(page)
  // Keep recording through the work the board defers until the gesture ends.
  await page.waitForTimeout(800)
  return page.evaluate(() => {
    const lab = window.__boardLab as BoardLab
    return { frames: lab.perf.stop(), react: lab.react.snapshot() }
  })
}

const wheelPan = async (page: Page, events: number, dx: number, dy: number) => {
  await page.mouse.move(800, 600)
  for (let i = 0; i < events; i++) {
    await page.mouse.wheel(dx, dy)
    await page.waitForTimeout(FRAME)
  }
}

/** Zooms out `steps` levels (20% each), pans across the board and zooms back
 * in: what navigating a large bot from far away looks like. */
const panZoomedOut = (steps: number) => async (page: Page) => {
  for (let i = 0; i < steps; i++) await zoomByWheel(page, 'out')
  await wheelPan(page, 120, 28, 22)
  for (let i = 0; i < steps; i++) await zoomByWheel(page, 'in')
}

type ScreenPoint = { x: number; y: number }

/** Grab points of the first blocks fully inside the window (start block
 * excluded: it cannot be dragged or focused like the others). */
const visibleBlockHandles = (page: Page, count: number): Promise<ScreenPoint[]> =>
  page.evaluate((count) => {
    const handles: { x: number; y: number }[] = []
    for (const block of Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid="block"]')
    )) {
      if (block.id === 'block-node-lab-block-0') continue
      const box = block.getBoundingClientRect()
      const x = box.x + 6
      const y = box.y + 6
      if (x < 420 || y < 120 || x > innerWidth - 60 || y > innerHeight - 60)
        continue
      // Skip blocks covered by something else at the grab point.
      if (document.elementFromPoint(x, y)?.closest('[data-testid="block"]') !== block)
        continue
      handles.push({ x, y })
      if (handles.length === count) break
    }
    if (handles.length === 0) throw new Error('No block inside the window')
    return handles
  }, count)

/** A connector to start drawing from, block centres to sweep over and an
 * empty spot of the board to release on, all inside the window. */
const edgeDrawingRoute = (page: Page) =>
  page.evaluate(() => {
    const inside = (x: number, y: number) =>
      x > 420 && y > 120 && x < innerWidth - 60 && y < innerHeight - 60
    const centre = (element: Element) => {
      const box = element.getBoundingClientRect()
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    const connector = Array.from(
      document.querySelectorAll('[data-testid="endpoint"]')
    )
      .map(centre)
      .find(({ x, y }) => inside(x, y))
    if (!connector) throw new Error('No connector inside the window')

    const blocks = Array.from(document.querySelectorAll('[data-testid="block"]'))
      .map((block) => {
        const box = block.getBoundingClientRect()
        // Near the top of the block, which is inside the window more often
        // than its centre.
        return { x: box.x + box.width / 2, y: box.y + 40 }
      })
      .filter(({ x, y }) => inside(x, y))
      .slice(0, 4)
    if (blocks.length === 0) throw new Error('No block inside the window')

    let empty: { x: number; y: number } | undefined
    for (let y = 160; y < innerHeight - 80 && !empty; y += 40)
      for (let x = 460; x < innerWidth - 80 && !empty; x += 40) {
        const hit = document.elementFromPoint(x, y)
        // The board itself or the container around it, never a block.
        if (
          hit &&
          (hit.id === 'graph-content' ||
            hit.querySelector('#graph-content') !== null)
        )
          empty = { x, y }
      }
    if (!empty) throw new Error('No empty spot of the board inside the window')
    return { connector, blocks, empty }
  })

const allScenarios: Scenario[] = [
  {
    // A steady two-finger scroll across the board.
    name: 'pan (continuous wheel)',
    run: (page) => wheelPan(page, 120, 28, 22),
  },
  {
    // Scroll, stop, scroll: every stop lets the board swap the blocks in view.
    name: 'pan (bursts with pauses)',
    run: async (page) => {
      for (let i = 0; i < 6; i++) {
        await wheelPan(page, 12, 50, 40)
        await page.waitForTimeout(450)
      }
    },
  },
  {
    name: 'pointer sweep over blocks',
    run: async (page) => {
      await page.mouse.move(420, 250)
      await page.mouse.move(1350, 800, { steps: 90 })
      await page.mouse.move(420, 700, { steps: 90 })
    },
  },
  {
    name: 'drag a block',
    run: async (page) => {
      const handle = await blockHandle(page, 1)
      await page.mouse.move(handle.x, handle.y)
      await page.mouse.down()
      for (let i = 1; i <= 60; i++) {
        await page.mouse.move(handle.x + i * 4, handle.y + i * 3)
        await page.waitForTimeout(FRAME)
      }
      await page.mouse.up()
    },
  },
  {
    name: 'zoom out to 20% and back to 100%',
    run: async (page) => {
      for (let i = 0; i < 4; i++) await zoomByWheel(page, 'out')
      for (let i = 0; i < 4; i++) await zoomByWheel(page, 'in')
    },
  },
  {
    // Navigation while zoomed out. Up to phase 4 the blocks were drawn as a
    // skeleton below 50% zoom; since phase 5 they keep full detail, so reports
    // from then on compare with the older "FULL DETAIL" rows as well.
    name: 'pan at 40% zoom',
    run: panZoomedOut(3),
  },
  // The other zoom levels. 20% is the farthest the board goes and the one
  // with the most blocks on screen at once.
  { name: 'pan at 80% zoom', run: panZoomedOut(1) },
  { name: 'pan at 60% zoom', run: panZoomedOut(2) },
  { name: 'pan at 20% zoom', run: panZoomedOut(4) },
  {
    // Scroll, stop, scroll at the farthest zoom: every stop swaps the blocks
    // in view, many at a time.
    name: 'pan at 20% zoom (bursts with pauses)',
    run: async (page) => {
      for (let i = 0; i < 4; i++) await zoomByWheel(page, 'out')
      for (let i = 0; i < 6; i++) {
        await wheelPan(page, 12, 50, 40)
        await page.waitForTimeout(450)
      }
      for (let i = 0; i < 4; i++) await zoomByWheel(page, 'in')
    },
  },
  // Interactions that change shared board state (focused block, block being
  // dragged, edge being drawn). The board is not moving here, so read these by
  // the blocked time and the worst frame, not by fps.
  {
    name: 'click on blocks',
    run: async (page) => {
      const handles = await visibleBlockHandles(page, 4)
      for (let round = 0; round < 3; round++)
        for (const handle of handles) {
          await page.mouse.click(handle.x, handle.y)
          await page.waitForTimeout(120)
        }
    },
  },
  {
    name: 'draw an edge across blocks',
    run: async (page) => {
      const { connector, blocks, empty } = await edgeDrawingRoute(page)
      await page.mouse.move(connector.x, connector.y)
      await page.mouse.down()
      for (let round = 0; round < 2; round++)
        for (const block of blocks) {
          await page.mouse.move(block.x, block.y, { steps: 12 })
          await page.waitForTimeout(FRAME)
        }
      // Released over the empty board: no edge is created, so the typebot
      // does not change and only the drawing itself is measured.
      await page.mouse.move(empty.x, empty.y, { steps: 12 })
      await page.mouse.up()
    },
  },
  // Experiment: nothing unmounted. Separates the cost of
  // mounting blocks as they scroll into view from the cost of moving them.
  {
    name: 'ALL MOUNTED pan (bursts with pauses)',
    allMounted: true,
    run: async (page) => {
      for (let i = 0; i < 6; i++) {
        await wheelPan(page, 12, 50, 40)
        await page.waitForTimeout(450)
      }
    },
  },
  {
    name: 'ALL MOUNTED zoom out and back',
    allMounted: true,
    run: async (page) => {
      for (let i = 0; i < 4; i++) await zoomByWheel(page, 'out')
      for (let i = 0; i < 4; i++) await zoomByWheel(page, 'in')
    },
  },
  {
    name: 'ALL MOUNTED pan at 40% zoom',
    allMounted: true,
    run: async (page) => {
      for (let i = 0; i < 3; i++) await zoomByWheel(page, 'out')
      await wheelPan(page, 120, 28, 22)
      for (let i = 0; i < 3; i++) await zoomByWheel(page, 'in')
    },
  },
  // Prototype: the same gestures, culled as today, with blocks
  // drawn by plain elements. Shows how far a cheaper block moves the numbers.
  {
    name: 'LEAN pan (bursts with pauses)',
    node: 'lean',
    run: async (page) => {
      for (let i = 0; i < 6; i++) {
        await wheelPan(page, 12, 50, 40)
        await page.waitForTimeout(450)
      }
    },
  },
  {
    name: 'LEAN zoom out and back',
    node: 'lean',
    run: async (page) => {
      for (let i = 0; i < 4; i++) await zoomByWheel(page, 'out')
      for (let i = 0; i < 4; i++) await zoomByWheel(page, 'in')
    },
  },
  {
    name: 'LEAN pan at 40% zoom',
    node: 'lean',
    run: async (page) => {
      for (let i = 0; i < 3; i++) await zoomByWheel(page, 'out')
      await wheelPan(page, 120, 28, 22)
      for (let i = 0; i < 3; i++) await zoomByWheel(page, 'in')
    },
  },
  // The same prototype written with Chakra components: the gap between the
  // two is what Chakra's runtime styling costs on its own.
  {
    name: 'CHAKRA LEAN pan (bursts with pauses)',
    node: 'lean-chakra',
    run: async (page) => {
      for (let i = 0; i < 6; i++) {
        await wheelPan(page, 12, 50, 40)
        await page.waitForTimeout(450)
      }
    },
  },
  {
    name: 'CHAKRA LEAN zoom out and back',
    node: 'lean-chakra',
    run: async (page) => {
      for (let i = 0; i < 4; i++) await zoomByWheel(page, 'out')
      for (let i = 0; i < 4; i++) await zoomByWheel(page, 'in')
    },
  },
  {
    name: 'CHAKRA LEAN pan at 40% zoom',
    node: 'lean-chakra',
    run: async (page) => {
      for (let i = 0; i < 3; i++) await zoomByWheel(page, 'out')
      await wheelPan(page, 120, 28, 22)
      for (let i = 0; i < 3; i++) await zoomByWheel(page, 'in')
    },
  },
]

const scenarios = allScenarios.filter((scenario) => only.test(scenario.name))

const formatRow = (cells: (string | number)[], widths: number[]) =>
  cells.map((cell, i) => String(cell).padEnd(widths[i])).join('  ')

for (const blocks of sizes) {
  test(`navigation frame times with ${blocks} blocks`, async ({ page }) => {
    test.setTimeout(45 * 60 * 1000)
    // A busy machine changes the result more than most code changes do: the
    // same build measured 49 fps idle and 11 fps with other work running.
    const loadAverageAtStart = os.loadavg()[0]

    if (cpuSlowdown > 1) {
      const session = await page.context().newCDPSession(page)
      await session.send('Emulation.setCPUThrottlingRate', {
        rate: cpuSlowdown,
      })
    }

    if (fixture)
      await page.addInitScript(
        ([id, typebot]) => {
          window.__boardLabFixtures = { [id as string]: typebot }
        },
        [FIXTURE_ID, fixture] as const
      )
    const typebotId = fixture ? FIXTURE_ID : undefined

    // Throwaway pass: lets the browser compile and cache the app first.
    await openLab(page, blocks, { typebotId })
    await wheelPan(page, 30, 28, 22)

    let loadMs = 0
    let domNodes = 0
    const results: Record<string, Measurement> = {}
    const allRuns: Record<string, Measurement[]> = {}
    for (const scenario of scenarios) {
      console.log(`  ${blocks} blocks: ${scenario.name}...`)
      const measurements: Measurement[] = []
      for (let run = 0; run < runs; run++) {
        // Every run starts from a fresh page, so scenarios do not affect each
        // other and all begin on the same view (start block centred, 100%).
        const startedAt = Date.now()
        await openLab(page, blocks, {
          allMounted: scenario.allMounted,
          node: scenario.node,
          typebotId,
        })
        loadMs = Date.now() - startedAt
        domNodes = await page.evaluate(
          () => document.querySelectorAll('*').length
        )
        await page.waitForTimeout(500)
        measurements.push({
          ...(await measure(page, scenario.run)),
          page: { loadMs, domNodes },
        })
      }
      allRuns[scenario.name] = measurements
      results[scenario.name] = [...measurements].sort(
        (a, b) => a.frames.fps - b.frames.fps
      )[Math.floor(measurements.length / 2)]
    }

    const report = {
      label,
      blocks,
      cpuSlowdown,
      fixture: fixturePath ? path.basename(fixturePath) : undefined,
      runsPerScenario: runs,
      machine: {
        cpus: os.cpus().length,
        loadAverageAtStart,
        loadAverageAtEnd: os.loadavg()[0],
      },
      date: new Date().toISOString(),
      url: page.url(),
      userAgent: await page.evaluate(() => navigator.userAgent),
      loadMs,
      domNodesAtLoad: domNodes,
      scenarios: results,
      allRuns,
    }
    fs.mkdirSync(reportDir, { recursive: true })
    fs.writeFileSync(
      path.join(reportDir, `${label}-${blocks}-cpu${cpuSlowdown}x.json`),
      JSON.stringify(report, null, 2)
    )

    const widths = [34, 6, 7, 7, 7, 8, 8, 9, 10]
    const lines = [
      `\n${blocks} blocks, CPU ${cpuSlowdown}x slower, median of ${runs} — load ${loadMs} ms, ${domNodes} DOM nodes`,
      `machine load average: ${loadAverageAtStart.toFixed(1)} at start, ${os
        .loadavg()[0]
        .toFixed(1)} at end (only compare runs taken under a similar load)`,
      formatRow(
        ['scenario', 'fps', 'p50', 'p95', 'max', '>33ms', '>100ms', 'LoAF', 'blocked'],
        widths
      ),
      ...Object.entries(results).map(([name, { frames }]) =>
        formatRow(
          [
            name,
            frames.fps,
            frames.frameMs.p50,
            frames.frameMs.p95,
            frames.frameMs.max,
            frames.slowFrames.over33,
            frames.slowFrames.over100,
            frames.longAnimationFrames.count,
            `${frames.longAnimationFrames.blockingMs} ms`,
          ],
          widths
        )
      ),
    ]
    console.log(lines.join('\n'))
  })
}
