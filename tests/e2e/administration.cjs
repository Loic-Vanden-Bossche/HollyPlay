// Standalone interface test. All requests stay in Playwright.
const { chromium } = require(process.env.HOLLYGAMING_PLAYWRIGHT || 'playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../apps/web/dist');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ locale: 'fr-FR', reducedMotion: 'reduce' });
    page.setDefaultTimeout(4500);
    await page.addInitScript(() => {
      let subscription = null;
      const pushManager = {
        getSubscription: async () => subscription,
        subscribe: async () => {
          subscription = {
            endpoint: 'https://fcm.googleapis.com/fake',
            toJSON: () => ({ endpoint: subscription.endpoint }),
            unsubscribe: async () => {
              subscription = null;
            },
          };
          return subscription;
        },
      };
      Object.defineProperty(navigator, 'serviceWorker', {
        value: { register: async () => ({ pushManager }), ready: Promise.resolve({ pushManager }) },
      });
      Notification.requestPermission = async () => 'granted';
      const pad = {
        id: 'DualSense',
        connected: true,
        axes: [0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
      };
      navigator.getGamepads = () => [pad];
      window.pressPad = async (n) => {
        pad.buttons[n].pressed = true;
        await new Promise(requestAnimationFrame);
        pad.buttons[n].pressed = false;
        await new Promise(requestAnimationFrame);
      };
    });
    const press = async (n) => page.evaluate((index) => window.pressPad(index), n);
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    let admin = false,
      status = 'pending',
      live = false,
      clients = 0,
      reserved = false,
      hostState = 'running',
      stops = 0;
    const connectedAt = Date.now() - 150000;
    await page.route('**/*', (route) => {
      const req = route.request(),
        uri = new URL(req.url()).pathname;
      const send = (json) => route.fulfill({ json });
      if (uri === '/hollygaming.html')
        return route.fulfill({
          contentType: 'text/html',
          body: require('node:fs')
            .readFileSync(path.join(root, uri), 'utf8')
            .replace(/data-session="[^"]+"/, 'data-session="true"'),
        });
      if (uri === '/api/admin/notifications') {
        assert.ok(admin);
        if (req.method() === 'GET') return send({ publicKey: 'test', desktop: true });
        const data = req.postDataJSON();
        assert.equal(data.endpoint, 'https://fcm.googleapis.com/fake');
        if (!data.remove && !data.status) assert.equal(data.lang, 'fr');
        return send({ enabled: !data.remove });
      }
      if (uri === '/api/game-session/stop') {
        assert.equal(req.headers()['x-hollyplay-seat'], 'confirmation');
        stops++;
        hostState = 'stopped';
        live = false;
        return send({ state: hostState });
      }
      if (uri === '/api/user')
        return send({
          id: admin ? 1 : 2,
          name: admin ? 'Jane Doe' : 'Sam Lee',
          email: admin ? 'owner@gmail.com' : 'player@example.com',
          picture: 'https://lh3.googleusercontent.com/a/test',
          created: 1700000000,
          status: admin ? 'active' : status,
          admin,
        });
      if (uri === '/api/account/sessions') return send({ others: 1 });
      if (uri === '/a/test')
        return route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><circle cx="24" cy="24" r="20" fill="blue"/></svg>',
        });
      if (uri === '/api/admin/users') {
        assert.ok(admin);
        if (req.method() === 'POST') {
          const data = req.postDataJSON();
          assert.equal(data.id, 2);
          status = data.status;
        }
        return send([{ id: 2, name: 'Sam Lee', email: 'player@example.com', status }]);
      }
      if (uri === '/api/library.json')
        return send([
          {
            title: 'Game',
            id: '730',
            playable: true,
            installed: true,
            saveMode: 'shared',
            catalogRank: 1,
          },
          ...(admin
            ? []
            : [
                {
                  title: 'It Takes Two',
                  id: 'ea16050355',
                  playable: true,
                  installed: true,
                  saveMode: 'shared',
                  catalogRank: 0,
                },
              ]),
        ]);
      if (uri === '/api/seat' && req.method() === 'POST')
        return route.fulfill({ status: 409, json: { reason: 'profile' } });
      if (uri === '/api/seat')
        return send({
          live,
          appId: live ? 1 : null,
          hostId: 7,
          state: hostState,
          clients,
          revision: 'confirmation',
          ...(admin && (live || reserved)
            ? {
                player: 'Sam Lee',
                playerId: 2,
                email: 'player@example.com',
                picture: 'https://lh3.googleusercontent.com/a/test',
                title: 'Game',
                connectedAt: live ? connectedAt : undefined,
              }
            : {}),
        });
      if (uri === '/api/role') return send({ role: { permissions: {}, default_settings: {} } });
      if (/^\/[a-z0-9._-]+\.(js|html|css|svg)$/.test(uri))
        return route.fulfill({ path: path.join(root, uri) });
      return route.abort();
    });
    const url = 'https://hollyplay.test/hollygaming.html';
    await page.goto(url);
    await page.getByText('Accès en attente').waitFor();
    assert.equal(await page.locator('#library').isVisible(), false);
    admin = true;
    await page.goto(url);
    const button = (name) => page.getByRole('button', { name, exact: true });
    await page.locator('#account img').waitFor();
    await page.locator('#account img').evaluate((img) => img.decode());
    await page.locator('#account').click();
    await page.locator('#account-page h1', { hasText: 'Jane Doe' }).waitFor();
    assert.equal(await page.locator('#account-page img').getAttribute('referrerpolicy'), 'no-referrer');
    assert.equal(await page.locator('#account-page img').evaluate((img) => img.naturalWidth), 48);
    await press(5);
    await page.locator('.profile-host').waitFor();
    await press(4);
    await page.locator('.profile-id').waitFor();
    await press(13);
    await press(0);
    await page.locator('#hp-deck[open]').waitFor();
    await press(1);
    await page.locator('#hp-deck[open]').waitFor({ state: 'hidden' });
    await press(1);
    await page.locator('#library').waitFor();
    await page.goto(url + '?admin=1');
    const end = button('Fermer la session de jeu');
    const expectState = async (value, active = false) => {
      await page.locator('.session-summary[data-activity="' + value + '"]').waitFor();
      assert.equal(await end.count(), active ? 1 : 0, value);
    };
    await button('Bureau de jeu Windows').waitFor();
    await page.getByRole('button', { name: /Activer les notifications/ }).click();
    await page.getByRole('button', { name: /Désactiver les notifications/ }).click();
    await page.getByText('Notifications désactivées sur cet appareil.').waitFor();
    await expectState('idle', true);
    reserved = true;
    await button('Actualiser').click();
    await expectState('reserved', true);
    assert.equal(await page.locator('.session-detail').count(), 0);
    reserved = false;
    clients = 1;
    await button('Actualiser').click();
    await expectState('native', true);
    clients = 0;
    await button('Actualiser').click();
    await expectState('idle', true);
    await page.locator('.profile-member').getByRole('button', { name: 'Approuver' }).click();
    await page.locator('#panel').getByRole('button', { name: 'Approuver' }).click();
    await page.locator('.profile-member small', { hasText: 'Approuvé' }).waitFor();
    assert.equal(status, 'active');
    live = true;
    await button('Actualiser').click();
    await button('Observer en lecture seule').waitFor();
    await expectState('web', true);
    await page.locator('.profile-live b', { hasText: 'Sam Lee' }).waitFor();
    await page.locator('.profile-live img').waitFor();
    await page.locator('.profile-live span', { hasText: 'player@example.com' }).waitFor();
    await page.locator('.session-detail', { hasText: 'Game' }).waitFor();
    await page.locator('.session-detail', { hasText: 'Connecté depuis' }).waitFor();
    await page.locator('.profile-member .session-indicator', { hasText: 'En jeu' }).waitFor();
    assert.equal(await button('Bureau de jeu Windows').count(), 0);
    await page.goto(url);
    await page.locator('#session-link', { hasText: 'Sam Lee' }).waitFor();
    await page.locator('.game').first().focus();
    await press(13);
    await press(0);
    await button('Observer en lecture seule').waitFor();
    await press(13);
    assert.equal(
      await button('Observer en lecture seule').evaluate((e) => e === document.activeElement),
      true,
    );
    await end.click();
    live = false;
    await button('Confirmer la fermeture').click();
    await page.getByText('La session a changé.', { exact: false }).waitFor();
    assert.equal(stops, 0);
    await page.keyboard.press('Escape');
    await expectState('idle', true);
    await button('Bureau de jeu Windows').waitFor();
    assert.equal(await page.locator('.profile-member .session-indicator').count(), 0);
    live = true;
    await button('Actualiser').click();
    await expectState('web', true);
    await end.click();
    await button('Confirmer la fermeture').click();
    await page.getByText('Session fermée.').waitFor();
    await page.keyboard.press('Escape');
    await expectState('free');
    assert.equal(stops, 1);
    hostState = 'running';
    reserved = true;
    await button('Actualiser').click();
    await expectState('reserved', true);
    await button('Bureau de jeu Windows').click();
    await page.getByText('Windows est encore ouvert sur un autre profil.', { exact: false }).waitFor();
    await page.locator('#panel').getByRole('button', { name: 'Fermer la session de jeu' }).click();
    await button('Confirmer la fermeture').click();
    await page.getByText('Session fermée.').waitFor();
    await page.keyboard.press('Escape');
    await expectState('free');
    assert.equal(stops, 2);
    reserved = false;
    hostState = 'running';
    live = true;
    admin = false;
    await page.goto(url);
    await page.locator('.game').first().waitFor();
    assert.deepEqual(await page.locator('.game span').allTextContents(), ['It Takes Two', 'Game']);
    await page.locator('#account').click();
    assert.equal(await page.locator('#session-link').count(), 0);
    await page.locator('.profile-id').waitFor();
    assert.equal(await page.locator('[data-view=admin]').count(), 0);
    await page.keyboard.press('Escape');
    await page.locator('#play').click();
    await button('Jouer sur le compte partagé').waitFor();
    assert.equal(await page.locator('#native').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log(
      'PASS Google avatar, account controller navigation, pending, admin approval, spectator entry point and shared-game consent',
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
