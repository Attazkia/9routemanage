const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

const fs = require('fs');
const path = require('path');

const TARGET_URL = 'http://localhost:20128/';
const AKUN_FILE = path.join(__dirname, 'akun.txt');

// ══════════════════════════════════════
//  SELECTORS
// ══════════════════════════════════════
const PROVIDER_SELECTOR = 'a[href="/dashboard/providers"]';
const ANTIGRAVITY_SELECTOR = 'a[href="/dashboard/providers/antigravity"]';

const EMAIL_SELECTORS = ['#identifierId', 'input[type="email"]'];
const EMAIL_NEXT_SELECTORS = [
  '#identifierNext button',
  '#identifierNext',
  'button::-p-text(Next)',
  'button::-p-text(Berikutnya)',
  'button::-p-text(Selanjutnya)',
];

const PASSWORD_SELECTORS = [
  'input[type="password"][name="Passwd"]',
  'input[type="password"]',
  '#password input',
];
const PASSWORD_NEXT_SELECTORS = [
  '#passwordNext button',
  '#passwordNext',
  'button::-p-text(Next)',
  'button::-p-text(Berikutnya)',
  'button::-p-text(Selanjutnya)',
];

const I_UNDERSTAND_SELECTORS = [
  '#gaplustosNext button',
  '#gaplustosNext',
  'button::-p-text(I understand)',
  'button::-p-text(Saya mengerti)',
  'button::-p-text(I Understand)',
];

const LOGIN_SELECTORS = [
  '#submit_approve_access button',
  '#submit_approve_access',
  'button::-p-text(Allow)',
  'button::-p-text(Izinkan)',
  'button::-p-text(Continue)',
  'button::-p-text(Lanjutkan)',
  'button::-p-text(Sign in)',
  'button::-p-text(Masuk)',
  'button::-p-text(Login)',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

function readAccounts() {
  if (!fs.existsSync(AKUN_FILE)) return [];
  const content = fs.readFileSync(AKUN_FILE, 'utf-8').trim();
  if (!content) return [];
  return content
    .split('\n')
    .map((line) => {
      const [email, password] = line.trim().split('|');
      return { email: email?.trim(), password: password?.trim(), raw: line.trim() };
    })
    .filter((a) => a.email && a.password);
}

function removeAccount(rawLine) {
  if (!fs.existsSync(AKUN_FILE)) return;
  const content = fs.readFileSync(AKUN_FILE, 'utf-8');
  const lines = content.split('\n').filter((l) => l.trim() !== rawLine.trim());
  fs.writeFileSync(AKUN_FILE, lines.join('\n'));
}

async function loginAccount(account, index, total) {
  const { email, password, raw } = account;
  console.log(`\n=== Account ${index + 1}/${total}: ${email} ===`);

  console.log('Launching browser...');
  const browser = await puppeteer.launch({
    headless: false,
    defaultViewport: null,
    args: [
      '--start-maximized',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-blink-features=AutomationControlled',
    ],
    ignoreDefaultArgs: ['--enable-automation'],
  });

  try {
    const pages = await browser.pages();
    const page = pages[0] || (await browser.newPage());

    // 1. Buka browser dan navigasi ke target URL
    console.log('Navigating to ' + TARGET_URL);
    await page.goto(TARGET_URL, { waitUntil: 'networkidle2', timeout: 30000 });

    // 2. Klik Provider > Antigravity
    if (!page.url().includes('/dashboard/providers/antigravity')) {
      console.log('Clicking Provider...');
      await page.waitForSelector(PROVIDER_SELECTOR, { visible: true, timeout: 15000 });
      await page.click(PROVIDER_SELECTOR);
      await sleep(1000);

      console.log('Clicking Antigravity...');
      await page.waitForSelector(ANTIGRAVITY_SELECTOR, { visible: true, timeout: 15000 });
      await page.click(ANTIGRAVITY_SELECTOR);
      await page.waitForFunction(() => window.location.pathname.includes('/antigravity'), {
        timeout: 10000,
      });
      await sleep(1000);
    }

    // 3. Klik Add
    console.log('Clicking Add...');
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

    // 4. Klik I Understand, Continue
    console.log('Clicking I Understand, Continue...');
    await page.waitForFunction(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      return buttons.some((b) => b.innerText.includes('I Understand, Continue'));
    }, { timeout: 15000 });

    const newTargetPromise = browser.waitForTarget(
      (target) => target.url().includes('accounts.google.com'),
      { timeout: 30000 }
    );

    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const btn = buttons.find((b) => b.innerText.includes('I Understand, Continue'));
      if (btn) btn.click();
    });

    // 5. Tab baru terbuka (Google Login)
    console.log('Waiting for new tab (Google Login)...');
    const newTarget = await newTargetPromise;
    const newTab = await newTarget.page();
    await newTab.bringToFront();

    // 6. Isi email > klik Next
    console.log('Typing email: ' + email);
    await newTab.waitForSelector(EMAIL_SELECTORS.join(', '), { visible: true, timeout: 20000 });
    await sleep(500);
    await newTab.type(EMAIL_SELECTORS[0], email, { delay: 25 });
    await sleep(500);

    console.log('Clicking Next (email)...');
    const nextClicked = await clickFirst(newTab, EMAIL_NEXT_SELECTORS);
    if (!nextClicked) await newTab.keyboard.press('Enter');

    // 7. Isi password > klik Next
    console.log('Waiting for password field...');
    await sleep(2000);
    let pwdInput = null;
    for (let attempt = 0; attempt < 15; attempt++) {
      for (const sel of PASSWORD_SELECTORS) {
        try {
          pwdInput = await newTab.waitForSelector(sel, { visible: true, timeout: 2000 });
          if (pwdInput) break;
        } catch {}
      }
      if (pwdInput) break;
      await sleep(1000);
    }
    if (!pwdInput) throw new Error('Password field not found');

    console.log('Typing password...');
    await sleep(500);
    await pwdInput.type(password, { delay: 25 });
    await sleep(500);

    console.log('Clicking Next (password)...');
    const pwdNextClicked = await clickFirst(newTab, PASSWORD_NEXT_SELECTORS);
    if (!pwdNextClicked) await newTab.keyboard.press('Enter');

    // 8 & 9. Klik I Understand & Klik Login / Allow
    console.log('Waiting for consent / login approval...');
    let success = false;
    const t0 = Date.now();

    while (Date.now() - t0 < 45000) {
      if (newTab.isClosed()) {
        success = true;
        break;
      }

      try {
        const u = newTab.url();
        if (u.includes('/callback') || u.startsWith(TARGET_URL)) {
          success = true;
          break;
        }
      } catch {}

      try {
        await newTab.evaluate(() => window.scrollBy(0, 300));
      } catch {}

      // Klik I Understand jika ada
      if (await clickFirst(newTab, I_UNDERSTAND_SELECTORS)) {
        console.log('Clicking I Understand...');
        await sleep(2000);
        continue;
      }

      // Klik Login / Allow jika ada
      if (await clickFirst(newTab, LOGIN_SELECTORS)) {
        console.log('Clicking Login / Allow...');
        await sleep(2000);
        continue;
      }

      await sleep(1000);
    }

    if (!success) {
      if (newTab.isClosed()) {
        success = true;
      } else {
        const u = newTab.url();
        if (u.includes('/callback') || u.startsWith(TARGET_URL)) success = true;
      }
    }

    if (!success) throw new Error('OAuth completion timeout');

    // 10. Akun berhasil > dihapus dari akun.txt
    console.log(`Account ${index + 1} login successful!`);
    removeAccount(raw);
    console.log('Removed from akun.txt: ' + email);
    return true;
  } catch (err) {
    console.error(`Failed ${email}: ${err.message}`);
    return false;
  } finally {
    // 11. Browser ditutup
    console.log('Browser closed.');
    try {
      await browser.close();
    } catch {}
  }
}

(async () => {
  const accounts = readAccounts();
  const total = accounts.length;
  console.log('Total accounts: ' + total);

  if (total === 0) {
    console.log('No accounts found in akun.txt');
    return;
  }

  for (let i = 0; i < total; i++) {
    const current = readAccounts();
    if (current.length === 0) {
      console.log('All accounts added!');
      break;
    }

    await loginAccount(current[0], i, total);

    // Delay 3 detik sebelum akun berikutnya
    if (i < total - 1) {
      console.log('Delay 3 seconds before next account...');
      await sleep(3000);
    }
  }

  console.log('\nAll ' + total + ' accounts processed!');
})();
