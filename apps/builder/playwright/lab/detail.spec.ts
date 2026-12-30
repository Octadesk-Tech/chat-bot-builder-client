import { expect, test } from '@playwright/test'
import {
  blockLocator,
  openLab,
  panByWheel,
  readViewport,
  zoomByWheel,
} from './helpers'

/**
 * How much of a large board is drawn at each zoom level and position.
 *
 * Up to phase 4 of the performance work, blocks were drawn as a skeleton
 * (title and step icons only) below 50% zoom. Full detail became cheap enough
 * to keep at every zoom level, which is what the first test now holds.
 */
test.describe('Board level of detail (60 blocks)', () => {
  test.beforeEach(async ({ page }) => {
    await openLab(page, 60)
  })

  test('zoomed out below 50%, blocks keep their steps', async ({ page }) => {
    await expect(page.getByTestId('step').first()).toBeVisible()

    await zoomByWheel(page, 'out')
    await zoomByWheel(page, 'out')
    await zoomByWheel(page, 'out')
    expect((await readViewport(page)).scale).toBeCloseTo(0.4, 2)

    await expect(blockLocator(page, 1)).toBeVisible()
    await expect(blockLocator(page, 1)).toContainText('Bloco 1')
    await expect(blockLocator(page, 1).getByTestId('step').first()).toBeVisible()

    // One more step out, to the smallest zoom reachable by wheel here.
    await zoomByWheel(page, 'out')
    expect((await readViewport(page)).scale).toBeCloseTo(0.2, 2)
    await expect(blockLocator(page, 1).getByTestId('step').first()).toBeVisible()
  })

  test('zooming back in restores full detail', async ({ page }) => {
    await zoomByWheel(page, 'out')
    await zoomByWheel(page, 'out')
    await zoomByWheel(page, 'out')
    await zoomByWheel(page, 'in')
    await zoomByWheel(page, 'in')
    await zoomByWheel(page, 'in')

    expect((await readViewport(page)).scale).toBeCloseTo(1, 2)
    await expect(blockLocator(page, 1).getByTestId('step').first()).toBeVisible()
    await expect(blockLocator(page, 1)).toContainText('Bloco 1')
  })

  test('blocks far from the viewport show up when panned into view', async ({
    page,
  }) => {
    // Block 50 opens the last row, 3900 px below the start block.
    await expect(blockLocator(page, 50)).not.toBeInViewport()

    for (let i = 0; i < 5; i++) await panByWheel(page, 0, 788)

    await expect(blockLocator(page, 50)).toBeInViewport()
    await expect(blockLocator(page, 50)).toContainText('Bloco 50')
    await expect(
      blockLocator(page, 50).getByTestId('step').first()
    ).toBeInViewport()
    // ...and the start block is no longer on screen.
    await expect(blockLocator(page, 0)).not.toBeInViewport()
  })
})
