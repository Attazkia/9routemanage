/**
 * 9Router AutoLogin Google — Add Accounts
 *
 * Bulk add Google accounts to AntiGravity provider via OAuth API.
 * Uses puppeteer-extra with stealth plugin + real Chrome browser.
 *
 * Usage: node add.js (or via menu in index.js)
 */

const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const http = require('http');

// ══════════════════════════════════════
//  CONFIG
// ══════════════════════════════════════
const BASE_URL = 'http://localhost:20128';
const REDIRECT_URI = `${BASE_URL}/callback`;
const AKUN_FILE = path.join(__dirname, 'akun.txt');
const PROFILES_DIR = path.join(__dirname, 'profiles');
const SCREEN_WIDTH = 1920;
const SCREEN_HEIGHT = 1080;

// ══════════════════════════════════════
//  COLORS & HELPERS
// ══════════════════════════════════════
const COLORS = ['\x1b[36m', '\x1b[33m', '\x1b[35m', '\x1b[32m', '\x1b[34m'];
const RESET = '\x1b[0m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(workerId, msg) {
  console.log(`${COLORS[workerId % COLORS.length]}[Worker ${workerId + 1}]${RESET} ${msg}`);
}

function ask(query) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => { rl.question(query, (a) => { rl.close(); resolve(a.trim()); }); });
}

// ══════════════════════════════════════
//  BROWSER DETECTION
// ══════════════════════════════════════
function detectBrowser() {
  const paths = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    `${process.env.LOCALAPPDATA}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe`,
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium-browser', '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const p of paths) {
    try {
      if (p && fs.existsSync(p)) {
        const name = /chrome/i.test(p) ? 'Chrome' : /edge/i.test(p) ? 'Edge' : /brave/i.test(p) ? 'Brave' : 'Browser';
        return { path: p, name };
      }
    } catch {}
  }
  return { path: null, name: 'Chromium (bundled)' };
}

// ══════════════════════════════════════
//  ACCOUNT MANAGEMENT
// ══════════════════════════════════════
const completed = new Set();
const failed = [];

function readAccounts() {
  const content = fs.readFileSync(AKUN_FILE, 'utf-8').trim();
  if (!content) return [];
  return content.split('\n')
    .map((l) => { const t = l.trim(); if (!t) return null; const [email, password] = t.split('|'); return { email, password, raw: t }; })
    .filter((a) => a?.email && a?.password);
}

function markDone(raw) {
  completed.add(raw);
  const lines = fs.readFileSync(AKUN_FILE, 'utf-8').split('\n').filter((l) => !completed.has(l.trim()));
  fs.writeFileSync(AKUN_FILE, lines.join('\n'));
}

// ══════════════════════════════════════
//  HTTP
// ══════════════════════════════════════
function request(method, url, { body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const opts = { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) } };
    const req = http.request(opts, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { const cookies = res.headers['set-cookie'] || []; try { resolve({ status: res.statusCode, data: JSON.parse(d), cookies }); } catch { resolve({ status: res.statusCode, data: d, cookies }); } });
    });
    req.on('error', reject);
    req.setTimeout(30000, () => { req.destroy(); reject(new Error('Timeout')); });
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

// ══════════════════════════════════════
//  9ROUTER API
// ══════════════════════════════════════
async function startOAuth(cookie) {
  const res = await request('GET', `${BASE_URL}/api/oauth/antigravity/authorize?redirect_uri=${encodeURIComponent(REDIRECT_URI)}`, { cookie });
  if (res.status !== 200) throw new Error(`OAuth failed (${res.status})`);
  const { authUrl, codeVerifier, state } = res.data;
  if (!authUrl || !codeVerifier || !state) throw new Error('Incomplete OAuth response');
  return { authUrl, codeVerifier, state };
}

async function exchangeToken(cookie, { code, codeVerifier, state }) {
  const res = await request('POST', `${BASE_URL}/api/oauth/antigravity/exchange`, { cookie, body: { code, redirectUri: REDIRECT_URI, codeVerifier, state } });
  if (res.status !== 200 && res.status !== 201) throw new Error(`Exchange failed (${res.status})`);
  return res.data;
}

// ══════════════════════════════════════
//  GOOGLE LOGIN
// ══════════════════════════════════════
async function clickFirst(page, selectors) {
  for (const sel of selectors) { try { const el = await page.$(sel); if (el) { await el.click(); return true; } } catch {} }
  return false;
}

async function googleLogin(authUrl, email, password, workerId, workerCount, browserInfo) {
  const w = Math.floor(SCREEN_WIDTH / workerCount);
  const profileDir = path.join(PROFILES_DIR, `worker-${workerId + 1}`);

  if (fs.existsSync(profileDir)) fs.rmSync(profileDir, { recursive: true, force: true });
  fs.mkdirSync(profileDir, { recursive: true });

  log(workerId, `Launching ${browserInfo.name}...`);
  const opts = {
    headless: false, defaultViewport: null, userDataDir: profileDir,
    args: ['--incognito', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-blink-features=AutomationControlled', `--window-size=${w},${SCREEN_HEIGHT}`, `--window-position=${workerId * w},0`],
    ignoreDefaultArgs: ['--enable-automation'],
  };
  if (browserInfo.path) opts.executablePath = browserInfo.path;
  const browser = await puppeteer.launch(opts);

  try {
    const pages = await browser.pages();
    const page = pages[0] || await browser.newPage();
    let authCode = null;

    // Intercept callback redirect
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith(REDIRECT_URI)) { authCode = new URL(url).searchParams.get('code'); req.abort(); return; }
      req.continue();
    });

    await page.goto(authUrl, { waitUntil: 'networkidle2', timeout: 30000 });
    if (authCode) { log(workerId, 'Auth code (auto)'); return authCode; }

    // Email
    log(workerId, 'Email: ' + email);
    await page.waitForSelector('#identifierId', { visible: true, timeout: 15000 });
    await page.type('#identifierId', email, { delay: 20 });
    await sleep(500);
    await page.keyboard.press('Enter');

    // Password
    log(workerId, 'Password...');
    await sleep(2000);
    for (let a = 0; a < 10; a++) {
      if (!page.url().includes('/identifier') || page.url().includes('/challenge') || page.url().includes('/pwd')) break;
      if (await page.$('input[type="password"]')) break;
      await sleep(1000);
    }
    let pwd = null;
    for (const sel of ['input[type="password"][name="Passwd"]', 'input[type="password"]', '#password input']) {
      try { pwd = await page.waitForSelector(sel, { visible: true, timeout: 5000 }); if (pwd) break; } catch {}
    }
    if (!pwd) throw new Error('Password field not found');
    await sleep(500);
    await pwd.type(password, { delay: 20 });
    await sleep(500);
    await page.keyboard.press('Enter');

    // Consent (retry loop)
    log(workerId, 'Consent...');
    const t0 = Date.now();
    while (!authCode && Date.now() - t0 < 30000) {
      try { await page.evaluate(() => window.scrollBy(0, 300)); } catch {}
      if (await clickFirst(page, ['#gaplustosNext button', '#gaplustosNext', 'button::-p-text(I understand)'])) { log(workerId, 'I Understand'); await sleep(2000); continue; }
      if (await clickFirst(page, ['button::-p-text(Sign in)', 'button::-p-text(Masuk)'])) { log(workerId, 'Sign in'); await sleep(2000); continue; }
      if (await clickFirst(page, ['#submit_approve_access button', '#submit_approve_access', 'button::-p-text(Allow)', 'button::-p-text(Continue)', 'button::-p-text(Izinkan)'])) { log(workerId, 'Allow'); await sleep(2000); continue; }
      await sleep(1000);
    }

    // Final check
    if (!authCode) { const s = Date.now(); while (!authCode && Date.now() - s < 10000) await sleep(300); }
    if (!authCode) { try { const u = page.url(); if (u.startsWith(REDIRECT_URI)) authCode = new URL(u).searchParams.get('code'); } catch {} }
    if (!authCode) throw new Error('Auth code not captured');

    log(workerId, 'Auth code captured!');
    return authCode;
  } finally { await browser.close(); }
}

// ══════════════════════════════════════
//  LOGIN FLOW
// ══════════════════════════════════════
async function loginAccount(cookie, account, workerId, idx, total, workerCount, browserInfo) {
  const { email, password } = account;
  log(workerId, `=== ${idx + 1}/${total}: ${email} ===`);
  try {
    log(workerId, 'OAuth...');
    const { authUrl, codeVerifier, state } = await startOAuth(cookie);
    const code = await googleLogin(authUrl, email, password, workerId, workerCount, browserInfo);
    log(workerId, 'Exchange...');
    const result = await exchangeToken(cookie, { code, codeVerifier, state });
    log(workerId, `${GREEN}SUCCESS: ${result.connection?.email || email}${RESET}`);
    markDone(account.raw);
    return true;
  } catch (err) {
    log(workerId, `${RED}FAILED: ${email} — ${err.message}${RESET}`);
    failed.push({ email, error: err.message, workerId });
    return false;
  }
}

async function runWorker(workerId, accounts, total, workerCount, cookie, browserInfo) {
  let ok = 0;
  for (let i = 0; i < accounts.length; i++) {
    if (await loginAccount(cookie, accounts[i], workerId, accounts[i]._idx, total, workerCount, browserInfo)) ok++;
    if (i < accounts.length - 1) { log(workerId, 'Delay 1s...'); await sleep(1000); }
  }
  log(workerId, `Done. ${ok} added.`);
  return ok;
}

// ══════════════════════════════════════
//  MAIN
// ══════════════════════════════════════
(async () => {
  const accounts = readAccounts();
  const total = accounts.length;
  const browser = detectBrowser();

  console.log(`\n${GREEN}========================================${RESET}`);
  console.log(`${GREEN}  9Router AutoLogin Google${RESET}`);
  console.log(`${GREEN}========================================${RESET}`);
  console.log(`Accounts : ${total}`);
  console.log(`Browser  : ${browser.name}${browser.path ? '' : ' (bundled)'}`);

  if (!total) { console.log(`${YELLOW}No accounts in akun.txt${RESET}`); return; }

  const n = Math.max(1, Math.min(total, parseInt(await ask(`\nWorkers (1-${total}, default 5): `)) || 5));
  console.log(`\n${GREEN}Workers: ${n}${RESET} | ~${Math.ceil(total / n)} per worker | ${Math.floor(SCREEN_WIDTH / n)}x${SCREEN_HEIGHT}px\n`);

  const cookie = null;
  const t0 = Date.now();

  if (!fs.existsSync(PROFILES_DIR)) fs.mkdirSync(PROFILES_DIR, { recursive: true });

  const chunks = Array.from({ length: n }, () => []);
  accounts.forEach((a, i) => { a._idx = i; chunks[i % n].push(a); });

  const promises = [];
  for (let i = 0; i < n; i++) {
    if (!chunks[i].length) continue;
    promises.push(runWorker(i, chunks[i], total, n, cookie, browser));
    if (i < n - 1) await sleep(3000);
  }
  await Promise.all(promises);

  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n${GREEN}========================================${RESET}`);
  console.log(`${GREEN}  SUMMARY${RESET}`);
  console.log(`${GREEN}========================================${RESET}`);
  console.log(`${GREEN}Completed : ${completed.size}${RESET}`);
  if (failed.length) { console.log(`${RED}Failed    : ${failed.length}${RESET}`); failed.forEach((f) => console.log(`  ${RED}- ${f.email}: ${f.error}${RESET}`)); }
  console.log(`Total     : ${total}`);
  console.log(`Time      : ${elapsed}s`);
  console.log(`${GREEN}========================================${RESET}\n`);
})();
