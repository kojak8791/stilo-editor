import { expect, type Locator, type Page, test } from '@playwright/test';

/** Opens the demo with an empty, focused editor. */
async function openEmpty(page: Page) {
  await page.goto('/demo/');
  const editor = page.getByRole('textbox', { name: 'Demo editor' });
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await expect(page.locator('#output')).toHaveText('<p></p>');
}

/**
 * Pastes `data` (MIME type → content) into the editor through a `paste` event. The system
 * clipboard is not used: it is shared by parallel workers. Firefox drops the `clipboardData` of
 * a constructed event, so the property is defined on the event itself.
 */
async function paste(page: Page, data: Record<string, string>) {
  await page.getByRole('textbox', { name: 'Demo editor' }).evaluate((element, data) => {
    const clipboardData = new DataTransfer();
    for (const [type, value] of Object.entries(data)) clipboardData.setData(type, value);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    element.dispatchEvent(event);
  }, data);
}

const output = (page: Page) => page.locator('#output');

/**
 * Waits for a rendered frame. Real key presses make the browser render; Playwright's synthetic
 * ones do not, so Chromium keeps a new block skipped by `content-visibility` (ADR 0003) and
 * puts the caret before the first character typed into it.
 */
async function nextFrame(page: Page) {
  await page.evaluate(() => new Promise(requestAnimationFrame));
}

/** Types `text` with a rendered frame before each character, like real keys (see {@link nextFrame}). */
async function type(page: Page, text: string) {
  for (const char of text) {
    await nextFrame(page);
    await page.keyboard.type(char);
  }
}

test('typing builds paragraphs and runs input rules', async ({ page }) => {
  await openEmpty(page);
  await type(page, 'Hello world');
  await page.keyboard.press('Enter');
  await type(page, '## Title');
  await expect(output(page)).toHaveText('<p>Hello world</p><h2>Title</h2>');
});

test('marks from the keyboard and the toolbar', async ({ page }) => {
  await openEmpty(page);
  await page.keyboard.press('ControlOrMeta+b');
  await type(page, 'bold');
  await page.keyboard.press('ControlOrMeta+b');
  await type(page, ' plain ');
  await page.getByRole('button', { name: 'Italic' }).click();
  await type(page, 'italic');
  await expect(output(page)).toHaveText('<p><strong>bold</strong> plain <em>italic</em></p>');
  await expect(page.getByRole('button', { name: 'Italic' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('Mod-k opens the link popover under the selection', async ({ page }) => {
  await openEmpty(page);
  await type(page, 'Stilo');
  for (let i = 0; i < 'Stilo'.length; i++) await page.keyboard.press('Shift+ArrowLeft');
  // ProseMirror reads the new selection on `selectionchange`, which Chromium fires later.
  await nextFrame(page);
  await page.keyboard.press('ControlOrMeta+k');

  const popover = page.getByRole('dialog', { name: 'Link' });
  const url = popover.getByRole('textbox', { name: 'URL' });
  await expect(popover).toBeVisible();
  await expect(url).toBeFocused();
  const text = await page.locator('.ProseMirror p').boundingBox();
  const box = await popover.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(text!.y + text!.height);

  await url.fill('https://example.com');
  await page.keyboard.press('Enter');
  await expect(popover).toBeHidden();
  await expect(output(page)).toHaveText('<p><a href="https://example.com">Stilo</a></p>');
  await expect(page.getByRole('textbox', { name: 'Demo editor' })).toBeFocused();
  await nextFrame(page);
  await page.keyboard.press('ArrowRight');
  await type(page, '!');
  await expect(output(page)).toHaveText('<p><a href="https://example.com">Stilo</a>!</p>');
});

test('pasted HTML is sanitized', async ({ page }) => {
  await openEmpty(page);
  await paste(page, {
    'text/html':
      '<p onclick="alert(1)">Hi <b>there</b><script>alert(1)</script>' +
      '<a href="javascript:alert(1)">bad</a></p>',
    'text/plain': 'Hi there bad',
  });
  await expect(output(page)).toHaveText('<p>Hi <strong>there</strong>bad</p>');
});

test('a pasted image file is inserted and resized with its side handles', async ({ page }) => {
  await openEmpty(page);
  await page.getByRole('textbox', { name: 'Demo editor' }).evaluate(async (element) => {
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 100;
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!)));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([blob], 'a.png', { type: 'image/png' }));
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    element.dispatchEvent(event);
  });
  await expect(output(page)).toHaveText(/^<p><img src="data:image\/png;base64,[^"]+"><\/p>$/);

  await page.locator('.stilo-image img').click();
  const box = (await page.locator('.stilo-image__handle--right').boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 100, y, { steps: 5 });
  await page.mouse.up();
  await expect(output(page)).toHaveText(/<img src="data:[^"]+" width="100" height="50">/);
});

test('pasted plain text becomes paragraphs', async ({ page }) => {
  await openEmpty(page);
  await paste(page, { 'text/plain': 'one\ntwo\n\n\nthree' });
  await expect(output(page)).toHaveText('<p>one</p><p>two</p><p>three</p>');
});

test('undo and redo', async ({ page }) => {
  await openEmpty(page);
  await type(page, 'first');
  await page.keyboard.press('Enter');
  // Typing pauses longer than the history group delay start a new undo step.
  await page.waitForTimeout(600);
  await type(page, 'second');
  await expect(output(page)).toHaveText('<p>first</p><p>second</p>');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(output(page)).toHaveText('<p>first</p><p></p>');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(output(page)).toHaveText('<p>first</p><p>second</p>');
});

test('alignment shortcuts', async ({ page }) => {
  await openEmpty(page);
  await type(page, 'Stilo');
  const shortcuts = [
    ['e', '<p style="text-align: center">Stilo</p>'],
    ['r', '<p style="text-align: right">Stilo</p>'],
    ['j', '<p style="text-align: justify">Stilo</p>'],
    ['l', '<p>Stilo</p>'],
  ] as const;
  for (const [key, html] of shortcuts) {
    await page.keyboard.press(`ControlOrMeta+Shift+${key}`);
    await expect(output(page)).toHaveText(html);
  }
});

/** Drags the selection with the mouse, from its middle, to the point (`x`, `y`). */
async function dragTo(page: Page, x: number, y: number) {
  const from = await page.evaluate(() => {
    const rect = getSelection()!.getRangeAt(0).getClientRects()[0]!;
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y, { steps: 5 });
  await page.mouse.move(x, y, { steps: 10 });
  await page.mouse.up();
}

/** Drags the selection with the mouse to just above `target`. */
async function dragAbove(page: Page, target: Locator) {
  const to = (await target.boundingBox())!;
  await dragTo(page, to.x + 10, to.y - 2);
}

/** Drags the selection with the mouse to the text offset `offset` of `target`. */
async function dragIntoText(page: Page, target: Locator, offset: number) {
  const point = await target.evaluate((element, offset) => {
    const range = document.createRange();
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
    range.setStart(text, offset);
    const rect = range.getBoundingClientRect();
    return { x: rect.x + 1, y: rect.y + rect.height / 2 };
  }, offset);
  await dragTo(page, point.x, point.y);
}

test('dragging a whole paragraph moves it without leaving an empty one', async ({ page }) => {
  await openEmpty(page);
  await type(page, 'Title');
  await page.keyboard.press('Enter');
  await type(page, 'Text');
  const paragraphs = page.locator('.ProseMirror p');
  await paragraphs.nth(1).click({ clickCount: 3, position: { x: 5, y: 5 } });
  await dragAbove(page, paragraphs.nth(0));
  await expect(output(page)).toHaveText('<p>Text</p><p>Title</p>');

  await paragraphs.nth(0).click({ clickCount: 3, position: { x: 5, y: 5 } });
  await dragAbove(page, paragraphs.nth(0));
  await expect(output(page)).toHaveText('<p>Text</p><p>Title</p>');
});

// Playwright's WebKit on Windows resolves every point of the target text to offset 0 during a
// drop (`caretRangeFromPoint`), so these drops land before the target; Safari is checked by hand.
const webkitDropPoint = 'Playwright WebKit resolves drop points to the start of the text';

test('a whole paragraph dropped inside text splits the target', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', webkitDropPoint);
  await openEmpty(page);
  await type(page, 'abcd');
  await page.keyboard.press('Enter');
  await type(page, 'xyz');
  const paragraphs = page.locator('.ProseMirror p');
  await paragraphs.nth(1).click({ clickCount: 3, position: { x: 5, y: 5 } });
  await dragIntoText(page, paragraphs.nth(0), 2);
  await expect(output(page)).toHaveText('<p>ab</p><p>xyz</p><p>cd</p>');
});

test('a whole paragraph dropped inside a list item becomes an item', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'webkit', webkitDropPoint);
  await openEmpty(page);
  await type(page, '- abcd');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await type(page, 'xyz');
  await expect(output(page)).toHaveText('<ul><li>abcd</li></ul><p>xyz</p>');
  const paragraph = page.locator('.ProseMirror > p');
  await paragraph.click({ clickCount: 3, position: { x: 5, y: 5 } });
  await dragIntoText(page, page.locator('.ProseMirror li p'), 2);
  await expect(output(page)).toHaveText('<ul><li>ab</li><li>xyz</li><li>cd</li></ul>');
});

test('task list: the checkbox checks its item and typing goes on at the cursor', async ({
  page,
}) => {
  await openEmpty(page);
  await type(page, '[ ] one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  await page.locator('.stilo-task-item__checkbox').nth(0).click();
  await type(page, '!');
  await expect(output(page)).toHaveText(
    '<ul data-type="taskList"><li data-checked="true">one</li>' +
      '<li data-checked="false">two!</li></ul>',
  );
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.locator('.stilo-task-item__checkbox').nth(1)).toBeChecked();
});

test('tables: insert from the grid, Tab through the cells, a new row from the last one', async ({
  page,
}) => {
  await openEmpty(page);
  await page.click('[data-item="table"]');
  await page.click('[data-rows="2"][data-columns="2"]');
  await type(page, 'a');
  await page.keyboard.press('Tab');
  await type(page, 'b');
  await page.keyboard.press('Tab');
  await type(page, 'c');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await type(page, 'e');
  await expect(output(page)).toHaveText(
    '<table><tbody><tr><th>a</th><th>b</th></tr><tr><td>c</td><td></td></tr>' +
      '<tr><td>e</td><td></td></tr></tbody></table><p></p>',
  );
});

test('tables: drag a column border to set its width', async ({ page }) => {
  await openEmpty(page);
  await page.click('[data-item="table"]');
  await page.click('[data-rows="1"][data-columns="2"]');
  const cell = await page.locator('.stilo-content th').first().boundingBox();
  const y = cell!.y + cell!.height / 2;
  await page.mouse.move(cell!.x + cell!.width - 2, y);
  await page.mouse.down();
  await page.mouse.move(cell!.x + 150, y, { steps: 5 });
  await page.mouse.up();
  await expect(output(page)).toHaveText(
    /^<table><colgroup><col style="width: \d+px"><col><\/colgroup><tbody><tr><th data-colwidth="\d+"><\/th><th><\/th><\/tr><\/tbody><\/table><p><\/p>$/,
  );
  const width = Number((await output(page).textContent())!.match(/data-colwidth="(\d+)"/)![1]);
  expect(Math.abs(width - 150)).toBeLessThan(10);
});

test('tables: select cells with the mouse and merge them from the menu', async ({ page }) => {
  await openEmpty(page);
  await page.click('[data-item="table"]');
  await page.click('[data-rows="1"][data-columns="2"]');
  const cells = page.locator('.stilo-content th');
  const first = await cells.nth(0).boundingBox();
  const second = await cells.nth(1).boundingBox();
  await page.mouse.move(first!.x + 20, first!.y + first!.height / 2);
  await page.mouse.down();
  await page.mouse.move(second!.x + 20, second!.y + second!.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.stilo-content .selectedCell')).toHaveCount(2);
  await page.click('[data-item="table"]');
  await page.click('.stilo-table-menu__item--mergeCells');
  await expect(output(page)).toHaveText(
    '<table><tbody><tr><th colspan="2"></th></tr></tbody></table><p></p>',
  );
});

test('tables: the resize handle on hover does not change the height of the table', async ({
  page,
}) => {
  await openEmpty(page);
  await page.click('[data-item="table"]');
  await page.click('[data-rows="2"][data-columns="2"]');
  const table = page.locator('.stilo-content table');
  const height = (await table.boundingBox())!.height;
  const cell = await page.locator('.stilo-content th').first().boundingBox();
  await page.mouse.move(cell!.x + cell!.width - 2, cell!.y + cell!.height / 2);
  await expect(page.locator('.stilo-content .column-resize-handle').first()).toBeAttached();
  expect((await table.boundingBox())!.height).toBe(height);
});

test('tables: the handles stay under a row menu that opens upwards', async ({ page }) => {
  await openEmpty(page);
  await page.click('[data-item="table"]');
  await page.click('[data-rows="3"][data-columns="2"]');
  const cell = page.locator('.stilo-content td').nth(2);
  const box = (await cell.boundingBox())!;
  // No room below the row: its menu flips over the corner handle.
  await page.setViewportSize({ width: 1280, height: Math.ceil(box.y + box.height) + 4 });
  await cell.hover();
  await page.locator('.stilo-table-handle--row').click();
  const menu = page.locator('.stilo-table-handle-menu:visible');
  await expect
    .poll(async () => (await menu.boundingBox())!.y + (await menu.boundingBox())!.height)
    .toBeLessThan(box.y + box.height);
  const corner = page.locator('.stilo-table-handle--table');
  const topmost = await corner.evaluate((element) => {
    const menu = [...document.querySelectorAll('.stilo-table-handle-menu')].find(
      (item) => item.getBoundingClientRect().height > 0,
    )!;
    const a = element.getBoundingClientRect();
    const b = menu.getBoundingClientRect();
    const overlaps = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const x = (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2;
    const y = (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2;
    const hit = document.elementFromPoint(x, y);
    return { overlaps, menu: menu.contains(hit) };
  });
  expect(topmost).toEqual({ overlaps: true, menu: true });
});

test('figures: insert from the dialog, a click on the image selects it, the caption is text', async ({
  page,
}) => {
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  await openEmpty(page);
  await page.locator('[data-item="image"]').click();
  const dialog = page.getByRole('dialog', { name: 'Insert image' });
  await dialog.getByRole('textbox', { name: 'Image address' }).fill(png);
  await dialog.getByLabel('Width (px)').fill('80');
  await dialog.getByLabel('Caption').fill('Hello');
  await dialog.getByRole('button', { name: 'Insert' }).click();
  await expect(output(page)).toHaveText(
    new RegExp(
      `^<figure><img src="${png.replace(/[+]/g, '+')}" width="80"( height="80")?><figcaption>Hello</figcaption></figure><p></p>$`,
    ),
  );

  await page.locator('figure img').click();
  await expect(page.locator('.stilo-figure')).toHaveClass(/ProseMirror-selectednode/);
  await expect(page.locator('.stilo-image__handle--right')).toBeVisible();

  await page.locator('figcaption').click();
  await page.keyboard.press('End');
  await page.keyboard.press('ControlOrMeta+b');
  await type(page, ' world');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  await type(page, 'next');
  await expect(output(page)).toHaveText(
    /<figcaption>Hello<strong> world<\/strong><\/figcaption><\/figure><p>next<\/p><p><\/p>$/,
  );
});
