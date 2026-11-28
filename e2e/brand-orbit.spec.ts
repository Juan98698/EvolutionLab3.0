import { test, expect } from '@playwright/test';
for (const width of [320, 390, 1280]) {
  test(`Órbita: marca legible en acceso y roles a ${width}px`, async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 844 });
    for (const route of ['/login', '/dashboard?preview=athlete', '/trainer?preview=trainer', '/admin?preview=admin']) {
      await page.goto(route);
      const mark = page.locator('.studio-brand-mark:visible');
      await expect(mark).toBeVisible({ timeout: 15000 });
      await expect(mark).toHaveAttribute('src', '/brand/orbita.svg');
      await expect(mark).toHaveAttribute('alt', '');
      await expect.poll(() => mark.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
      const rect = await mark.boundingBox();
      expect(rect!.width).toBeGreaterThanOrEqual(24);
      expect(Math.abs(rect!.width - rect!.height)).toBeLessThanOrEqual(1);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    }
  });
}
