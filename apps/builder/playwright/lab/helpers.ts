import { expect, Locator, Page } from '@playwright/test'
import type { Typebot } from 'models'
import type { BoardLab } from '../../lab'

/**
 * Helpers for the board lab suite.
 *
 * The specs assert on what the user sees (positions on screen, visibility) and
 * on what would be persisted (the payload of the save request), never on how
 * the board is implemented. That is what lets them survive the refactor.
 */

/** Longest debounce in the board today: block coordinates are committed to the
 * typebot 500 ms after the last move. */
const COMMIT_DELAY = 700
/** Viewport changes reach the rest of the board 200 ms after the last one,
 * plus the 100 ms CSS transition. */
const VIEWPORT_DELAY = 450

export type Viewport = { x: number; y: number; scale: number }
export type Point = { x: number; y: number }

export const blockLocator = (page: Page, index: number) =>
  page.locator(`#block-node-lab-block-${index}`)

export const openLab = async (
  page: Page,
  blocks: number,
  /**
   * Lab-only switches: `allMounted` keeps every block mounted, on screen or
   * not, and `node` draws blocks with one of the lean prototypes. `typebotId`
   * opens a recorded typebot (see `__boardLabFixtures` in lab/network.ts)
   * instead of the synthetic one.
   */
  options: {
    allMounted?: boolean
    node?: 'lean' | 'lean-chakra'
    typebotId?: string
  } = {}
) => {
  const pageErrors: Error[] = []
  page.on('pageerror', (error) => pageErrors.push(error))

  const switches = [
    options.allMounted ? 'cull=off' : '',
    options.node ? `node=${options.node}` : '',
    // Extra lab switches for an experiment, e.g. BOARD_LAB_QUERY=batch=8.
    process.env.BOARD_LAB_QUERY ?? '',
  ].filter(Boolean)

  await page.goto(
    `/typebots/${options.typebotId ?? `lab-${blocks}`}/edit${
      switches.length ? `?${switches.join('&')}` : ''
    }`
  )
  await expect(page.getByTestId('block').first()).toBeVisible({
    timeout: 60 * 1000,
  })
  if (options.allMounted)
    await expect(page.getByTestId('block')).toHaveCount(blocks, {
      timeout: 120 * 1000,
    })
  // The board centers on the start block 300 ms after mounting.
  await expect
    .poll(async () => (await readViewport(page)).x, { timeout: 10 * 1000 })
    .not.toBe(400)
  await settleViewport(page)

  return { pageErrors }
}

export const labRequests = (page: Page) =>
  page.evaluate(() => (window.__boardLab as BoardLab).requests)

export const settleViewport = (page: Page) =>
  page.waitForTimeout(VIEWPORT_DELAY)

export const settleCommit = (page: Page) => page.waitForTimeout(COMMIT_DELAY)

export const readViewport = (page: Page): Promise<Viewport> =>
  page.evaluate(() => {
    const transform = (document.getElementById('graph-content') as HTMLElement)
      .style.transform
    const match =
      /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)\s*scale\((-?[\d.]+)\)/.exec(
        transform
      )
    if (!match) throw new Error(`Unexpected board transform: "${transform}"`)
    return { x: Number(match[1]), y: Number(match[2]), scale: Number(match[3]) }
  })

/** Board coordinates of a block, as currently drawn. */
export const readBlockCoordinates = (page: Page, index: number): Promise<Point> =>
  blockLocator(page, index).evaluate((element) => {
    const match = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(
      (element as HTMLElement).style.transform
    )
    if (!match) throw new Error('Block has no translate transform')
    return { x: Number(match[1]), y: Number(match[2]) }
  })

/**
 * The typebot exactly as the editor would persist it right now.
 *
 * This triggers a real save, and the editor then syncs with the response,
 * which can drop the redo history. Do not call it between an undo and a redo.
 */
export const savedTypebot = async (page: Page): Promise<Typebot> => {
  const saveCount = () =>
    page.evaluate(
      () =>
        (window.__boardLab as BoardLab).requests.filter(
          (r) => r.method === 'put' && r.api === 'mainBff'
        ).length
    )
  const before = await saveCount()
  await page.evaluate(() =>
    window.postMessage(
      { name: 'saveClick', personaName: 'Lab', personaThumbUrl: '' },
      '*'
    )
  )
  await expect.poll(saveCount).toBeGreaterThan(before)
  return page.evaluate(() => {
    const saves = (window.__boardLab as BoardLab).requests.filter(
      (r) => r.method === 'put' && r.api === 'mainBff'
    )
    return (saves[saves.length - 1].body as { bot: Typebot }).bot
  })
}

export const panByWheel = async (page: Page, deltaX: number, deltaY: number) => {
  await page.mouse.move(700, 960)
  await page.mouse.wheel(deltaX, deltaY)
  await settleViewport(page)
}

/** One zoom step with the pointer at `at` (ctrl + wheel, as a trackpad pinch). */
export const zoomByWheel = async (
  page: Page,
  direction: 'in' | 'out',
  at: Point = { x: 700, y: 500 }
) => {
  await page.mouse.move(at.x, at.y)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, direction === 'out' ? 100 : -100)
  await page.keyboard.up('Control')
  await settleViewport(page)
}

export const dragMouse = async (page: Page, from: Point, to: Point) => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 4, from.y + 4, { steps: 2 })
  await page.mouse.move(to.x, to.y, { steps: 12 })
  await page.mouse.up()
}

/** A point on the block's own padding: grabbing it drags the block without
 * hitting the title editor or a step. */
export const blockHandle = async (page: Page, index: number): Promise<Point> => {
  const box = await blockLocator(page, index).boundingBox()
  if (!box) throw new Error(`Block ${index} is not rendered`)
  return { x: box.x + 6, y: box.y + 6 }
}

/** Centre of an element, which must be inside the window: the mouse cannot
 * reach anything outside it, and the test would pass or fail by accident. */
export const centerOf = async (locator: Locator): Promise<Point> => {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Element is not rendered')
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const size = locator.page().viewportSize()
  if (
    size &&
    (point.x < 0 || point.y < 0 || point.x > size.width || point.y > size.height)
  )
    throw new Error(
      `Element centre (${point.x}, ${point.y}) is outside the window; pan first`
    )
  return point
}

type DrawnEdge = { start: Point; end: Point; d: string; stroke: string | null }

/** Every edge currently drawn, with its end points in screen pixels. */
export const drawnEdges = (page: Page): Promise<DrawnEdge[]> =>
  page.evaluate(() =>
    Array.from(
      document.querySelectorAll<SVGPathElement>('[data-testid="edge"]')
    )
      .filter((path) => (path.getAttribute('d') ?? '') !== '')
      .map((path) => {
        const matrix = path.getScreenCTM() as DOMMatrix
        const toScreen = (length: number) => {
          const point = path.getPointAtLength(length).matrixTransform(matrix)
          return { x: point.x, y: point.y }
        }
        return {
          start: toScreen(0),
          end: toScreen(path.getTotalLength()),
          d: path.getAttribute('d') ?? '',
          stroke: path.getAttribute('stroke'),
        }
      })
  )

/**
 * The invariant users notice when it breaks: an edge leaves from the connector
 * of its source step and arrives at its target block.
 *
 * Checked for every saved edge whose source is a plain step (no item) and
 * whose two blocks are drawn in full detail.
 */
export const expectEdgesAnchored = async (page: Page) => {
  const typebot = await savedTypebot(page)
  const candidates = typebot.edges
    .filter((edge) => !edge.from.itemId)
    .map((edge) => ({
      from: edge.from.blockId,
      to: edge.to.blockId,
      stepIndex:
        typebot.blocks
          .find((block) => block.id === edge.from.blockId)
          ?.steps.findIndex((step) => step.id === edge.from.stepId) ?? -1,
    }))

  // Retried for a moment: a frame in the middle of a transition can look
  // detached. A real detachment stays.
  await expect(async () => {
    const { checked, detached } = await measureAnchoring(page, candidates)
    expect(detached, 'edges detached from their connector').toEqual([])
    expect(checked, 'at least one edge should be verifiable').toBeGreaterThan(0)
  }).toPass({ timeout: 5000 })
}

type AnchorCandidate = { from: string; to: string; stepIndex: number }

/** One round trip: every position is read in the same frame. */
const measureAnchoring = (page: Page, candidates: AnchorCandidate[]) =>
  page.evaluate((candidates) => {
    const board = document.getElementById('graph-content') as HTMLElement
    const scale = Number(/scale\((-?[\d.]+)\)/.exec(board.style.transform)?.[1])
    // The path starts 14 px below the top of the 32 px connector (2 px off
    // its centre) and ends on the block border; allow for that and rounding.
    const tolerance = 6 * scale + 2
    const edges = Array.from(
      document.querySelectorAll<SVGPathElement>('[data-testid="edge"]')
    )
      .filter((path) => (path.getAttribute('d') ?? '') !== '')
      .map((path) => {
        const matrix = path.getScreenCTM() as DOMMatrix
        return {
          start: path.getPointAtLength(0).matrixTransform(matrix),
          end: path
            .getPointAtLength(path.getTotalLength())
            .matrixTransform(matrix),
        }
      })
    const within = (value: number, min: number, max: number) =>
      value >= min - tolerance && value <= max + tolerance
    const describe = (rect: DOMRect) =>
      [rect.x, rect.y, rect.width, rect.height].map(Math.round).join(',')

    let checked = 0
    const detached: string[] = []
    for (const { from, to, stepIndex } of candidates) {
      const source = document.getElementById(`block-node-${from}`)
      const target = document.getElementById(`block-node-${to}`)
      const step = source?.querySelectorAll('[data-testid="step"]')[stepIndex]
      const connectors = step?.querySelectorAll('[data-testid="endpoint"]')
      // Only edges whose two blocks are drawn in full detail can be checked.
      if (!source || !target || !connectors || connectors.length !== 1) continue

      const connector = connectors[0].getBoundingClientRect()
      const connectorY = connector.y + connector.height / 2
      const sourceBox = source.getBoundingClientRect()
      const targetBox = target.getBoundingClientRect()
      const anchored = edges.some(
        ({ start, end }) =>
          Math.abs(start.y - connectorY) <= tolerance &&
          within(start.x, sourceBox.left, sourceBox.right) &&
          within(end.x, targetBox.left, targetBox.right) &&
          within(end.y, targetBox.top, targetBox.bottom)
      )
      checked += 1
      if (!anchored)
        detached.push(
          `${from} -> ${to}: connector y ${Math.round(connectorY)}, ` +
            `source ${describe(sourceBox)}, target ${describe(targetBox)}, ` +
            `scale ${scale}, drawn starts ${edges
              .map(({ start }) => `${Math.round(start.x)},${Math.round(start.y)}`)
              .join(' ')}`
        )
    }
    return { checked, detached }
  }, candidates)

/** A screen point on a drawn edge that is not covered by a block. */
export const pointOnEdge = (page: Page, edgeIndex: number): Promise<Point> =>
  page.evaluate((index) => {
    const path = document.querySelectorAll<SVGPathElement>(
      '[data-testid="clickable-edge"]'
    )[index]
    if (!path) throw new Error(`No edge at index ${index}`)
    const matrix = path.getScreenCTM() as DOMMatrix
    const total = path.getTotalLength()
    for (const ratio of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
      const point = path.getPointAtLength(total * ratio).matrixTransform(matrix)
      if (document.elementFromPoint(point.x, point.y) === path)
        return { x: point.x, y: point.y }
    }
    throw new Error(`Edge ${index} is fully covered`)
  }, edgeIndex)
