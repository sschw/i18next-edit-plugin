import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/;
const APPS = ['react', 'vanilla'] as const;

const ui = (page: Page, part: string) =>
  page.locator(`[data-i18next-edit-root] [data-part="${part}"]`);

async function open(page: Page, app: string, query = '?i18n-edit') {
  await page.goto(`/${app}/${query}`);
  await expect(page.locator('#home')).toBeVisible();
}

async function enterEditMode(page: Page) {
  await ui(page, 'toggle').click();
  await expect(ui(page, 'exit')).toBeVisible();
}

async function editViaDialog(page: Page, selector: string, value: string) {
  await page.locator(selector).dblclick();
  await expect(ui(page, 'dialog')).toBeVisible();
  await ui(page, 'value').fill(value);
  await ui(page, 'save').click();
  await expect(ui(page, 'dialog')).toHaveCount(0);
}

const lightDomHasMarkers = (page: Page) =>
  page.evaluate((re) => new RegExp(re).test(document.documentElement.outerHTML), ZERO_WIDTH.source);

for (const app of APPS) {
  test.describe(app, () => {
    test('disabled: no toolbar and no zero-width chars in DOM', async ({ page }) => {
      await open(page, app, '');
      await expect(page.locator('[data-i18next-edit-root]')).toHaveCount(0);
      expect(await lightDomHasMarkers(page)).toBe(false);
      await expect(page.locator('#home')).toHaveText('Start');
    });

    test('enabled: markers stripped, toolbar collapsed, links still navigate', async ({ page }) => {
      await open(page, app);
      await expect(ui(page, 'toggle')).toContainText('Edit translations');
      await expect(ui(page, 'exit')).toHaveCount(0);
      expect(await lightDomHasMarkers(page)).toBe(false);
      await expect(page).toHaveTitle('Edit-Plugin Demo');
      await page.locator('#about').click();
      await expect(page).toHaveURL(/#about$/);
    });

    test('edit flow: dblclick → edit → DOM updates → reload keeps edit', async ({ page }) => {
      await open(page, app);
      await enterEditMode(page);
      await page.locator('#home').dblclick();
      await expect(ui(page, 'key')).toHaveText('nav.home');
      await expect(ui(page, 'value')).toHaveValue('Start');
      await ui(page, 'value').fill('Startseite');
      await ui(page, 'save').click();
      await expect(page.locator('#home')).toHaveText('Startseite');
      await expect(page.locator('#intro')).toHaveText('Willkommen auf Startseite');
      await expect(ui(page, 'export')).toContainText('1');
      await page.goto(`/${app}/`);
      await expect(page.locator('#home')).toHaveText('Startseite');
      expect(await lightDomHasMarkers(page)).toBe(false);
    });

    test('interpolated string is edited as a raw template', async ({ page }) => {
      await open(page, app);
      await enterEditMode(page);
      await page.locator('#greeting').dblclick();
      await expect(ui(page, 'value')).toHaveValue('Hallo {{name}}');
      await ui(page, 'value').fill('Servus {{name}}!');
      await ui(page, 'save').click();
      await expect(page.locator('#greeting')).toHaveText('Servus Ana!');
    });

    test('edit mode blocks link navigation; Exit restores it', async ({ page }) => {
      await open(page, app);
      await enterEditMode(page);
      await page.locator('#about').click();
      await page.locator('#about-icon').click();
      await expect(page).not.toHaveURL(/#about$/);
      await ui(page, 'exit').click();
      await expect(ui(page, 'toggle')).toBeVisible();
      await page.locator('#about').click();
      await expect(page).toHaveURL(/#about$/);
    });

    test('edit mode survives reload', async ({ page }) => {
      await open(page, app);
      await enterEditMode(page);
      await page.reload();
      await expect(ui(page, 'exit')).toBeVisible();
    });

    test('attribute strings: placeholder and element picker', async ({ page }) => {
      await open(page, app);
      await enterEditMode(page);
      await editViaDialog(page, '#search', 'Finden…');
      await expect(page.locator('#search')).toHaveAttribute('placeholder', 'Finden…');

      await page.locator('#checkout').dblclick();
      await expect(ui(page, 'pick')).toHaveText(['Text', 'title']);
      await ui(page, 'pick').nth(1).click();
      await expect(ui(page, 'key')).toHaveText('checkoutHint');
      await ui(page, 'value').fill('Jetzt bezahlen');
      await ui(page, 'save').click();
      await expect(page.locator('#checkout')).toHaveAttribute('title', 'Jetzt bezahlen');
      await expect(page.locator('#checkout')).toHaveText('Zur Kasse');
    });

    test('language switch changes rendered language', async ({ page }) => {
      await open(page, app);
      await enterEditMode(page);
      await ui(page, 'lang').selectOption('en');
      await expect(page.locator('#home')).toHaveText('Home');
      await expect(ui(page, 'lang')).toHaveValue('en');
      await page.locator('#home').dblclick();
      await expect(ui(page, 'lng')).toHaveText('en');
    });

    test('fallback string: notice shown; saved into de', async ({ page }) => {
      await open(page, app);
      await enterEditMode(page);
      await page.locator('#only').dblclick();
      await expect(ui(page, 'notice')).toHaveText(
        'Shown from fallback language en. Saving adds this key to de.',
      );
      await ui(page, 'value').fill('Nur Englisch');
      await ui(page, 'save').click();
      await expect(page.locator('#only')).toHaveText('Nur Englisch');
    });

    test('download: de/common.json equals fixture', async ({ page }) => {
      await open(page, app);
      await enterEditMode(page);
      await editViaDialog(page, '#home', 'Startseite');
      await editViaDialog(page, '#only', 'Nur Englisch');
      await ui(page, 'export').click();
      const row = ui(page, 'file-row').filter({ hasText: 'de/common.json' });
      await expect(row).toContainText('de/common.json — 2 changes');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        row.locator('[data-part="download"]').click(),
      ]);
      expect(download.suggestedFilename()).toBe('de-common.json');
      const actual = await readFile((await download.path())!, 'utf8');
      expect(actual).toBe(await readFile('e2e/fixtures/de-common.expected.json', 'utf8'));
    });

    test('toolbar can be dragged; menu opens on screen; position survives reload', async ({
      page,
    }) => {
      await open(page, app);
      await enterEditMode(page);
      const handle = await ui(page, 'drag-handle').boundingBox();
      await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
      await page.mouse.down();
      await page.mouse.move(60, 60, { steps: 5 });
      await page.mouse.up();
      const moved = (await ui(page, 'toolbar').boundingBox())!;
      expect(moved.x).toBeLessThan(80);
      expect(moved.y).toBeLessThan(80);

      await ui(page, 'export').click();
      const menu = (await ui(page, 'menu').boundingBox())!;
      expect(menu.y).toBeGreaterThan(moved.y + moved.height);
      expect(menu.x).toBeGreaterThanOrEqual(0);

      await page.reload();
      await expect(ui(page, 'exit')).toBeVisible();
      const restored = (await ui(page, 'toolbar').boundingBox())!;
      expect(Math.round(restored.x)).toBe(Math.round(moved.x));
      expect(Math.round(restored.y)).toBe(Math.round(moved.y));
    });

    test('hover outline is painted below the toolbar', async ({ page }) => {
      await open(page, app);
      await enterEditMode(page);
      // Move the toolbar over the right half of #home, then hover its uncovered left edge.
      const home = (await page.locator('#home').boundingBox())!;
      const handle = (await ui(page, 'drag-handle').boundingBox())!;
      const middleY = home.y + home.height / 2;
      await page.mouse.move(handle.x + 2, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(home.x + home.width / 2, middleY, { steps: 5 });
      await page.mouse.up();
      const toolbar = (await ui(page, 'toolbar').boundingBox())!;
      expect(toolbar.x).toBeGreaterThan(home.x + 1);
      expect(toolbar.x).toBeLessThan(home.x + home.width);
      await page.mouse.move(home.x + 1, middleY);
      await expect(ui(page, 'outline')).toBeVisible();

      // A point covered by both: make the outline hit-testable so elementFromPoint reports
      // which of the two is painted on top.
      const topmost = await page.evaluate(
        ({ x, y }) => {
          const root = document.querySelector('[data-i18next-edit-root]')!.shadowRoot!;
          const outline = root.querySelector<HTMLElement>('[data-part="outline"]')!;
          outline.style.pointerEvents = 'auto';
          const hit = root.elementFromPoint(x, y);
          outline.style.pointerEvents = '';
          return hit
            ?.closest('[data-part="toolbar"], [data-part="outline"]')
            ?.getAttribute('data-part');
        },
        { x: toolbar.x + 3, y: middleY },
      );
      expect(topmost).toBe('toolbar');
    });

    test('hovering the toolbar hides the outline', async ({ page }) => {
      await open(page, app);
      await enterEditMode(page);
      await page.locator('#home').hover();
      await expect(ui(page, 'outline')).toBeVisible();
      await ui(page, 'exit').hover();
      await expect(ui(page, 'outline')).toBeHidden();
    });

    test('Escape asks before discarding typed text', async ({ page }) => {
      await open(page, app);
      await enterEditMode(page);
      await page.locator('#checkout').dblclick();
      await ui(page, 'value').fill('Entwurf');
      await ui(page, 'pick').nth(1).click();
      await ui(page, 'pick').nth(0).click();
      await expect(ui(page, 'value')).toHaveValue('Entwurf');

      await page.keyboard.press('Escape');
      await expect(ui(page, 'discard-question')).toContainText('Discard your unsaved changes?');
      await expect(ui(page, 'keep-editing')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(ui(page, 'discard-question')).toHaveCount(0);
      await expect(ui(page, 'value')).toHaveValue('Entwurf');
      await expect(ui(page, 'value')).toBeFocused();

      await page.keyboard.press('Escape');
      await ui(page, 'discard-changes').click();
      await expect(ui(page, 'dialog')).toHaveCount(0);
      await expect(page.locator('#checkout')).toHaveText('Zur Kasse');
    });

    test('discard all edits restores the page', async ({ page }) => {
      await open(page, app);
      await enterEditMode(page);
      await editViaDialog(page, '#home', 'Startseite');
      await ui(page, 'export').click();
      page.once('dialog', (d) => d.accept());
      await ui(page, 'discard').click();
      await expect(page.locator('#home')).toHaveText('Start');
      await expect(ui(page, 'menu')).toContainText('No changes yet');
    });
  });
}

test('react only: <Trans> value editable and re-renders', async ({ page }) => {
  await open(page, 'react');
  await enterEditMode(page);
  await page.locator('#rich strong').dblclick();
  await expect(ui(page, 'key')).toHaveText('rich');
  await expect(ui(page, 'value')).toHaveValue('Lies die <1>Hinweise</1>');
  await ui(page, 'value').fill('Lies die <1>Notizen</1>');
  await ui(page, 'save').click();
  await expect(page.locator('#rich')).toHaveText('Lies die Notizen');
  await expect(page.locator('#rich strong')).toHaveText('Notizen');
});

test('react only: state updates after an edit keep working', async ({ page }) => {
  await open(page, 'react');
  await expect(page.locator('#cart')).toHaveText('2 Artikel');
  await page.locator('#add').click();
  await expect(page.locator('#cart')).toHaveText('3 Artikel');
  expect(await lightDomHasMarkers(page)).toBe(false);
});

test('vanilla only: toolbar is unaffected by host styles', async ({ page }) => {
  const styleOf = async () =>
    ui(page, 'toggle').evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        fontSize: s.fontSize,
        color: s.color,
        fontFamily: s.fontFamily,
        letterSpacing: s.letterSpacing,
        boxSizing: s.boxSizing,
        border: s.borderTopWidth,
      };
    });
  await open(page, 'react');
  const reference = await styleOf();
  await open(page, 'vanilla');
  const hostile = await styleOf();
  expect(hostile).toEqual(reference);
  expect(hostile.fontSize).not.toBe('30px');
  expect(hostile.fontFamily).not.toContain('Comic');
});

test('vanilla only: editor stays readable on a page with a dark color scheme', async ({ page }) => {
  await open(page, 'vanilla');
  await page.evaluate(() => {
    document.head.insertAdjacentHTML('beforeend', '<meta name="color-scheme" content="dark">');
  });
  await enterEditMode(page);
  await page.locator('#home').dblclick();
  const colors = (part: string) =>
    ui(page, part).evaluate((el) => {
      const s = getComputedStyle(el);
      return { scheme: s.colorScheme, text: s.color, background: s.backgroundColor };
    });
  const light = { scheme: 'light', text: 'rgb(31, 35, 40)', background: 'rgb(255, 255, 255)' };
  expect(await colors('value')).toEqual(light);
  expect(await colors('lang')).toEqual(light);
});
