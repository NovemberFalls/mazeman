/**
 * Zero-dependency headless-browser harness for Mazeman smoke tests.
 *
 * Uses Node's built-in `fetch` and global `WebSocket` to drive Chrome
 * over the Chrome DevTools Protocol (CDP).
 *
 * IMPORTANT: The browser-level WebSocket only supports Target/Browser domains.
 * To use Runtime/Page domains we must create a new page target and connect
 * to its page-level WebSocket.
 *
 * Usage:
 *   const browser = await startChrome(serverPort)
 *   await browser.open('/index.html?seed=7', { width: 1280, height: 720 })
 *   const val = await browser.evaluate('() => window.__mazeman.getState().seed')
 *   await browser.screenshot('screen.png')
 *   const errs = browser.collectedErrors()
 *   browser.close()
 */

import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';

/* ── Chrome / Edge locations per platform ── */
function findBrowser() {
  const envPath = process.env.CHROME_PATH;
  if (envPath) return envPath;

  const os = process.platform;
  const candidates = [];

  if (os === 'win32') {
    const local = process.env.LOCALAPPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Local');
    candidates.push(
      join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(local, 'Google', 'Chrome Beta', 'Application', 'chrome.exe'),
      join(local, 'Google', 'Chrome Canary', 'Application', 'chrome.exe'),
      join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    );
  } else if (os === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge',
      '/usr/bin/microsoft-edge-stable',
    );
  }

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  throw new Error('Chrome or Edge not found. Set CHROME_PATH or install one.');
}

/* ── send one CDP command on a ws, return result ── */
function cdpSend(ws, method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = Date.now() + Math.floor(Math.random() * 1000000);
    let settled = false;
    const payload = JSON.stringify({ id, method, params });

    const handler = event => {
      if (settled) return;
      try {
        const msg = JSON.parse(event.data.toString());
        if (msg.id === id) {
          settled = true;
          ws.removeEventListener('message', handler);
          clearTimeout(tmo);
          if (msg.error) reject(new Error(`CDP ${method}: ${msg.error.message}`));
          else resolve(msg.result);
        }
      } catch { /* ignore */ }
    };
    const tmo = setTimeout(() => {
      if (!settled) { settled = true; ws.removeEventListener('message', handler); reject(new Error(`CDP ${method} timeout`)); }
    }, 20000);

    ws.addEventListener('message', handler);
    try { ws.send(payload); } catch (e) {
      clearTimeout(tmo); ws.removeEventListener('message', handler);
      reject(e);
    }
  });
}

/* ── main factory ── */
export async function startChrome(serverPort) {
  const browserPath = findBrowser();
  const userDataDir = await mkdtemp(join(tmpdir(), 'mazeman-chrome-'));

  // Find a truly free debug port by binding a socket
  const debugPort = await new Promise((resolve, reject) => {
    import('node:net').then(({ createServer }) => {
      const s = createServer();
      s.on('listening', () => { const p = s.address().port; s.close(() => resolve(p)); });
      s.on('error', reject);
      s.listen(0, '127.0.0.1');
    }).catch(reject);
  });

  const browserProc = spawn(browserPath, [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-software-rasterizer',
    '--disable-dev-shm-usage',
    '--no-sandbox',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-domain-reliability',
    '--disable-extensions',
    '--disable-features=ChromeDesktopRemoting,TranslateUI',
    '--disable-hang-monitor',
    '--disable-ipc-flooding-protection',
    '--disable-popup-blocking',
    '--disable-sync',
    '--metrics-recording-off',
    '--no-pings',
    '--no-report-crashes',
    '--no-startup-window',
    '--disable-breakpad',
    '--disable-crash-reporter',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${debugPort}`,
    '--remote-debugging-address=127.0.0.1',
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  // Capture stderr for debugging
  browserProc.stderr.on('data', chunk => {
    const t = chunk.toString();
    if (t.includes('DevTools') || t.includes('ERROR') || t.includes('error')) {
      console.error('[browser stderr]', t.trim().substring(0, 200));
    }
  });

  // Wait for debug port
  let browserWsUrl = null;
  for (let i = 0; i < 50; i++) {
    await new Promise(r => setTimeout(r, 500));
    try {
      const r = await fetch(`http://127.0.0.1:${debugPort}/json/version`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) {
        const j = await r.json();
        browserWsUrl = j.webSocketDebuggerUrl;
        break;
      }
    } catch {}
  }

  if (!browserWsUrl) {
    browserProc.kill();
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    throw new Error(`Chrome debug port ${debugPort} did not respond`);
  }

  // Connect to browser ws and create a page target
  const browserWs = new WebSocket(browserWsUrl);
  await new Promise((resolve, reject) => {
    browserWs.addEventListener('open', resolve, { once: true });
    browserWs.addEventListener('error', reject, { once: true });
    setTimeout(() => reject(new Error('browser ws connect timeout')), 15000);
  });

  // Create page target
  const createResult = await cdpSend(browserWs, 'Target.createTarget', {
    url: 'data:text/html,<h1>ready</h1>',
  });
  const pageTargetId = createResult?.targetId;
  if (!pageTargetId) {
    browserWs.close();
    browserProc.kill();
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    throw new Error('Failed to create page target');
  }

  // Poll /json/list to get the page's WebSocket URL
  let pageWsUrl = null;
  for (let i = 0; i < 15; i++) {
    await new Promise(r => setTimeout(r, 400));
    try {
      const lr = await fetch(`http://127.0.0.1:${debugPort}/json/list`, { signal: AbortSignal.timeout(2000) });
      const targets = await lr.json();
      const pg = targets.find(t => t.id === pageTargetId);
      if (pg?.webSocketDebuggerUrl) { pageWsUrl = pg.webSocketDebuggerUrl; break; }
    } catch {}
  }

  if (!pageWsUrl) {
    browserWs.close();
    browserProc.kill();
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    throw new Error('Could not find page WebSocket URL');
  }

  // Connect to PAGE ws (where Runtime/Page domains live)
  const pageWs = new WebSocket(pageWsUrl);
  await new Promise((resolve, reject) => {
    pageWs.addEventListener('open', resolve, { once: true });
    pageWs.addEventListener('error', reject, { once: true });
    setTimeout(() => reject(new Error('page ws connect timeout')), 8000);
  });

  // Enable domains on page ws
  await cdpSend(pageWs, 'Runtime.enable');
  await cdpSend(pageWs, 'Page.enable');

  /* collect console errors and exceptions */
  const consoleErrors = [];
  const pageExceptions = [];
  let pendingMsgs = [];

  pageWs.addEventListener('message', event => {
    const msg = JSON.parse(event.data.toString());
    pendingMsgs.push(msg);

    if (msg.method === 'Runtime.consoleAPICalled') {
      if (msg.params.type === 'error' || msg.params.type === 'warning') {
        const texts = (msg.params.args || []).map(a => a.value ?? String(a));
        consoleErrors.push(`${msg.params.type}: ${texts.join(' ')}`);
      }
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(msg.params.exceptionDetails?.exception?.title ?? 'Exception');
    }
    if (msg.method === 'Page.loadEventFired') {
      pageWs.__loadFired = true;
    }
  });

  /* ── public helpers ── */
  async function open(path, { width = 1280, height = 720 } = {}) {
    // Clear pending messages
    pendingMsgs = [];
    pageWs.__loadFired = false;

    await cdpSend(pageWs, 'Page.navigate', { url: `http://localhost:${serverPort}${path}` });

    // Wait for load event or timeout
    const start = Date.now();
    while (Date.now() - start < 15000) {
      // Drain pending messages
      await new Promise(r => setTimeout(r, 100));
      if (pageWs.__loadFired || pendingMsgs.some(m => m.method === 'Page.loadEventFired')) break;
    }

    // Set viewport
    await cdpSend(pageWs, 'Page.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile: false,
    });
  }

  async function evaluate(expression) {
    const result = await cdpSend(pageWs, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result?.exceptionDetails) {
      throw new Error(`Runtime error: ${result.exceptionDetails.text}`);
    }
    return result?.result?.value;
  }

  async function screenshot(filePath) {
    const result = await cdpSend(pageWs, 'Page.captureScreenshot', { format: 'png' });
    const fs = await import('node:fs');
    fs.writeFileSync(filePath, Buffer.from(result.data, 'base64'));
  }

  function collectedErrors() {
    return { consoleErrors, pageExceptions };
  }

  async function close() {
    try {
      if (pageTargetId) {
        try { await cdpSend(browserWs, 'Target.closeTarget', { targetId: pageTargetId }); } catch {}
      }
    } catch {}
    try { browserWs.close(); } catch {}
    try { pageWs.close(); } catch {}
    try { browserProc.kill(); } catch {}
    try { await rm(userDataDir, { recursive: true, force: true }); } catch {}
  }

  return { open, evaluate, screenshot, collectedErrors, close };
}
