import { expect, test } from '@playwright/test'
import { labRequests, openLab } from './helpers'

test('the editor renders a synthetic typebot with no backend', async ({
  page,
}) => {
  const { pageErrors } = await openLab(page, 30)

  await expect(page.getByTestId('block').first()).toContainText('Início')
  expect(await page.getByTestId('edge').count()).toBeGreaterThan(0)

  const requests = await labRequests(page)
  expect(requests.some((r) => r.path.startsWith('builder/lab-30'))).toBe(true)
  // Every request must hit an explicit route of the stub: an unmatched one
  // means the editor started calling something the lab does not know about.
  expect(requests.filter((r) => !r.matched)).toEqual([])
  expect(pageErrors).toEqual([])
})
