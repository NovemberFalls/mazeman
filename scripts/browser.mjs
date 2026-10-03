/**
 * Zero-dependency headless-browser harness for Mazeman smoke tests.
 *
 * Uses Node's built-in `fetch` and global `WebSocket` to drive Chrome
 * over the Chrome DevTools Protocol (CDP).
 *
 * Connects directly to the page WebSocket from /json/list (no browser WS
 * mediation), which is the most reliable approach.
 *
 * Usage:
 *   const browser = await startChrome()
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
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve as pathResolve } from 'node:path';

/* ── Chrome / Edge locations per platform ── */
function findBrowser() {
  const envPath = process.env.CHROME_PATH;
  if (envPath) return envPath;

  const os = process.platform;
  const candidates = [];

  if (os === 'win32') {
    const local = process.env.LOCALAPPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Local');
    const programFiles = process.env.PROGRAMFILES || 'C:\\Program Files';
    const programFilesX86 = process.env['PROGRAMFILES(X86)'] || join(programFiles, 'x86');
    candidates.push(
      join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(local, 'Google', 'Chrome Beta', 'Application', 'chrome.exe'),
      join(local, 'Google', 'Chrome Canary', 'Application', 'chrome.exe'),
      join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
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

/* ── find a free TCP port ── */
function findFreePort(host) {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.on('listening', () => { const p = s.address().port; s.close(() => resolve(p)); });
    s.on('error', reject);
    s.listen(0, host || '127.0.0.1');
  });
}

/* ── send one CDP command on a page ws, return result ── */
let cdpIdCounter = 0;
function cdpSend(ws, method, params = {}, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const id = ++cdpIdCounter;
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
    }, timeoutMs);

    ws.addEventListener('message', handler);
    try { ws.send(payload); } catch (e) {
      clearTimeout(tmo); ws.removeEventListener('message', handler);
      reject(e);
    }
  });
}

/* ── minimal static file server ── */
function startStaticServer(root) {
  const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js':   'text/javascript; charset=utf-8',
    '.mjs':  'text/javascript; charset=utf-8',
    '.css':  'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.wasm': 'application/wasm',
  };
  return new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      let pathname = '';
      try {
        const parsed = new URL(req.url, `http://localhost/`);
        pathname = parsed.pathname || '';
      } catch (e) {
        console.error('[server] URL parse error:', req.url, e.message);
        res.writeHead(400); res.end(); return;
      }
      if (!pathname) { res.writeHead(400); res.end(); return; }
      if (pathname.endsWith('/')) pathname += 'index.html';
      if (pathname.startsWith('/')) pathname = pathname.slice(1);
      const fp = pathResolve(root, pathname);
      if (!fp) { res.writeHead(500); res.end('internal error'); return; }
      const normRoot = (root || '').replace(/\\/g, '/').replace(/\/+$/, '');
      const normFp = fp.replace(/\\/g, '/').replace(/\/+$/, '');
      if (!normFp.startsWith(normRoot + '/')) { res.writeHead(403); res.end('path traversal denied'); return; }
      try {
        const buf = await readFile(fp);
        const type = TYPES[extname(fp)] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': buf.length });
        res.end(buf);
      } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, port });
    });
    server.on('error', reject);
  });
}

/* ── main factory ── */
export async function startChrome() {
  const root = pathResolve(import.meta.dirname, '..');

  /* Start the static server on a free port */
  const { server: staticServer, port: serverPort } = await startStaticServer(root);

  const browserPath = findBrowser();
  const userDataDir = await mkdtemp(join(tmpdir(), 'mazeman-chrome-'));

  const browserProc = spawn(browserPath, [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--no-sandbox',
    '--disable-gpu-compositing',
    '--use-gl=egl',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-default-apps',
    '--disable-features=TranslateUI',
    '--disable-hang-monitor',
    '--disable-sync',
    '--disable-breakpad',
    '--disable-crash-reporter',
    `--user-data-dir=${userDataDir}`,
    '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1',
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  /* Wait for DevToolsActivePort file or stderr "DevTools listening on" line */
  const devtoolsActivePortPath = join(userDataDir, 'DevToolsActivePort');
  let debugPort = 0;
  let stderrPort = null;

  const stderrChunks = [];
  browserProc.stderr.on('data', chunk => {
    stderrChunks.push(chunk);
    const t = chunk.toString();
    /* Capture the DevTools listening line */
    const match = t.match(/DevTools listening on ws:\/\/[^\:]+\:(\d+)\//);
    if (match && !stderrPort) {
      stderrPort = parseInt(match[1], 10);
    }
    if (t.includes('DevTools') || t.includes('ERROR') || t.includes('error')) {
      console.error('[browser stderr]', t.trim().substring(0, 200));
    }
  });

  /* Wait for either the file or stderr port */
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 250));
    if (stderrPort) {
      debugPort = stderrPort;
      break;
    }
    try {
      if (existsSync(devtoolsActivePortPath)) {
        const lines = (await readFile(devtoolsActivePortPath, 'utf-8')).split('\n');
        const url = lines.find(l => l.startsWith('http'));
        if (url) {
          debugPort = parseInt(new URL(url).port, 10);
          break;
        }
      }
    } catch {}
  }

  if (debugPort === 0) {
    debugPort = 9222;
    console.warn('[browser] DevToolsActivePort not found, using fallback port 9222');
  }

  browserProc.stderr.on('data', chunk => {
    const t = chunk.toString();
    if (t.includes('DevTools') || t.includes('ERROR') || t.includes('error')) {
      console.error('[browser stderr]', t.trim().substring(0, 200));
    }
  });

  /* Wait for debug port and find a page target */
  let pageWs = null;
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 500));
    try {
      const r = await fetch(`http://127.0.0.1:${debugPort}/json/version`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) {
        const ver = await r.json();
        // Find a page target from /json/list
        const lr = await fetch(`http://127.0.0.1:${debugPort}/json/list`, { signal: AbortSignal.timeout(2000) });
        const targets = await lr.json();
        const page = targets.find(t => t.type === 'page') || targets.find(t => t.url === 'about:blank') || targets[0];
        if (page?.webSocketDebuggerUrl) {
          console.error('[browser] Page WS URL:', page.webSocketDebuggerUrl);
          pageWs = new WebSocket(page.webSocketDebuggerUrl);
          await new Promise((resolve, reject) => {
            pageWs.addEventListener('open', resolve, { once: true });
            pageWs.addEventListener('error', reject, { once: true });
            setTimeout(() => reject(new Error('page ws timeout')), 5000);
          });
          console.error('[browser] Connected to page target');
          break;
        }
      }
    } catch {}
  }

  if (!pageWs) {
    await cleanup(staticServer, browserProc, userDataDir);
    throw new Error('Could not find a page target to connect to');
  }

  /* Collect console errors and page exceptions */
  const consoleErrors = [];
  const pageExceptions = [];
  let pendingMsgs = [];

  pageWs.addEventListener('message', event => {
    const msg = JSON.parse(event.data.toString());
    pendingMsgs.push(msg);

    if (msg.method === 'Runtime.consoleAPICalled') {
      const type = msg.params?.type;
      if (type === 'error') {
        const texts = (msg.params?.args || []).map(a => a.value ?? String(a));
        consoleErrors.push(texts.join(' '));
      }
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(msg.params?.exceptionDetails?.exception?.title ?? 'Exception');
    }
    if (msg.method === 'Page.loadEventFired') {
      pageWs.__loadFired = true;
    }
  });

  /* Enable CDP domains */
  try { await cdpSend(pageWs, 'Runtime.enable'); } catch (e) { console.error('[browser] Runtime.enable failed:', e.message); }
  try { await cdpSend(pageWs, 'Page.enable'); } catch (e) { console.error('[browser] Page.enable failed:', e.message); }

  /* Verify the page ws is alive — enable domains first, then test */
  try {
    // Send enable commands with very long initial timeout
    await cdpSend(pageWs, 'Runtime.enable', {}, 30000);
    console.error('[browser] Runtime.enable OK');
    await cdpSend(pageWs, 'Page.enable', {}, 30000);
    console.error('[browser] Page.enable OK');
    const testResult = await cdpSend(pageWs, 'Browser.getVersion', {}, 10000);
    console.error('[browser] Browser.getVersion OK:', JSON.stringify(testResult).substring(0, 100));
  } catch (e) {
    console.error('[browser] All CDP commands failed after domain enable:', e.message);
    // Dump pending messages for debugging
    console.error('[browser] Pending messages:', pendingMsgs.length, pendingMsgs.slice(0, 10).map(m => ({ id: m.id, method: m.method, error: m?.error })));
  }

  /* ── public helpers ── */

  async function open(path, { width = 1280, height = 720 } = {}) {
    pendingMsgs = [];
    pageWs.__loadFired = false;
    try {
      await cdpSend(pageWs, 'Page.navigate', { url: `http://localhost:${serverPort}${path}` });
    } catch (e) {
      console.error('[browser] Navigate failed:', e.message);
    }

    // Wait for load event with shorter timeout
    const start = Date.now();
    while (Date.now() - start < 5000) {
      await new Promise(r => setTimeout(r, 100));
      if (pageWs.__loadFired || pendingMsgs.some(m => m.method === 'Page.loadEventFired')) break;
    }

    // Set viewport
    try {
      await cdpSend(pageWs, 'Page.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1, mobile: false,
      });
      // Wait for the browser to dispatch the resize event and for JS handlers
      // (e.g. createRenderer's onResize) to run and resize the canvas/renderer.
      await new Promise(r => setTimeout(r, 500));
    } catch (e) {
      console.error('[browser] Viewport failed:', e.message);
    }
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
    const fs = await import('node:fs');
    /* Capture the page via CDP Page.captureScreenshot with fromSurface
       to get the actual GPU/WebGL framebuffer content, not the DOM layer. */
    const result = await cdpSend(pageWs, 'Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });
    fs.writeFileSync(filePath, Buffer.from(result.data, 'base64'));
  }

  function collectedErrors() {
    return { consoleErrors, pageExceptions };
  }

  async function close() {
    try { pageWs?.close(); } catch {}
    if (browserProc) {
      /* Kill the browser process */
      try { browserProc.kill(); } catch {}

      /* Wait for the process to actually exit (file handles released) */
      let exited = false;
      const exitPromise = new Promise(resolve => {
        browserProc.on('exit', () => { exited = true; resolve(); });
      });
      const killed = await (async () => {
        await new Promise(r => setTimeout(r, 3000));
        if (exited) return false;
        /* Fallback: on Windows, force-kill the process tree */
        if (process.platform === 'win32') {
          try { await import('node:child_process').then(cp => cp.execSync(`taskkill /T /F /PID ${browserProc.pid}`, { stdio: 'ignore' })); } catch {}
          await new Promise(r => setTimeout(r, 2000));
        } else {
          await new Promise(r => setTimeout(r, 2000));
        }
        return true;
      })();
      if (killed) {
        try { browserProc.kill('SIGKILL'); } catch {}
      }
    }
    try { staticServer.close(); } catch {}

    /* Remove temp profile with retries (files may still be locked briefly) */
    if (userDataDir) {
      let attempts = 0;
      while (attempts < 10) {
        try { await rm(userDataDir, { recursive: true, force: true }); break; }
        catch { attempts++; await new Promise(r => setTimeout(r, 200)); }
      }
    }
    return userDataDir;
  }

  return { open, evaluate, screenshot, collectedErrors, close };
}

async function cleanup(staticServer, browserProc, userDataDir) {
  try { staticServer.close(); } catch {}
  if (browserProc) {
    try { browserProc.kill(); } catch {}
    /* Wait for exit to release file handles */
    await new Promise(r => browserProc.on('exit', r));
    await new Promise(r => setTimeout(r, 2000));
  }
  if (userDataDir) {
    let attempts = 0;
    while (attempts < 10) {
      try { await rm(userDataDir, { recursive: true, force: true }); break; }
      catch { attempts++; await new Promise(r => setTimeout(r, 200)); }
    }
  }
}
