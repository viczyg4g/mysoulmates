import { expect, test } from '@playwright/test';
import { resetUnlocks } from './global-setup';
import {
  CHECKING_TEXT,
  cardNames,
  connectionUsed,
  hasSpinner,
  openDashboard,
  signIn,
  stableCardNames,
} from './helpers';

const HEADER_NAME = 'Amara Test';
const PLAN = 'Starter Flame';

/** Scrolls to `target`, clamped to the page, and returns where it landed. */
async function scrollTo(page: import('@playwright/test').Page, target: number) {
  return page.evaluate((y) => {
    const max = Math.max(document.documentElement.scrollHeight - window.innerHeight, 0);
    const next = Math.min(y, max);
    window.scrollTo({ top: next, left: 0, behavior: 'instant' as ScrollBehavior });
    return next;
  }, target);
}

async function scrollY(page: import('@playwright/test').Page) {
  return page.evaluate(() => window.scrollY);
}

test.describe('member navigation', () => {
  test('1. bell → Interests → BACK returns to the same dashboard', async ({ page }) => {
    await openDashboard(page);
    const names = await stableCardNames(page);
    const landed = await scrollTo(page, 900);
    expect(landed).toBeGreaterThan(200);
    await page.waitForTimeout(250);

    await page.getByRole('button', { name: /^Notifications/ }).dispatchEvent('click');
    await page.getByRole('button', { name: 'Open Interests' }).dispatchEvent('click');
    await expect(page).toHaveURL(/\/interests/);
    await expect(page.getByRole('heading', { name: 'Interests' })).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard/);

    await expect(page.getByTestId('header-name')).toHaveText(HEADER_NAME);
    await expect(page.getByTestId('header-plan')).toHaveText(PLAN);
    await expect(page.getByText(CHECKING_TEXT)).toHaveCount(0);
    expect(await hasSpinner(page)).toBe(false);
    await expect(page.getByTestId('discover-grid')).toBeVisible();
    expect(await cardNames(page)).toEqual(names);
    expect(Math.abs((await scrollY(page)) - landed)).toBeLessThan(60);
  });

  test('2. a profile opens instantly and BACK restores place and filter', async ({ page }) => {
    await openDashboard(page);
    const landed = await scrollTo(page, 700);
    await page.waitForTimeout(200);

    const firstCard = page.getByTestId('discover-grid').first().locator('button').first();
    const firstName = (await cardNames(page))[0];
    await firstCard.dispatchEvent('click');
    await expect(page).toHaveURL(/\/mates\//);

    // The name is painted from the tapped card, not after a round trip.
    const started = Date.now();
    await page.getByTestId('mate-name').waitFor({ state: 'visible', timeout: 2000 });
    expect(Date.now() - started).toBeLessThan(2000);
    await expect(page.getByTestId('mate-name')).toContainText(firstName.split(' ')[0]);

    // The header never falls back to "Your account · Member".
    await expect(page.getByTestId('header-name')).toHaveText(HEADER_NAME);
    await expect(page.getByTestId('header-plan')).toHaveText(PLAN);
    await expect(page.getByText(/Your account|Checking plan/)).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByTestId('discover-grid')).toBeVisible();
    expect(Math.abs((await scrollY(page)) - landed)).toBeLessThan(60);
    await expect(page.locator('#feed-location')).toHaveValue('Lagos');
  });

  test('3. switching location survives opening a profile and coming back', async ({ page }) => {
    await openDashboard(page);
    const homeNames = await stableCardNames(page);
    const abiaFeed = page.waitForResponse(
      (res) => res.url().includes('/rpc/mate_feed') && (res.request().postData() || '').includes('Abia')
    );
    await page.locator('#feed-location').selectOption('Abia');
    await abiaFeed;
    await expect(page).toHaveURL(/location=Abia/);
    await expect(page.getByRole('heading', { name: 'This week in Abia' })).toBeVisible();

    // The heading switches with the URL, the cards only after the new feed
    // lands — record them once they are the Abia grid, not the previous one.
    await expect
      .poll(async () => (await cardNames(page))[0], { timeout: 15_000 })
      .not.toBe(homeNames[0]);

    const before = await stableCardNames(page);
    expect(before.length).toBeGreaterThan(0);
    await page.getByTestId('discover-grid').first().locator('button').first().click();
    await expect(page).toHaveURL(/\/mates\//);
    await page.goBack();

    await expect(page).toHaveURL(/location=Abia/);
    await expect(page.locator('#feed-location')).toHaveValue('Abia');
    await expect(page.getByTestId('discover-grid')).toBeVisible();
    expect(await cardNames(page)).toEqual(before);
    await expect(page.getByText(CHECKING_TEXT)).toHaveCount(0);
  });

  test('6. every inner page has a back button; direct links fall back to Discover', async ({
    page,
  }) => {
    await openDashboard(page);
    // Remember a real profile id, then open it as a cold, direct link.
    await page.getByTestId('discover-grid').first().locator('button').first().click();
    await expect(page).toHaveURL(/\/mates\//);
    const profileUrl = page.url();

    await page.goto(profileUrl);
    await expect(page.getByTestId('back-button')).toBeVisible();
    await page.getByTestId('back-button').click();
    await expect(page).toHaveURL(/\/dashboard/);

    for (const path of ['/interests', '/me']) {
      await page.goto(path);
      await expect(page.getByTestId('back-button')).toBeVisible();
      await page.getByTestId('back-button').click();
      await expect(page).toHaveURL(/\/dashboard/);
    }

    // Legal pages keep their own "back to home" link.
    await page.goto('/privacy');
    await expect(page.getByRole('link', { name: /Back to home/i })).toBeVisible();
    await page.goto('/terms');
    await expect(page.getByRole('link', { name: /Back to home/i })).toBeVisible();
  });

  test('7. BACK closes the notification panel and stays on the page', async ({ page }) => {
    await openDashboard(page);
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await expect(page.getByRole('menu', { name: 'Notifications' })).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole('menu', { name: 'Notifications' })).toHaveCount(0);
    await expect(page.getByTestId('discover-grid')).toBeVisible();
  });

  test('8. Interests tabs do not stack up history', async ({ page }) => {
    await openDashboard(page);
    await page.getByRole('button', { name: /^Notifications/ }).dispatchEvent('click');
    await page.getByRole('button', { name: 'Open Interests' }).dispatchEvent('click');
    await expect(page).toHaveURL(/\/interests/);

    for (const tab of ['Sent', 'Connected', 'Received']) {
      await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
    }
    await expect(page).toHaveURL(/\/interests$/);

    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByTestId('discover-grid')).toBeVisible();
  });

  test('9. refresh keeps the name and plan on screen', async ({ page }) => {
    await openDashboard(page);
    await page.reload();

    // The sessionStorage snapshot covers the first paint; the network only
    // revalidates behind it.
    await expect(page.getByTestId('header-name')).toHaveText(HEADER_NAME, { timeout: 1500 });
    await expect(page.getByTestId('header-plan')).toHaveText(PLAN, { timeout: 1500 });
    await expect(page.getByText(CHECKING_TEXT)).toHaveCount(0);

    await page.goto('/interests');
    await page.reload();
    await expect(page.getByTestId('header-name')).toHaveText(HEADER_NAME, { timeout: 1500 });
    await expect(page.getByRole('heading', { name: 'Interests' })).toBeVisible();
  });

  test('10. logout clears private data, and BACK cannot bring it back', async ({ page }) => {
    await openDashboard(page);
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Log out' }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goBack();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('header-name')).toHaveCount(0);
    await expect(page.getByText(HEADER_NAME)).toHaveCount(0);
    await expect(page.getByTestId('discover-grid')).toHaveCount(0);
  });

  test('11. returning to Discover is under 300 ms and refetches nothing', async ({ page }) => {
    await openDashboard(page);
    const feedCalls: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/rpc/mate_feed')) feedCalls.push(request.url());
    });

    await page.getByRole('button', { name: /^Notifications/ }).dispatchEvent('click');
    await page.getByRole('button', { name: 'Open Interests' }).dispatchEvent('click');
    await expect(page).toHaveURL(/\/interests/);

    const started = Date.now();
    await page.goBack({ waitUntil: 'commit' });
    await page.getByTestId('discover-grid').first().waitFor({ state: 'visible' });
    const elapsed = Date.now() - started;

    expect(elapsed).toBeLessThan(300);
    expect(feedCalls).toHaveLength(0);
  });
});

test.describe('connection allowance', () => {
  test.beforeAll(async () => {
    await resetUnlocks();
  });

  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test('4. opening and reopening a profile never uses a connection', async ({ page }) => {
    await page.goto('/dashboard');
    await page.getByTestId('discover-grid').first().waitFor({ state: 'visible' });

    const start = await connectionUsed(page);
    const card = page.getByTestId('discover-grid').first().locator('button').first();

    await card.click();
    await expect(page).toHaveURL(/\/mates\//);
    await expect(page.getByTestId('mate-name')).toBeVisible();
    // Reading a profile is free now: only tapping Connect spends.
    expect(await connectionUsed(page)).toBe(start);

    // Five there-and-back trips through the same profile.
    for (let trip = 0; trip < 5; trip += 1) {
      await page.goBack();
      await page.getByTestId('discover-grid').first().waitFor({ state: 'visible' });
      await page.goForward();
      await expect(page).toHaveURL(/\/mates\//);
      await expect(page.getByTestId('mate-name')).toBeVisible();
    }

    await page.goBack();
    await page.getByTestId('discover-grid').first().waitFor({ state: 'visible' });
    expect(await connectionUsed(page)).toBe(start);
  });

  test('5. with connections left, any profile opens in full for free', async ({ page }) => {
    await resetUnlocks();
    await page.goto('/dashboard');
    await page.getByTestId('discover-grid').first().waitFor({ state: 'visible' });

    const before = await connectionUsed(page);
    expect(before).toBe(0);

    // A card well past the old "newest 4" gift opens just like the first one.
    const grid = page.getByTestId('discover-grid').first();
    const cards = grid.locator('button');
    const count = await cards.count();
    expect(count).toBeGreaterThan(4);
    await cards.nth(4).click();

    await expect(page.getByTestId('mate-name')).toBeVisible();
    // In full means: not blurred, no "locked" notice, and the About section is read.
    await expect(page.getByText('This profile is locked')).toHaveCount(0);
    await expect(page.getByText(/^About /)).toBeVisible();
    expect(await connectionUsed(page)).toBe(before);

    await page.goBack();
    await grid.first().waitFor({ state: 'visible' });
    expect(await connectionUsed(page)).toBe(before);
  });
});
