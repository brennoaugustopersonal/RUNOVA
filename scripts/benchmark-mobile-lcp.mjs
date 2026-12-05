import fs from 'node:fs';
import { chromium } from 'playwright-core';

const url = process.env.MOBILE_LCP_URL ?? 'http://127.0.0.1:3000/';
const cdpUrl = process.env.MOBILE_LCP_CDP_URL ?? 'http://localhost:29229';
const outputPath = process.env.MOBILE_LCP_OUTPUT ?? 'mobile-lcp.json';

const browser = await chromium.connectOverCDP(cdpUrl);
const context = browser.contexts()[0];
const page = context.pages()[0] ?? (await context.newPage());
const cdp = await context.newCDPSession(page);

await cdp.send('Emulation.setDeviceMetricsOverride', {
  width: 414,
  height: 896,
  deviceScaleFactor: 2,
  mobile: true,
});
await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
await cdp.send('Emulation.setUserAgentOverride', {
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
});
await cdp.send('Network.enable');
await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
await cdp.send('Network.setBypassServiceWorker', { bypass: true });
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await cdp.send('Network.emulateNetworkConditions', {
  offline: false,
  latency: 300,
  downloadThroughput: 200000,
  uploadThroughput: 93750,
});

await page.addInitScript(() => {
  window.__lcp = 0;
  new PerformanceObserver((list) => {
    const entries = list.getEntries();
    if (entries.length) window.__lcp = entries[entries.length - 1].startTime;
  }).observe({ type: 'largest-contentful-paint', buffered: true });
});

await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.evaluate(async () => {
  if ('serviceWorker' in navigator) {
    for (const registration of await navigator.serviceWorker.getRegistrations()) {
      await registration.unregister();
    }
  }
  if ('caches' in window) {
    for (const key of await caches.keys()) await caches.delete(key);
  }
  localStorage.clear();
});

const runs = [];
for (let index = 0; index < 5; index += 1) {
  await cdp.send('Network.clearBrowserCache');
  await page.goto(`${url}?run=${index}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  runs.push(
    await page.evaluate(() => {
      const navigation = performance.getEntriesByType('navigation')[0];
      const resources = performance.getEntriesByType('resource');
      let cls = 0;
      for (const entry of performance.getEntriesByType('layout-shift')) {
        if (!entry.hadRecentInput) cls += entry.value;
      }
      return {
        lcp: window.__lcp,
        dcl: navigation.domContentLoadedEventEnd,
        load: navigation.loadEventEnd,
        ttfb: navigation.responseStart,
        resources: resources.length,
        transfer: resources.reduce((sum, entry) => sum + (entry.transferSize || 0), 0),
        encoded: resources.reduce((sum, entry) => sum + (entry.encodedBodySize || 0), 0),
        decoded: resources.reduce((sum, entry) => sum + (entry.decodedBodySize || 0), 0),
        cls,
      };
    })
  );
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const summary = {
  environment: {
    viewport: '414x896',
    cpuThrottling: '4x',
    network: '300ms RTT, 200KB/s down, 93.75KB/s up',
    cache: 'disabled; service worker bypassed',
  },
  lcp: median(runs.map((run) => run.lcp)),
  dcl: median(runs.map((run) => run.dcl)),
  load: median(runs.map((run) => run.load)),
  ttfb: median(runs.map((run) => run.ttfb)),
  transfer: median(runs.map((run) => run.transfer)),
  encoded: median(runs.map((run) => run.encoded)),
  decoded: median(runs.map((run) => run.decoded)),
  resources: median(runs.map((run) => run.resources)),
  cls: median(runs.map((run) => run.cls)),
  runs,
};

fs.writeFileSync(outputPath, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, runs: undefined }, null, 2));
await browser.close();
