import { test, expect, type Page } from '@playwright/test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { useDashboard } from '../e2e/helpers/homeassistant';

// Invented demo sites in Berlin (points.json): a fast-charging park, a car park and a busy road with all points taken.
const site = (key: string, count: number) => Array.from({ length: count }, (_, i) => `sensor.demo_${key}_${i + 1}`);
const ENTITIES = [...site('alex', 6), ...site('tempelhof', 4), ...site('potsdam', 8)];
// The dark theme's pictures end in -dark.png, the light ones (the README's default) keep their names.
const OUT = (name: string) =>
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../images',
    test.info().project.name === 'dark' ? name.replace('.png', '-dark.png') : name,
  );

const VIEW = { list: 0, tile: 1, compact: 2, badge: 3 };
let urlPath: string;

test.beforeAll(async () => {
  urlPath = await useDashboard('demo', {
    views: [
      {
        cards: [
          {
            type: 'custom:chargespot-card',
            title: 'Berlin',
            title_summary: true,
            collapsed: true,
            free_soon: true,
            entities: ENTITIES,
          },
        ],
      },
      { cards: [{ type: 'custom:chargespot-card', layout: 'tile', entities: ENTITIES }] },
      {
        cards: [
          {
            type: 'custom:chargespot-card',
            layout: 'compact',
            title: 'Berlin',
            title_summary: true,
            entities: ENTITIES,
          },
        ],
      },
      {
        badges: [
          { type: 'custom:chargespot-badge', entity: 'sensor.demo_alex_1' },
          { type: 'custom:chargespot-badge', entity: 'sensor.demo_tempelhof_1' },
        ],
        cards: [],
      },
    ],
  });
});

// A desktop with Home Assistant's sidebar: cards in its two-column dashboard, dialogs at their full width.
test.use({ viewport: { width: 1024, height: 1400 } });

async function open(page: Page, view: number) {
  await page.goto(`/${urlPath}/${view}`);
  await expect(page.locator('chargespot-card, chargespot-badge').first()).toBeVisible({ timeout: 60_000 });
  // Home Assistant fades a view in; a picture taken during it comes out pale.
  await page.waitForTimeout(1_000);
}

/** The bars wait for the history; the picture should not. */
async function withBars(page: Page) {
  await expect(page.locator('chargespot-card svg.trend rect').first()).toBeVisible({ timeout: 30_000 });
}

test('list, history and typical week', async ({ page }) => {
  await open(page, VIEW.list);
  await withBars(page);
  // The fast-charging park unfolded, the others folded to their plugs.
  await page.locator('chargespot-card .station .header').first().click();
  await expect(page.locator('chargespot-card .point')).toHaveCount(6);
  // The demo frees one point just before the pictures; without its history the picture would lack "for 1 min".
  await expect(page.locator('chargespot-card .since.fresh')).toBeVisible();
  await page.mouse.move(0, 0);
  // The chevron turns in 0.2 s.
  await page.waitForTimeout(500);
  await page.locator('chargespot-card').screenshot({ path: OUT('image.png') });

  await page.locator('chargespot-card .station .summary').first().click();
  const dialog = page.locator('chargespot-history dialog');
  await expect(dialog.locator('.lane')).toHaveCount(7);
  await page.mouse.move(0, 0);
  await dialog.screenshot({ path: OUT('image-history.png') });
  await dialog.getByRole('button', { name: '7 days' }).click();
  await expect(dialog.locator('.typical rect').first()).toBeVisible();
  await dialog.screenshot({ path: OUT('image-week.png') });
  // The stats of all of Berlin, from the title's chip: a row per site in the ranking.
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.locator('chargespot-card .card-header .summary').click();
  await dialog.getByRole('button', { name: 'Stats' }).click();
  await expect(dialog.locator('.figure')).toHaveCount(4);
  await page.mouse.move(0, 0);
  // Down to the ranking's icon legend and a little room below it: the picture stays about as tall as the others.
  const box = (await dialog.boundingBox())!;
  const ranking = (await dialog.locator('.ranking + .legend').boundingBox())!;
  await page.screenshot({
    path: OUT('image-stats.png'),
    clip: { x: box.x, y: box.y, width: box.width, height: ranking.y + ranking.height + 12 - box.y },
  });
});

test('tiles', async ({ page }) => {
  await open(page, VIEW.tile);
  await page.locator('chargespot-card').screenshot({ path: OUT('image-tile.png') });
});

test('compact list', async ({ page }) => {
  await open(page, VIEW.compact);
  await withBars(page);
  await page.locator('chargespot-card').screenshot({ path: OUT('image-compact.png') });
});

test('badges', async ({ page }) => {
  await open(page, VIEW.badge);
  const badges = page.locator('chargespot-badge');
  await expect(badges).toHaveCount(2);
  // Only the badges and a little room around them: the row they sit in spans the whole view and would leave a thin
  // strip with tiny badges in the README.
  const boxes = await Promise.all([badges.nth(0).boundingBox(), badges.nth(1).boundingBox()]);
  const [x, y] = [Math.min(...boxes.map((b) => b!.x)) - 8, Math.min(...boxes.map((b) => b!.y)) - 8];
  const right = Math.max(...boxes.map((b) => b!.x + b!.width)) + 8;
  const bottom = Math.max(...boxes.map((b) => b!.y + b!.height)) + 8;
  await page.screenshot({ path: OUT('image-badge.png'), clip: { x, y, width: right - x, height: bottom - y } });
});
