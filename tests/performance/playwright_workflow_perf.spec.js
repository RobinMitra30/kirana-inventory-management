import { test, expect } from '@playwright/test';

// Configuration
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

test.describe('KiranaReorderAgent Frontend Performance & Navigation Audit', () => {
  test('Audit Landing Page & Shell Load Timing', async ({ page }) => {
    let totalRequests = 0;
    let totalBytesTransferred = 0;

    page.on('request', () => {
      totalRequests++;
    });

    page.on('response', async (response) => {
      try {
        const headers = response.headers();
        const contentLength = headers['content-length'];
        if (contentLength) {
          totalBytesTransferred += parseInt(contentLength, 10);
        }
      } catch {
        // Ignore header read failures
      }
    });

    const tStart = Date.now();
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    const totalLoadDuration = Date.now() - tStart;

    // Extract W3C Navigation Timing API metrics from the browser context
    const perfTiming = await page.evaluate(() => {
      const navEntry = performance.getEntriesByType('navigation')[0];
      const paintEntries = performance.getEntriesByType('paint');
      const fcp = paintEntries.find(p => p.name === 'first-contentful-paint')?.startTime || 0;

      return {
        ttfb: navEntry ? navEntry.responseStart - navEntry.requestStart : 0,
        domContentLoaded: navEntry ? navEntry.domContentLoadedEventEnd - navEntry.startTime : 0,
        loadEvent: navEntry ? navEntry.loadEventEnd - navEntry.startTime : 0,
        fcp,
        duration: navEntry ? navEntry.duration : 0
      };
    });

    console.log('\n--- PLAYWRIGHT PERFORMANCE OBSERVATION ---');
    console.log(`Total Requests: ${totalRequests}`);
    console.log(`Transferred (est): ${(totalBytesTransferred / (1024 * 1024)).toFixed(2)} MB`);
    console.log(`TTFB: ${perfTiming.ttfb.toFixed(2)} ms`);
    console.log(`DOMContentLoaded: ${perfTiming.domContentLoaded.toFixed(2)} ms`);
    console.log(`Window Load: ${perfTiming.loadEvent.toFixed(2)} ms`);
    console.log(`First Contentful Paint (FCP): ${perfTiming.fcp.toFixed(2)} ms`);
    console.log(`Network Idle Finish: ${totalLoadDuration} ms\n`);

    await expect(page.locator('body')).toBeVisible();
  });

  test('Audit Reorder Recommendations View Transitions & Memory Consumption', async ({ page }) => {
    await page.goto(`${BASE_URL}/reorder`, { waitUntil: 'domcontentloaded' });

    const memory = await page.evaluate(() => {
      if (window.performance && window.performance.memory) {
        const mem = window.performance.memory;
        return {
          usedJSHeapSizeMB: (mem.usedJSHeapSize / (1024 * 1024)).toFixed(2),
          totalJSHeapSizeMB: (mem.totalJSHeapSize / (1024 * 1024)).toFixed(2)
        };
      }
      return null;
    });

    if (memory) {
      console.log(`JS Heap Used: ${memory.usedJSHeapSizeMB} MB / Total: ${memory.totalJSHeapSizeMB} MB`);
    }
  });
});
