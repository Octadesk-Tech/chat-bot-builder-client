import { expect, test } from '@playwright/test'
import {
  blockLocator,
  centerOf,
  expectEdgesAnchored,
  openLab,
  panByWheel,
  savedTypebot,
} from './helpers'

const sidebarCard = (page: import('@playwright/test').Page, label: string) =>
  page.getByText(label, { exact: true }).first()

test.describe('Board steps', () => {
  test.beforeEach(async ({ page }) => {
    await openLab(page, 12)
  })

  test('clicking a step opens its settings and Escape closes them', async ({
    page,
  }) => {
    const step = blockLocator(page, 1).getByTestId('step').first()

    await step.click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('Envie uma mensagem de texto')

    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  })

  test('dropping a sidebar card on the canvas creates a block', async ({
    page,
  }) => {
    const card = await centerOf(sidebarCard(page, 'Pergunte o email'))
    const drop = { x: 760, y: 800 }

    await page.mouse.move(card.x, card.y)
    await page.mouse.down()
    await page.mouse.move(card.x + 80, card.y + 40, { steps: 5 })
    await page.mouse.move(drop.x, drop.y, { steps: 12 })
    await page.mouse.up()

    const typebot = await savedTypebot(page)
    expect(typebot.blocks).toHaveLength(13)
    const created = typebot.blocks[12]
    expect(created.steps).toHaveLength(1)
    expect(created.steps[0].type).toBe('email input')
    // The new block lands under the pointer.
    const box = await page.locator(`#block-node-${created.id}`).boundingBox()
    expect(box).not.toBeNull()
    expect(drop.x).toBeGreaterThanOrEqual(box!.x - 5)
    expect(drop.x).toBeLessThanOrEqual(box!.x + box!.width + 5)
    expect(Math.abs(box!.y - drop.y)).toBeLessThanOrEqual(120)
  })

  test('dropping a sidebar card on a block adds a step to it', async ({
    page,
  }) => {
    // Block 6 has a single text step, which is also the source of an edge.
    await panByWheel(page, 0, 500)
    const before = await savedTypebot(page)
    expect(before.blocks[6].steps).toHaveLength(1)

    const card = await centerOf(sidebarCard(page, 'Pergunte o nome'))
    const block = await blockLocator(page, 6).boundingBox()
    // Just below the title, above the existing step.
    const drop = { x: block!.x + block!.width / 2, y: block!.y + 52 }

    await page.mouse.move(card.x, card.y)
    await page.mouse.down()
    await page.mouse.move(card.x + 80, card.y + 40, { steps: 5 })
    await page.mouse.move(drop.x, drop.y, { steps: 15 })
    await page.mouse.move(drop.x + 2, drop.y + 2, { steps: 3 })
    await page.mouse.up()

    await expect(blockLocator(page, 6).getByTestId('step')).toHaveCount(2)
    const after = await savedTypebot(page)
    expect(after.blocks).toHaveLength(12)
    expect(after.blocks[6].steps.map((s) => s.type)).toEqual([
      'name input',
      'text',
    ])
  })

  test('an edge stays on its connector when a step is added above it', async ({
    page,
  }) => {
    await panByWheel(page, 0, 500)
    const card = await centerOf(sidebarCard(page, 'Pergunte o nome'))
    const block = await blockLocator(page, 6).boundingBox()
    const drop = { x: block!.x + block!.width / 2, y: block!.y + 52 }

    await page.mouse.move(card.x, card.y)
    await page.mouse.down()
    await page.mouse.move(card.x + 80, card.y + 40, { steps: 5 })
    await page.mouse.move(drop.x, drop.y, { steps: 15 })
    await page.mouse.move(drop.x + 2, drop.y + 2, { steps: 3 })
    await page.mouse.up()
    await expect(blockLocator(page, 6).getByTestId('step')).toHaveCount(2)

    await expectEdgesAnchored(page)
  })

  test('the step context menu duplicates and deletes a step', async ({
    page,
  }) => {
    const steps = blockLocator(page, 1).getByTestId('step')
    await expect(steps).toHaveCount(3)

    await steps.first().click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Duplicar' }).click()
    await expect(steps).toHaveCount(4)
    expect(
      (await savedTypebot(page)).blocks[1].steps.map((s) => s.type)
    ).toEqual(['text', 'text', 'text', 'choice input'])

    await steps.first().click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Deletar' }).click()
    await expect(steps).toHaveCount(3)
    expect(
      (await savedTypebot(page)).blocks[1].steps.map((s) => s.type)
    ).toEqual(['text', 'text', 'choice input'])
    await expectEdgesAnchored(page)
  })

  test('the start step cannot be opened or removed', async ({ page }) => {
    const start = blockLocator(page, 0).getByTestId('step')
    const center = await centerOf(start)

    await page.mouse.click(center.x, center.y)
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await page.mouse.click(center.x, center.y, { button: 'right' })
    await expect(page.getByRole('menuitem', { name: 'Deletar' })).toHaveCount(0)
  })
})
