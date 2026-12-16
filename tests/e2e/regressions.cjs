const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../apps/web/dist');
const url = 'https://hollyplay.test/';

async function checkDeckMotion(page) {
  const viewport = page.viewportSize();
  const deck = page.locator('#hp-deck');
  await page.locator('#settings').click();
  await deck.locator('.hp-stage[style]').waitFor();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const [start, middle, end] = await deck.evaluate(async (panel) => {
      const frame = () => new Promise(requestAnimationFrame);
      const bounds = () => {
        const { height, bottom } = panel.getBoundingClientRect();
        return { height, bottom };
      };
      const stage = panel.querySelector('.hp-stage');
      await frame();
      await frame();
      await Promise.all(stage.getAnimations().map((a) => a.finished));
      const start = bounds();
      panel.querySelectorAll('.hp-tabs button')[1].click();
      await frame();
      await frame();
      const resize = stage.getAnimations().find((a) => a.transitionProperty === 'height');
      if (!resize) throw new Error('Missing settings height transition');
      resize.pause();
      resize.currentTime = resize.effect.getComputedTiming().duration / 4;
      const middle = bounds();
      resize.finish();
      return [start, middle, bounds()];
    });
    assert.ok(start.height < middle.height && middle.height < end.height);
    assert.ok([middle, end].every((r) => Math.abs(r.bottom - start.bottom) < 1));
    await page.keyboard.press('PageDown');
    await page.keyboard.press('PageDown');
    await deck.locator('.hp-content[data-page="0"] button:focus').waitFor();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.keyboard.press('PageDown');
    await deck.locator('.hp-content[data-page="1"]').waitFor();
    assert.equal(await deck.evaluate((panel) => panel.getAnimations({ subtree: true }).length), 0);
    await page.keyboard.press('PageUp');
  }
  await page.keyboard.press('Escape');
  await page.setViewportSize(viewport);
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({
      locale: 'fr-FR',
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(7500);
    const nginx = fs.readFileSync(
      path.resolve(__dirname, '../../apps/infrastructure/app/ui-nginx.conf'),
      'utf8',
    );
    // Trial the candidate policy as enforced on the isolated portal.
    const policy = nginx
      .match(/Content-Security-Policy-Report-Only "([^"]+)"/)[1]
      .replace('${portal_hostname}', 'hollyplay.test');
    await page.addInitScript({ path: require.resolve('axe-core/axe.min.js') });
    await page.addInitScript(() => {
      window.violations = [];
      document.addEventListener('securitypolicyviolation', (e) =>
        window.violations.push(e.effectiveDirective),
      );
      navigator.getGamepads = () =>
        window.pad ? [{ id: 'Simulated', axes: [0, 0], buttons: [{ pressed: true }] }] : [];
    });
    const checkScreen = async () => {
      const issues = await page.evaluate(async () =>
        (
          await window.axe.run({
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
          })
        ).violations.map((v) => v.id),
      );
      assert.deepEqual(issues, []);
      assert.deepEqual(await page.evaluate(() => window.violations), []);
    };
    let mode = 'normal',
      desktop = true,
      size = 5;
    const claims = [],
      errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.route('**/*', (route) => {
      const req = route.request(),
        uri = new URL(req.url()).pathname;
      const json = (data, status = 200) => route.fulfill({ json: data, status });
      if (uri === '/')
        return route.fulfill({
          contentType: 'text/html',
          headers: { 'Content-Security-Policy': policy },
          body: fs
            .readFileSync(path.join(root, 'hollygaming.html'), 'utf8')
            .replace(/\x24\{\w+\}/g, 'true'),
        });
      if (/^\/[a-z0-9._-]+\.(js|css|svg)$/.test(uri))
        return route.fulfill({ path: path.join(root, uri) });
      if (uri === '/api/auth/config') return json({ client: 'fake', nonce: 'test' });
      if (mode === 'expired' && uri.startsWith('/api/')) return json({}, 401);
      if (uri === '/api/user' && mode === 'suspended') return;
      if (uri === '/api/user' && mode === 'denied') return json({}, 403);
      if (uri === '/api/user')
        return mode === 'unavailable'
          ? json({}, 503)
          : json({
              id: 1,
              name: 'Camille',
              email: 'camille@example.test',
              admin: true,
              status: 'active',
              created: 1700000000,
            });
      if (uri === '/api/admin/users')
        return json([{ id: 2, name: 'Sam', email: 'sam@example.test', status: 'pending' }]);
      if (uri === '/api/admin/notifications')
        return desktop === null ? json({}, 503) : json({ desktop });
      if (uri === '/api/account/sessions') return json({ others: 1 });
      if (uri === '/api/role') return json({ role: { permissions: {}, default_settings: {} } });
      if (uri === '/api/library.json')
        return json(
          Array.from({ length: size }, (_, i) => ({
            id: String(i + 1),
            title: 'Jeu ' + (i + 1),
            catalogRank: i,
            installed: true,
            genres: i === 1 ? 'Action' : ['Sport'],
            playable: i !== 2,
          })),
        );
      if (uri === '/api/seat') {
        if (req.method() === 'POST') {
          claims.push(req.postDataJSON().id);
          if (mode === 'network') return route.abort();
          if (mode === 'conflict') return json({ reason: 'owner-deny' }, 409);
          return json({}, mode === 'forbidden' ? 403 : 503);
        }
        if (mode === 'slow')
          return new Promise((r) => setTimeout(r, 5600)).then(() => json({ state: 'stopped' }));
        return json({ state: 'stopped', clients: 0 });
      }
      return route.abort();
    });
    await page.goto(url);
    const first = page.locator('.game').first();
    await first.waitFor();
    await checkDeckMotion(page);
    await first.focus();
    await page.locator('.game').nth(1).hover();
    await page.keyboard.press('Enter');
    await page
      .locator('#panel')
      .getByText(/Service indisponible.*Vérifie/)
      .waitFor();
    assert.deepEqual(claims, ['1']);
    await page.keyboard.press('Escape');
    for (const [input, response, label] of [
      ['Space', 'forbidden', /Accès refusé/],
      ['pad', 'conflict', /a refusé la demande/],
      ['Enter', 'network', /Connexion interrompue.*Vérifie/],
    ]) {
      mode = response;
      await first.focus();
      await page.locator('.game').nth(1).hover();
      if (input === 'pad')
        await page.evaluate(() => {
          window.pad = true;
        });
      else await page.keyboard.press(input);
      await page.locator('#panel').getByText(label).waitFor();
      await page.evaluate(() => {
        window.pad = false;
      });
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(claims, ['1', '1', '1', '1']);
    claims.length = 0;
    mode = 'normal';
    await page.locator('.game').nth(2).focus();
    await first.hover();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.deepEqual(claims, []);
    await page.goto(url + '#admin');
    await page.getByText('sam@example.test').waitFor();
    await page.getByText(/Agent connecté/).waitFor();
    await checkScreen();
    const refresh = page.getByRole('button', { name: 'Actualiser' });
    desktop = false;
    await refresh.click();
    await page.getByText(/Agent hors ligne/).waitFor();
    desktop = null;
    await refresh.click();
    await page.getByText(/État inconnu/).waitFor();
    mode = 'expired';
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.locator('#welcome').waitFor();
    assert.equal(await page.locator('.profile-member,.game,#account-page').count(), 0);
    assert.ok(!(await page.locator('body').innerText()).includes('sam@example.test'));
    mode = 'denied';
    await page.goto(url);
    await page.getByText('Accès refusé.').waitFor();
    mode = 'suspended';
    await page.reload();
    await page.getByText('Bibliothèque indisponible').waitFor({ timeout: 11500 });
    mode = 'unavailable';
    await page.goto(url);
    await page.getByText('Bibliothèque indisponible').waitFor();
    mode = 'normal';
    await page.reload();
    for (const pref of ['null', '[]', '{', '{"favorites":42,"recent":false}']) {
      await page.evaluate((value) => localStorage.setItem('hollyplay.library.1', value), pref);
      await page.reload();
      await first.waitFor();
    }
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Unavailable', 'SecurityError');
        },
      });
    });
    await page.reload();
    await first.waitFor();
    mode = 'expired';
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('#welcome').waitFor();
    assert.equal(await page.locator('.game,#account-page').count(), 0);
    assert.doesNotMatch(await page.locator('body').ariaSnapshot(), /Camille|Jeu 1/);
    mode = 'normal';
    await page.reload();
    await first.waitFor();
    await checkScreen();
    const account = page.locator('#account');
    assert.match(await account.getAttribute('aria-label'), /^Camille/);
    await account.focus();
    await page.keyboard.press('f');
    assert.equal(await page.locator('#favorite').getAttribute('aria-pressed'), 'false');
    await page.setViewportSize({ width: 320, height: 640 });
    await page.locator('#search').click();
    const search = page.locator('#options input');
    assert.equal(
      await search.evaluate((el) => getComputedStyle(el, '::placeholder').color),
      'rgb(215, 212, 228)',
    );
    await checkScreen();
    for (const term of ['', 'Jeu']) {
      await search.fill(term);
      await search.press('Enter');
      await page.locator('#options button:focus').waitFor();
    }
    assert.deepEqual(claims, []);
    await page.keyboard.press('Escape');
    mode = 'slow';
    size = 2000;
    await page.reload();
    await page.getByText('PC disponible', { exact: true }).waitFor({ timeout: 7000 });
    assert.ok((await page.locator('.game').count()) < 60);
    await page.locator('#games').evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    const nearEnd = page.locator('.game[aria-label="Jeu 1999"]');
    await nearEnd.focus();
    await page.keyboard.press('ArrowRight');
    await page.locator('.game[aria-label="Jeu 2000"][aria-current]').waitFor();
    await first.waitFor();
    assert.deepEqual(errors, []);
    console.log(
      'PASS access, mixed input, failures, presence, CSP, accessibility and 2000-game navigation',
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
