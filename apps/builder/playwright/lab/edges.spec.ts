import { expect, test } from '@playwright/test'
import {
  blockLocator,
  centerOf,
  drawnEdges,
  expectEdgesAnchored,
  openLab,
  panByWheel,
  pointOnEdge,
  readViewport,
  savedTypebot,
} from './helpers'

const SELECTED_STROKE = '#1a5fff'

test.describe('Board edges', () => {
  test.beforeEach(async ({ page }) => {
    await openLab(page, 12)
  })

  test('every saved edge is drawn when its blocks are on screen', async ({
    page,
  }) => {
    const typebot = await savedTypebot(page)
    const rendered = await page
      .getByTestId('block')
      .evaluateAll((blocks) => blocks.map((b) => b.id.replace('block-node-', '')))
    const expected = typebot.edges.filter(
      (e) => rendered.includes(e.from.blockId) || rendered.includes(e.to.blockId)
    )

    expect((await drawnEdges(page)).length).toBe(expected.length)
    await expectEdgesAnchored(page)
  })

  test('dragging from a step connector to a block creates an edge', async ({
    page,
  }) => {
    // Block 11 is the last one: its final step has no outgoing edge yet.
    await panByWheel(page, 0, 1400)
    const before = await savedTypebot(page)
    const source = before.blocks[11]
    const lastStep = source.steps[source.steps.length - 1]
    expect(lastStep.outgoingEdgeId).toBeUndefined()
    expect(source.hasConnection).toBe(false)

    const connector = await centerOf(
      blockLocator(page, 11).getByTestId('step').last().getByTestId('endpoint')
    )
    const target = await centerOf(blockLocator(page, 10))
    await page.mouse.move(connector.x, connector.y)
    await page.mouse.down()
    await page.mouse.move(connector.x + 30, connector.y - 30, { steps: 4 })
    await page.mouse.move(target.x, target.y, { steps: 15 })
    await page.mouse.up()

    const after = await savedTypebot(page)
    expect(after.edges).toHaveLength(before.edges.length + 1)
    const created = after.edges[after.edges.length - 1]
    expect(created.from).toMatchObject({
      blockId: 'lab-block-11',
      stepId: lastStep.id,
    })
    expect(created.to.blockId).toBe('lab-block-10')
    const savedStep = after.blocks[11].steps[source.steps.length - 1]
    expect(savedStep.outgoingEdgeId).toBe(created.id)
    expect(after.blocks[11].hasConnection).toBe(true)
    await expectEdgesAnchored(page)
  })

  test('releasing a new edge over the canvas creates nothing', async ({
    page,
  }) => {
    await panByWheel(page, 0, 1400)
    const before = await savedTypebot(page)

    const connector = await centerOf(
      blockLocator(page, 11).getByTestId('step').last().getByTestId('endpoint')
    )
    // Up from the connector there is only empty canvas. Stay clear of the
    // 50 px band along the window border, which pans the board (next test).
    const canvas = { x: connector.x + 24, y: connector.y - 500 }
    expect(
      await page.evaluate(
        ({ x, y }) =>
          !!document.elementFromPoint(x, y)?.closest('[data-testid="block"]'),
        canvas
      )
    ).toBe(false)
    await page.mouse.move(connector.x, connector.y)
    await page.mouse.down()
    await page.mouse.move(canvas.x, canvas.y, { steps: 10 })
    // While dragging, a provisional edge follows the pointer.
    await expect(page.locator(`svg path[stroke="${SELECTED_STROKE}"]`)).toHaveCount(1)
    await page.mouse.up()

    const after = await savedTypebot(page)
    expect(
      after.edges.filter((e) => !before.edges.some((b) => b.id === e.id))
    ).toEqual([])
    expect(after.edges).toHaveLength(before.edges.length)
  })

  test('holding a new edge near the window border pans the board', async ({
    page,
  }) => {
    await panByWheel(page, 0, 1400)
    const before = await readViewport(page)
    const connector = await centerOf(
      blockLocator(page, 11).getByTestId('step').last().getByTestId('endpoint')
    )

    await page.mouse.move(connector.x, connector.y)
    await page.mouse.down()
    await page.mouse.move(1385, connector.y - 200, { steps: 10 })

    // The board scrolls towards the border for as long as the pointer stays.
    await expect
      .poll(async () => (await readViewport(page)).x)
      .toBeLessThan(before.x - 100)
    await page.mouse.up()
  })

  test('clicking an edge highlights it', async ({ page }) => {
    const point = await pointOnEdge(page, 0)

    await page.mouse.click(point.x, point.y)

    await expect
      .poll(async () =>
        (await drawnEdges(page)).filter((e) => e.stroke === SELECTED_STROKE)
          .length
      )
      .toBe(1)
  })

  test('the edge context menu deletes the edge', async ({ page }) => {
    const before = await savedTypebot(page)
    const drawnBefore = (await drawnEdges(page)).length
    const point = await pointOnEdge(page, 0)

    await page.mouse.click(point.x, point.y, { button: 'right' })
    await page.getByRole('menuitem', { name: 'Deletar' }).click()

    await expect
      .poll(async () => (await drawnEdges(page)).length)
      .toBe(drawnBefore - 1)
    const after = await savedTypebot(page)
    expect(after.edges).toHaveLength(before.edges.length - 1)
    const removed = before.edges.find(
      (e) => !after.edges.some((kept) => kept.id === e.id)
    )
    // The step or item that owned the edge no longer points to it.
    const owners = after.blocks
      .flatMap((b) => b.steps)
      .flatMap((s) => [s, ...((s as { items?: unknown[] }).items ?? [])])
    expect(
      owners.some(
        (o) => (o as { outgoingEdgeId?: string }).outgoingEdgeId === removed!.id
      )
    ).toBe(false)
  })
})
