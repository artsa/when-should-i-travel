import { expect, test } from '@playwright/test';

test.describe('Milloin liikkeelle — WebKit Apple Device Smoke Suite', () => {
  test('plans a Finnish route, respects earliest/latest time bounds, and offers main-road substitute', async ({
    page,
  }) => {
    await page.goto('/');

    // Renders Finnish name "Milloin liikkeelle"
    await expect(page.getByRole('heading', { name: 'Milloin liikkeelle' })).toBeVisible();

    // Enter local winter preview mode
    await page.getByRole('button', { name: /paikallisessa talvitestitilassa/i }).click();

    // Verify earliest start & latest arrival controls
    await expect(page.getByLabel(/Aikaisin lähtö/i)).toHaveValue('07:00');
    await expect(page.getByLabel(/Viimeisin perilläolo/i)).toHaveValue('23:00');

    // Trigger small-road Sysmä scenario
    await page.getByRole('button', { name: /^Mökki \/ Sysmä/i }).click();

    // Missing small-road telemetry notice should appear
    await expect(page.getByText(/Pienemmillä teillä puuttuu kelitietoa/i)).toBeVisible();

    // Open route details and request main-road substitute
    await page
      .getByRole('button', { name: /Näytä reitin tiedot/i })
      .first()
      .click();
    await page.getByRole('button', { name: /Hae korvaava päätiereitti kelitiedoilla/i }).click();

    await expect(page.getByText(/Korvaava päätiereitti/i).first()).toBeVisible();
  });
});
