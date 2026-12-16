// Run in Chrome with the same Playwright installation as library.cjs. No external requests.
const { chromium } = require(process.env.HOLLYGAMING_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const app = path.resolve(__dirname, '../../apps/web/dist');
const translations = require('../../apps/worker/catalog-fr.json');
const title = 'The Elder Scrolls V: Skyrim Special Edition';
const rows = [
  {
    id: '489830',
    title,
    hero: 'hero.jpg',
    cover: 'cover.jpg',
    logo: 'logo.png',
    summary: 'Explore Skyrim.',
    translations: translations['489830'],
    lastPlayed: 1720000000,
    playable: true,
    installed: true,
  },
  {
    id: '553850',
    title: 'HELLDIVERS 2',
    cover: 'base.jpg',
    artwork: { fr: { cover: '553850-fr-cover.jpg' } },
    playable: false,
  },
];

async function check(browser, locale) {
  const page = await browser.newPage({ locale, reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);
  const french = locale.startsWith('fr');
  const lang = french ? 'fr' : 'en';
  const errors = [];
  let active = false;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url()),
      uri = url.pathname;
    const send = (json) => route.fulfill({ json });
    if (uri === '/hollygaming.html')
      return route.fulfill({
        contentType: 'text/html',
        body: require('node:fs')
          .readFileSync(path.join(app, uri), 'utf8')
          .replace(/\$\{\w+\}/g, 'true'),
      });
    if (uri === '/api/user')
      return active
        ? send({ id: 1, name: 'Owner', status: 'active', admin: true })
        : route.fulfill({ status: 401, json: {} });
    if (uri === '/api/auth/config') return send({ client: 'test', nonce: 'test' });
    if (uri === '/gsi/client')
      return route.fulfill({
        contentType: 'application/javascript',
        body:
          'window.google={accounts:{id:{initialize(){},renderButton(el,o){el.textContent="' +
          url.searchParams.get('hl') +
          '/" + o.locale}}}}',
      });
    if (uri === '/api/library.json') return send(rows);
    if (uri === '/api/role') return send({ role: { permissions: {}, default_settings: {} } });
    if (uri === '/api/seat') return send({ mine: true, state: 'running' });
    if (uri === '/api/game-session') return send({ state: 'running' });
    if (uri === '/api/game-window') return send({ id: '489830', instance: 'test' });
    if (uri === '/api/hosts')
      return send({ hosts: [{ name: 'HollyGaming POC', paired: 'Paired', host_id: 7 }] });
    if (uri === '/api/apps') return send({ apps: [{ title, app_id: 42 }] });
    if (uri.startsWith('/api/art/'))
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>',
      });
    if (/^\/[a-z0-9._-]+\.(js|html|css|svg)$/.test(uri))
      return route.fulfill({ path: path.join(app, uri) });
    return route.abort();
  });
  const url = 'https://hollyplay.test/hollygaming.html';
  await page.goto(url);
  await page.locator('#welcome').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), lang);
  assert.equal(await page.locator('#welcome h1').innerText(), french ? 'Bienvenue' : 'Welcome');
  await page
    .locator('#google-login')
    .getByText(lang + '/' + lang)
    .waitFor();
  active = true;
  await page.reload();
  await page.locator('.game').first().waitFor();
  assert.equal(await page.title(), french ? 'HollyPlay · Bibliothèque' : 'HollyPlay · Library');
  assert.equal(
    await page.locator('#search').getAttribute('aria-label'),
    french ? 'Rechercher' : 'Search',
  );
  assert.equal(
    await page.locator('.game').first().getAttribute('aria-label'),
    french ? rows[0].translations.fr.title : title,
  );
  assert.equal(
    await page.locator('.game img').nth(1).getAttribute('src'),
    '/api/art/553850/' + (french ? '553850-fr-cover.jpg' : 'base.jpg'),
  );
  assert.equal(await page.locator('.localized-cover').count(), french ? 1 : 0);
  await page.getByRole('button', { name: french ? 'Reprendre' : 'Resume', exact: true }).waitFor();
  await page.click('#game-info');
  assert.equal(
    await page.locator('#options p[lang]').textContent(),
    french ? rows[0].translations.fr.summary : rows[0].summary,
  );
  const data = await page.evaluate(async () => {
    const { localizeGame } = await import('/catalog-locale.js');
    return localizeGame({
      id: '123',
      title: 'Example',
      summary: 'Original',
      genres: ['Shooter'],
      artwork: { en: { logo: '123-en-logo.png' } },
    });
  });
  assert.equal(data.logo, '123-en-logo.png');
  assert.equal(data.summaryLanguage, 'en');
  assert.deepEqual(data.genres, [french ? 'Tir' : 'Shooter']);
  assert.deepEqual(errors, []);
  console.log('PASS', locale, '→', lang, 'login, library, art, game details, resume by original title');
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const locale of ['en-US', 'fr-CA', 'de-DE']) await check(browser, locale);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
