/**
 * 9Router AutoLogin Google — Add Accounts via UI Automation
 *
 * Flow:
 * 1. Buka browser dan navigasi ke target URL (9Router Dashboard)
 * 2. Klik Provider > Antigravity
 * 3. Untuk setiap akun di akun.txt:
 *    - Klik Add > I Understand, Continue
 *    - Tab baru terbuka (Google Login)
 *    - Isi email > klik Next
 *    - Isi password > klik Next
 *    - Klik I Understand (jika ada Google Workspace TOS)
 *    - Klik Login / Allow / Continue
 *    - Akun berhasil > dihapus dari akun.txt
 *    - Browser ditutup, delay 3 detik
 *    - Buka browser baru untuk akun berikutnya
 * 4. Selesai jika semua akun sudah ditambahkan
 */

const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

const fs = require('fs');
const path = require('path');

// ══════════════════════════════════════
//  CONFIG
// ══════════════════════════════════════
const BASE_URL = 'http://localhost:20128';
const TARGET_URL = `${BASE_URL}/dashboard/providers/antigravity`;
const AKUN_FILE = path.join(__dirname, 'akun.txt');
const PROFILES_DIR = path.join(__dirname, 'profiles');
const DELAY_BETWEEN_ACCOUNTS_MS = 3000;

// ══════════════════════════════════════
//  COLORS & LOGGING
// ══════════════════════════════════════
const RESET = '\x1b[0m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(msg, color = RESET) {
  const ts = new Date().toLocaleTimeString();
  console.log(`${DIM}[${ts}]${RESET} ${color}${msg}${RESET}`);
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
//  ACCOUNT FILE MANAGEMENT
// ══════════════════════════════════════
function readAccounts() {
  if (!fs.existsSync(AKUN_FILE)) return [];
  const content = fs.readFileSync(AKUN_FILE, 'utf-8').trim();
  if (!content) return [];
  return content
    .split('\n')
    .map((l) => {
      const t = l.trim();
      if (!t || !t.includes('|')) return null;
      const [email, password] = t.split('|');
      return { email: email.trim(), password: password.trim(), raw: t };
    })
    .filter((a) => a?.email && a?.password);
}

function removeAccountFromTxt(rawLine) {
  if (!fs.existsSync(AKUN_FILE)) return;
  const lines = fs
    .readFileSync(AKUN_FILE, 'utf-8')
    .split('\n')
    .filter((l) => l.trim() !== rawLine.trim());
  fs.writeFileSync(AKUN_FILE, lines.join('\n'));
}

// ══════════════════════════════════════
//  CLICK HELPER
// ══════════════════════════════════════
async function clickFirst(page, selectors) {
  for (const sel of selectors) {
    try {
      const el = await page.$(sel);
      if (el) {
        await el.click();
        return true;
      }
    } catch {}
  }
  return false;
}

// ══════════════════════════════════════
//  PROCESS SINGLE ACCOUNT
// ══════════════════════════════════════
async function processAccount(account, index, total, browserInfo) {
  const { email, password, raw } = account;
  log(`\n========================================`, CYAN);
  log(`[${index + 1}/${total}] Memproses Akun: ${BOLD}${email}${RESET}`, CYAN);
  log(`========================================`, CYAN);

  const profileDir = path.join(PROFILES_DIR, `temp-profile`);
  if (fs.existsSync(profileDir)) {
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
  fs.mkdirSync(profileDir, { recursive: true });

  const opts = {
    headless: false,
    defaultViewport: null,
    userDataDir: profileDir,
    args: [
      '--start-maximized',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-sync',
      '--disable-blink-features=AutomationControlled'
    ],
    ignoreDefaultArgs: ['--enable-automation']
  };
  if (browserInfo.path) opts.executablePath = browserInfo.path;

  log(`Membuka browser ${browserInfo.name}...`);
  const browser = await puppeteer.launch(opts);

  try {
    const pages = await browser.pages();
    const page = pages[0] || await browser.newPage();

    // 1. Buka browser dan navigasi ke target URL
    log(`Navigasi ke ${BASE_URL}...`);
    await page.goto(BASE_URL, { waitUntil: 'networkidle2', timeout: 30000 });

    // 2. Klik Provider > Antigravity
    const currentUrl = page.url();
    if (!currentUrl.includes('/dashboard/providers/antigravity')) {
      log('Klik Provider...');
      const providerSel = 'a[href="/dashboard/providers"]';
      await page.waitForSelector(providerSel, { visible: true, timeout: 15000 });
      await page.click(providerSel);
      await sleep(1000);

      log('Klik Antigravity...');
      const antigravitySel = 'a[href="/dashboard/providers/antigravity"]';
      await page.waitForSelector(antigravitySel, { visible: true, timeout: 15000 });
      await page.click(antigravitySel);
      await page.waitForFunction(() => window.location.pathname.includes('/antigravity'), { timeout: 10000 });
      await sleep(1000);
    }

    // 3. Klik Add
    log('Klik tombol Add...');
    await page.waitForFunction(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      return buttons.some((b) => b.innerText.trim().endsWith('Add'));
    }, { timeout: 15000 });

    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const btn = buttons.find((b) => b.innerText.trim().endsWith('Add'));
      if (btn) btn.click();
    });
    await sleep(1000);

    // 4. Klik I Understand, Continue (Modal Dialog)
    log('Klik "I Understand, Continue"...');
    await page.waitForFunction(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      return buttons.some((b) => b.innerText.includes('I Understand, Continue'));
    }, { timeout: 15000 });

    // Siapkan listener untuk tab baru Google OAuth sebelum klik
    const googleTargetPromise = browser.waitForTarget(
      (target) => target.url().includes('accounts.google.com'),
      { timeout: 30000 }
    );

    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const btn = buttons.find((b) => b.innerText.includes('I Understand, Continue'));
      if (btn) btn.click();
    });

    // 5. Tab baru terbuka (Google Login)
    log('Menunggu tab Google Login terbuka...');
    const googleTarget = await googleTargetPromise;
    const googlePage = await googleTarget.page();
    await googlePage.bringToFront();
    log('Tab Google Login aktif');

    // 6. Isi email > klik Next
    log(`Mengisi email: ${email}...`);
    await googlePage.waitForSelector('#identifierId, input[type="email"]', { visible: true, timeout: 20000 });
    await sleep(500);
    await googlePage.type('#identifierId', email, { delay: 25 });
    await sleep(500);

    log('Klik Next (email)...');
    const nextEmailClicked = await clickFirst(googlePage, [
      '#identifierNext button',
      '#identifierNext',
      'button::-p-text(Next)',
      'button::-p-text(Berikutnya)',
      'button::-p-text(Selanjutnya)'
    ]);
    if (!nextEmailClicked) await googlePage.keyboard.press('Enter');

    // 7. Isi password > klik Next
    log('Menunggu form password...');
    await sleep(2000);
    let pwdInput = null;
    for (let attempt = 0; attempt < 15; attempt++) {
      for (const sel of [
        'input[type="password"][name="Passwd"]',
        'input[type="password"]',
        '#password input'
      ]) {
        try {
          pwdInput = await googlePage.waitForSelector(sel, { visible: true, timeout: 2000 });
          if (pwdInput) break;
        } catch {}
      }
      if (pwdInput) break;
      await sleep(1000);
    }
    if (!pwdInput) throw new Error('Input field password tidak ditemukan');

    log('Mengisi password...');
    await sleep(500);
    await pwdInput.type(password, { delay: 25 });
    await sleep(500);

    log('Klik Next (password)...');
    const nextPwdClicked = await clickFirst(googlePage, [
      '#passwordNext button',
      '#passwordNext',
      'button::-p-text(Next)',
      'button::-p-text(Berikutnya)',
      'button::-p-text(Selanjutnya)'
    ]);
    if (!nextPwdClicked) await googlePage.keyboard.press('Enter');

    // 8 & 9. Consent loop: Klik I Understand & Klik Login / Allow
    log('Menunggu persetujuan / consent Google...');
    const understandSelectors = [
      '#gaplustosNext button',
      '#gaplustosNext',
      'button::-p-text(I understand)',
      'button::-p-text(Saya mengerti)',
      'button::-p-text(I Understand)'
    ];

    const consentSelectors = [
      '#submit_approve_access button',
      '#submit_approve_access',
      'button::-p-text(Allow)',
      'button::-p-text(Izinkan)',
      'button::-p-text(Continue)',
      'button::-p-text(Lanjutkan)',
      'button::-p-text(Sign in)',
      'button::-p-text(Masuk)',
      'button::-p-text(Login)'
    ];

    let accountAdded = false;
    const t0 = Date.now();

    while (Date.now() - t0 < 45000) {
      // Cek apakah tab Google sudah selesai / redirect ke callback / ditutup
      if (googlePage.isClosed()) {
        accountAdded = true;
        break;
      }

      try {
        const u = googlePage.url();
        if (u.includes('/callback') || u.startsWith(BASE_URL)) {
          log('OAuth redirect berhasil terdeteksi!');
          accountAdded = true;
          break;
        }
      } catch {}

      // Scroll sedikit jika ada consent offscreen
      try { await googlePage.evaluate(() => window.scrollBy(0, 300)); } catch {}

      // Coba klik "I Understand"
      if (await clickFirst(googlePage, understandSelectors)) {
        log('Klik "I Understand" berhasil', YELLOW);
        await sleep(2000);
        continue;
      }

      // Coba klik "Login" / "Allow"
      if (await clickFirst(googlePage, consentSelectors)) {
        log('Klik "Login / Allow" berhasil', YELLOW);
        await sleep(2000);
        continue;
      }

      await sleep(1000);
    }

    if (!accountAdded) {
      // Cek final URL atau window close
      if (googlePage.isClosed()) {
        accountAdded = true;
      } else {
        const u = googlePage.url();
        if (u.includes('/callback') || u.startsWith(BASE_URL)) accountAdded = true;
      }
    }

    if (!accountAdded) {
      throw new Error('Timeout: OAuth consent tidak selesai dalam waktu 45 detik');
    }

    // 10. Akun berhasil > dihapus dari akun.txt
    log(`BERHASIL: Akun ${email} terdaftar ke AntiGravity!`, GREEN);
    removeAccountFromTxt(raw);
    log(`Akun ${email} telah dihapus dari akun.txt`, GREEN);
    return true;

  } catch (err) {
    log(`GAGAL: ${email} — ${err.message}`, RED);
    return false;
  } finally {
    // 11. Browser ditutup, delay 3 detik
    log('Menutup browser...');
    try { await browser.close(); } catch {}
    log(`Delay ${DELAY_BETWEEN_ACCOUNTS_MS / 1000} detik sebelum akun berikutnya...`, DIM);
    await sleep(DELAY_BETWEEN_ACCOUNTS_MS);
  }
}

// ══════════════════════════════════════
//  MAIN EXECUTION
// ══════════════════════════════════════
(async () => {
  console.log(`\n${GREEN}========================================${RESET}`);
  console.log(`${GREEN}  9Router AutoLogin Google — UI Script  ${RESET}`);
  console.log(`${GREEN}========================================${RESET}`);

  const browserInfo = detectBrowser();
  log(`Browser terdeteksi : ${browserInfo.name}${browserInfo.path ? ` (${browserInfo.path})` : ''}`);

  const initialAccounts = readAccounts();
  const total = initialAccounts.length;

  if (total === 0) {
    log(`Tidak ada akun di akun.txt!`, YELLOW);
    console.log(`Pastikan isi akun.txt dengan format: email|password (satu per baris)\n`);
    return;
  }

  log(`Total akun ditemukan: ${total}`);

  let successCount = 0;
  let failCount = 0;

  // 12 & 13. Buka browser baru untuk akun berikutnya, selesai jika semua akun sudah ditambahkan
  for (let i = 0; i < total; i++) {
    // Re-read file akun untuk mendapatkan akun teratas yang belum selesai
    const currentAccounts = readAccounts();
    if (currentAccounts.length === 0) {
      log('Semua akun di akun.txt telah selesai diproses!', GREEN);
      break;
    }

    const currentAccount = currentAccounts[0];
    const ok = await processAccount(currentAccount, i, total, browserInfo);
    if (ok) {
      successCount++;
    } else {
      failCount++;
      // Pindahkan akun gagal ke baris terakhir agar tidak stuck di akun yang sama
      removeAccountFromTxt(currentAccount.raw);
      fs.appendFileSync(AKUN_FILE, `\n${currentAccount.raw}`);
    }
  }

  console.log(`\n${GREEN}========================================${RESET}`);
  console.log(`${GREEN}  RINGKASAN PROSES${RESET}`);
  console.log(`${GREEN}========================================${RESET}`);
  console.log(`Total akun awal : ${total}`);
  console.log(`${GREEN}Berhasil        : ${successCount}${RESET}`);
  if (failCount > 0) {
    console.log(`${RED}Gagal / Retry   : ${failCount}${RESET}`);
  }
  console.log(`${GREEN}========================================${RESET}\n`);
})();
