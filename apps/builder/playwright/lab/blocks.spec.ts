import { expect, test } from '@playwright/test'
import {
  blockHandle,
  blockLocator,
  dragMouse,
  drawnEdges,
  expectEdgesAnchored,
  openLab,
  readBlockCoordinates,
  savedTypebot,
  settleCommit,
  zoomByWheel,
} from './helpers'

test.describe('Board blocks', () => {
  test.beforeEach(async ({ page }) => {
    await openLab(page, 12)
  })

  test('dragging a block moves it and persists the new position', async ({
    page,
  }) => {
    const before = await readBlockCoordinates(page, 1)
    const handle = await blockHandle(page, 1)

    await dragMouse(page, handle, { x: handle.x + 150, y: handle.y + 100 })

    const after = await readBlockCoordinates(page, 1)
    expect(Math.abs(after.x - (before.x + 150))).toBeLessThanOrEqual(2)
    expect(Math.abs(after.y - (before.y + 100))).toBeLessThanOrEqual(2)

    await settleCommit(page)
    const saved = (await savedTypebot(page)).blocks[1].graphCoordinates
    expect(saved.x).toBeCloseTo(after.x, 0)
    expect(saved.y).toBeCloseTo(after.y, 0)
  })

  test('at 60% zoom the block still follows the pointer', async ({ page }) => {
    await zoomByWheel(page, 'out')
    await zoomByWheel(page, 'out')

    const before = await readBlockCoordinates(page, 1)
    const handle = await blockHandle(page, 1)
    const boxBefore = await blockLocator(page, 1).boundingBox()

    await dragMouse(page, handle, { x: handle.x + 120, y: handle.y + 60 })

    // On screen the block moves exactly as far as the pointer...
    const boxAfter = await blockLocator(page, 1).boundingBox()
    expect(Math.abs(boxAfter!.x - (boxBefore!.x + 120))).toBeLessThanOrEqual(3)
    expect(Math.abs(boxAfter!.y - (boxBefore!.y + 60))).toBeLessThanOrEqual(3)
    // ...which in board coordinates is that distance divided by the zoom.
    const after = await readBlockCoordinates(page, 1)
    expect(Math.abs(after.x - (before.x + 200))).toBeLessThanOrEqual(4)
    expect(Math.abs(after.y - (before.y + 100))).toBeLessThanOrEqual(4)
  })

  test('edges follow a dragged block', async ({ page }) => {
    const before = await drawnEdges(page)
    const handle = await blockHandle(page, 1)

    await dragMouse(page, handle, { x: handle.x + 60, y: handle.y + 220 })
    await settleCommit(page)

    const after = await drawnEdges(page)
    expect(after.map((e) => e.d)).not.toEqual(before.map((e) => e.d))
    await expectEdgesAnchored(page)
  })

  test('a block can be renamed from its title', async ({ page }) => {
    const block = blockLocator(page, 1)

    await block.getByText('Bloco 1', { exact: true }).click()
    await block.locator('input:not([hidden])').first().fill('Triagem inicial')
    await page.keyboard.press('Enter')

    await expect(block.getByText('Triagem inicial')).toBeVisible()
    expect((await savedTypebot(page)).blocks[1].title).toBe('Triagem inicial')
  })

  test('the context menu duplicates a block', async ({ page }) => {
    const handle = await blockHandle(page, 1)

    await page.mouse.click(handle.x, handle.y, { button: 'right' })
    await page.getByRole('menuitem', { name: 'Duplicar' }).click()

    const typebot = await savedTypebot(page)
    expect(typebot.blocks).toHaveLength(13)
    const original = typebot.blocks[1]
    const copy = typebot.blocks.find(
      (b) =>
        b.id !== original.id &&
        b.graphCoordinates.x === original.graphCoordinates.x + 200 &&
        b.graphCoordinates.y === original.graphCoordinates.y + 100
    )
    expect(copy, 'the copy is placed next to the original').toBeDefined()
    expect(copy!.steps.map((s) => s.type)).toEqual(
      original.steps.map((s) => s.type)
    )
  })

  test('the context menu deletes a block and its edges', async ({ page }) => {
    const before = await savedTypebot(page)
    const touching = before.edges.filter(
      (e) => e.from.blockId === 'lab-block-1' || e.to.blockId === 'lab-block-1'
    )
    expect(touching.length).toBeGreaterThan(0)
    const handle = await blockHandle(page, 1)

    await page.mouse.click(handle.x, handle.y, { button: 'right' })
    await page.getByRole('menuitem', { name: 'Deletar' }).click()

    await expect(blockLocator(page, 1)).toHaveCount(0)
    const after = await savedTypebot(page)
    expect(after.blocks.map((b) => b.id)).not.toContain('lab-block-1')
    expect(after.edges).toHaveLength(before.edges.length - touching.length)
  })

  test('the start block has no context menu', async ({ page }) => {
    const handle = await blockHandle(page, 0)

    await page.mouse.click(handle.x, handle.y, { button: 'right' })

    await expect(page.getByRole('menuitem', { name: 'Deletar' })).toHaveCount(0)
  })

  test('clicking a block shows its toolbar, which can delete it', async ({
    page,
  }) => {
    const handle = await blockHandle(page, 1)

    await page.mouse.click(handle.x, handle.y)
    await expect(page.getByLabel('Duplicate group')).toBeVisible()
    await page.getByLabel('Delete', { exact: true }).click()

    await expect(blockLocator(page, 1)).toHaveCount(0)
    expect((await savedTypebot(page)).blocks).toHaveLength(11)
  })

  test('undo restores a deleted block and its edges', async ({ page }) => {
    const before = await savedTypebot(page)
    const handle = await blockHandle(page, 1)
    await page.mouse.click(handle.x, handle.y, { button: 'right' })
    await page.getByRole('menuitem', { name: 'Deletar' }).click()
    await expect(blockLocator(page, 1)).toHaveCount(0)

    await page.getByLabel('Undo').click()

    await expect(blockLocator(page, 1)).toBeVisible()
    await expect(blockLocator(page, 1)).toContainText('Bloco 1')
    const after = await savedTypebot(page)
    expect(after.blocks.map((b) => b.id)).toEqual(before.blocks.map((b) => b.id))
    expect(after.edges.map((e) => e.id).sort()).toEqual(
      before.edges.map((e) => e.id).sort()
    )
  })

  // Known bug, not caused by the test: in roughly 3 out of 10 attempts the
  // redo is consumed (the button goes disabled) but the typebot goes back to
  // the state with the block, as if redo had never happened. It does not
  // depend on how long one waits after the undo. Enable once fixed.
  test.fixme('redo reapplies an undone deletion', async ({ page }) => {
    const handle = await blockHandle(page, 1)
    await page.mouse.click(handle.x, handle.y, { button: 'right' })
    await page.getByRole('menuitem', { name: 'Deletar' }).click()
    await expect(blockLocator(page, 1)).toHaveCount(0)
    await page.getByLabel('Undo').click()
    await expect(blockLocator(page, 1)).toBeVisible()

    await page.getByLabel('Redo').click()

    await expect(blockLocator(page, 1)).toHaveCount(0)
    expect((await savedTypebot(page)).blocks).toHaveLength(11)
  })
})
