// Run with Node and Playwright installed. All requests are intercepted, including Wake-on-LAN.
const { chromium } = require(process.env.HOLLYGAMING_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = path.resolve(__dirname, '../../apps/web/dist');
const library = [
  {
    id: 'larpcity',
    title: 'GTA VI - LarpCity',
    hero: 'larpcity-hero.jpg',
    installed: true,
    playable: true,
    lastPlayed: 300,
    catalogRank: 1,
  },
  {
    id: '489830',
    title: 'The Elder Scrolls V: Skyrim Special Edition',
    installed: true,
    playable: true,
    lastPlayed: 200,
    catalogRank: 0,
    saveMode: 'profile',
    year: 2016,
  },
  { id: '3', title: 'Zebra', installed: false, playable: false, lastPlayed: 0 },
  {
    id: '4',
    title: 'Museum',
    installed: false,
    playable: false,
    // A more recently played archive title must stay behind every installed game.
    lastPlayed: 500,
    year: 2021,
    developer: 'Studio',
    summary: 'Test summary',
    igdbId: 123,
  },
  { id: '5', title: 'Alpha', installed: false, playable: false, lastPlayed: 0 },
];

async function checkConsoleLayout(page) {
  for (const [width, height] of [
    [844, 390],
    [568, 320],
    [320, 568],
    [390, 844],
    [740, 630],
    [1024, 640],
    [1280, 720],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    // Chromium can report the new innerHeight before media and container queries settle.
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await page.waitForFunction(
      () => {
        const title = document.querySelector('#details h1');
        return title.clientHeight > 0 && title.scrollHeight <= title.clientHeight + 1;
      },
      null,
      { timeout: 2000 },
    );
    const problems = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      const issues = [];
      window.scrollTo(0, 1000);
      if (scrollY || document.documentElement.scrollHeight > innerHeight) issues.push('page scroll');
      const shelf = document.querySelector('#games');
      if (shelf.scrollHeight > shelf.clientHeight) issues.push('vertical shelf scroll');
      for (const card of shelf.children) {
        if (Math.abs(card.offsetHeight - card.offsetWidth * 1.5) > 1) issues.push('cover ratio');
      }
      let bottom = 0;
      for (const selector of ['header', '#details h1', '#details p', '.actions', '#shelf', 'footer']) {
        const box = rect(selector);
        if (!box.height && selector === 'footer') continue;
        if (!box.height || box.top < bottom - 1 || box.bottom > innerHeight + 1) issues.push(selector);
        bottom = box.bottom;
      }
      return issues;
    });
    assert.deepEqual(problems, [], 'Console layout at ' + width + '×' + height);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

async function test() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ locale: 'fr-FR', reducedMotion: 'reduce' });
    page.setDefaultTimeout(9000);
    const commands = [];
    const claims = [];
    let finishStartup;
    const startup = new Promise((resolve) => {
      finishStartup = resolve;
    });
    const errors = [];
    let state = 'offline',
      signedIn = false,
      current = 0;
    let adminDesktop = null,
      busy = false;
    let area = null,
      canFocus = false,
      restores = 0,
      quits = 0,
      plays = 0;
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      const pad = {
        id: 'DualSense',
        connected: true,
        axes: [0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
      };
      navigator.getGamepads = () => [pad];
      window.press = async (i) => {
        pad.buttons[i].pressed = true;
        await new Promise(requestAnimationFrame);
        pad.buttons[i].pressed = false;
        await new Promise(requestAnimationFrame);
      };
    });
    const press = async (...keys) => {
      for (const key of keys) await page.evaluate((i) => window.press(i), key);
    };
    await page.route('**/*', (route) => {
      const uri = new URL(route.request().url()).pathname;
      const send = (json, status = 200) => route.fulfill({ json, status });
      if (route.request().method() === 'POST' && uri.startsWith('/api/game-session/'))
        commands.push(uri.split('/').pop());
      if (/^\/hp-[\w-]+\.js$/.test(uri)) return route.fulfill({ path: path.join(app, uri) });
      switch (uri) {
        case '/locale.js':
        case '/quality.js':
        case '/catalog-locale.js':
        case '/launch.js':
        case '/brand.css':
        case '/account.css':
        case '/hollyplay.svg':
        case '/game.js':
          return route.fulfill({ path: path.join(app, uri) });
        case '/api/game-window':
          return send({ id: 'larpcity', instance: 'test-123', area, canFocus });
        case '/api/game-window/focus':
          assert.deepEqual(route.request().postDataJSON(), { instance: 'test-123' });
          restores++;
          if (restores === 4 || restores === 5) area = [0, 0, 1, 1];
          return send({});
        case '/api/game-window/quit':
          assert.equal(new URL(route.request().url()).searchParams.get('instance'), 'test-123');
          quits++;
          return send({ closed: true });
        case '/':
        case '/stream.html':
          return route.fulfill({
            contentType: 'text/html',
            body: fs
              .readFileSync(path.join(app, uri === '/' ? 'hollygaming.html' : 'stream.html'), 'utf8')
              .replace(/\$\{\w+\}/g, 'true')
              .replace(/%\{[^\n]+/g, ''),
          });
        case '/viewer.js':
        case '/hollygaming.css':
        case '/deck.css':
        case '/deck.js':
        case '/library.js':
        case '/library.css':
        case '/controller.js':
        case '/session.js':
          return route.fulfill({ path: path.join(app, uri) });
        case '/api/user':
          return signedIn ? send({ name: 'Test', id: 1, status: 'active', admin: true }) : send({}, 401);
        case '/api/seat':
          if (route.request().method() === 'POST') claims.push(route.request().postDataJSON().id);
          return send({ mine: true, state, busy, ...adminDesktop });
        case '/api/auth/config':
          return send({ client: 'test', nonce: 'test' });
        case '/api/auth/google':
          signedIn = true;
          return send({});
        case '/gsi/client':
          return route.fulfill({
            contentType: 'application/javascript',
            body: "window.google={accounts:{id:{initialize(o){this.options=o},renderButton(el){const b=document.createElement('button');b.type='button';b.textContent='Google';b.onclick=()=>this.options.callback({credential:'test'});el.append(b)}}}}",
          });
        case '/api/library.json':
          if (route.request().method() === 'POST') {
            plays++;
            return send({});
          }
          return send([...library].reverse());
        case '/api/role':
          return send({
            role: {
              default_settings: { videoSize: '1080p', bitrate: 18000 },
              permissions: { maximum_bitrate_kbps: 20000 },
            },
          });
        case '/api/game-session':
          return state === 'offline' ? send({}, 502) : send({ state });
        case '/api/game-session/wake':
          state = 'stopped';
          return send({}, 202);
        case '/api/game-session/start':
          return startup.then(() => {
            state = 'running';
            return send({ state });
          });
        case '/api/hosts':
          return send({ hosts: [{ name: 'HollyGaming POC', paired: 'Paired', host_id: 7 }] });
        case '/api/apps':
          return send({
            apps: [
              { title: 'Desktop', app_id: 77 },
              { title: library[0].title, app_id: 55 },
              { title: library[1].title, app_id: 22 },
            ],
          });
        case '/api/host':
          return send({ host: { current_game: current } });
        case '/stream.js':
          return route.fulfill({
            contentType: 'application/javascript',
            body: `window.playerStarted = true;
              import('/quality.js').then(async m => {
                window.profile = await m.prepareStream({permissions: {allow_codec_h264: true}, default_settings: {}});
              });`,
          });
        case '/config.js':
        case '/dualsense.js':
          return route.fulfill({ body: '', contentType: 'application/javascript' });
        default:
          return route.abort();
      }
    });
    await page.goto('https://hollyplay.test/');
    await page.locator('#welcome').waitFor();
    await page.locator('#google-login button').click();
    await page.locator('.game').first().waitFor();
    assert.deepEqual(
      await page.locator('.game span').allTextContents(),
      library
        .slice(0, 2)
        .map((g) => g.title)
        .concat(['Museum', 'Alpha', 'Zebra']),
    );
    await press(15);
    assert.equal(await page.locator('#details h1').getAttribute('aria-label'), library[1].title);
    await checkConsoleLayout(page);
    await press(15, 0);
    assert.equal(await page.locator('#play').isDisabled(), true);
    assert.equal(await page.locator('#play').textContent(), 'Non installé');
    await page.keyboard.press('Enter');
    await press(2, 2);
    assert.equal(await page.locator('.game[aria-current] svg.lock').count(), 1);
    await press(12);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'favorite');
    await press(15, 0);
    await page.locator('#panel.game-sheet').waitFor();
    assert.equal(await page.locator('#options dd').filter({ hasText: 'Studio' }).count(), 1);
    await page.getByText('Test summary').waitFor();
    await press(1);
    await page.locator('#panel').waitFor({ state: 'hidden' });
    await page.keyboard.press('i');
    await page.locator('#panel.game-sheet').waitFor();
    await page.keyboard.press('Escape');
    await page.click('#search');
    await page.fill('input[type=search]', 'Zebra');
    await page.locator('.archive-result').click();
    assert.equal(await page.locator('.game[aria-current] span').textContent(), 'Zebra');
    await page.locator('.game[aria-current]').evaluate((b) => b.click());
    assert.deepEqual(commands, []);
    assert.equal(plays, 0);
    await press(14, 14, 14, 14);
    await press(16);
    await page.locator('#hp-deck').waitFor();
    await press(5);
    await page.getByText('Résolution', { exact: true }).waitFor();
    await page.waitForFunction(
      () =>
        document.querySelectorAll('.hp-choice .hp-auto').length === 7 &&
        [...document.querySelectorAll('.hp-choice strong')].every(
          (node) => !node.textContent.includes('…'),
        ),
    );
    assert.match(await page.locator('.hp-choice').nth(2).innerText(), /Mbit\/s/);
    assert.match(await page.locator('.hp-choice').nth(3).innerText(), /H\.264/);
    await press(15);
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage['hollyplay.stream.preferences.v1']).videoSize),
      '720p',
    );
    await press(14);
    await page.locator('.hp-choice').first().getByText('Auto').waitFor();
    await press(15);
    await page.getByText('Tout remettre en Auto').click();
    assert.equal(await page.locator('.hp-choice .hp-auto').count(), 7);
    assert.equal(await page.evaluate(() => localStorage['hollyplay.stream.preferences.v1']), '{}');
    await press(1);
    await press(15, 2, 4);
    assert.equal(await page.locator('.game').count(), 1);
    assert.equal(await page.locator('.game').getAttribute('aria-label'), library[1].title);
    await press(2, 1, 3, 1);
    await page.fill('input[type=search]', 'skyrim');
    assert.equal(await page.locator('#options button').count(), 1);
    await press(1);
    assert.deepEqual(commands, []);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.locator('.game').first().click();
    await page.locator('#hp-launch .hp-phase').getByText('Démarrage de la session Windows…').waitFor();
    for (const [width, height] of [
      [1574, 1070],
      [787, 535],
      [390, 844],
      [640, 360],
    ]) {
      await page.setViewportSize({ width, height });
      const overflow = await page.locator('#hp-launch').evaluate((panel) => {
        const zoom = panel.getAnimations({ subtree: true }).find((a) => a.animationName === 'hp-pan');
        zoom.pause();
        zoom.currentTime = zoom.effect.getTiming().duration;
        return [panel.scrollWidth - panel.clientWidth, panel.scrollHeight - panel.clientHeight];
      });
      assert.deepEqual(overflow, [0, 0], 'Launch dialog overflow at ' + width + '×' + height);
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    finishStartup();
    await page.waitForURL('**/stream.html*');
    assert.equal(new URL(page.url()).search, '?hostId=7&appId=55');
    assert.deepEqual(commands, ['wake', 'start']);
    await page.locator('#hp-menu img[src="/hollyplay.svg"]').waitFor({ state: 'attached' });
    await page.evaluate(() => {
      document.querySelector('#modal-parent').innerHTML =
        '<div class="modal-video-connect"><p>Setting new transport</p><div class="modal-video-connect-options"><button>Show Logs</button><button>Close</button></div></div>';
      document.querySelector('#modal-overlay').classList.remove('modal-disabled');
    });
    await page.locator('#hp-launch').waitFor();
    await page.evaluate(() => {
      document.querySelector('#modal-overlay').classList.add('modal-disabled');
      const video = document.createElement('video');
      Object.defineProperties(video, {
        videoWidth: { value: 1920 },
        videoHeight: { value: 1080 },
        readyState: { value: 4 },
        currentTime: { get: () => performance.now() / 1000 },
        getVideoPlaybackQuality: { value: () => ({ totalVideoFrames: performance.now() / 16 }) },
      });
      document.querySelector('#root').append(video);
    });
    await page.waitForTimeout(1800);
    assert.equal(await page.locator('#root').evaluate((e) => getComputedStyle(e).opacity), '0');
    assert.equal(plays, 0);
    assert.equal(restores, 0);
    canFocus = true;
    const restore = page.getByRole('button', { name: 'Restaurer la fenêtre du jeu' });
    await restore.waitFor({ timeout: 16000 });
    assert.equal(restores, 3);
    assert.equal(plays, 0);
    assert.equal(await page.locator('#root').evaluate((e) => getComputedStyle(e).opacity), '0');
    await press(14, 0);
    await page.locator('#hp-launch').waitFor({ state: 'hidden' });
    await page.waitForTimeout(100);
    assert.equal(plays, 1);
    assert.equal(restores, 4);
    const pointer = () => page.locator('#input').evaluate((node) => getComputedStyle(node).cursor);
    const localPointer = page.locator('.local-touch-cursor');
    await page.evaluate(() => {
      const marker = document.createElement('div');
      marker.className = 'local-touch-cursor';
      document.querySelector('#root').append(marker);
    });
    assert.equal(await pointer(), 'none');
    assert.equal(await localPointer.evaluate((node) => getComputedStyle(node).visibility), 'hidden');
    await page.mouse.move(350, 240);
    assert.notEqual(await pointer(), 'none');
    assert.equal(await localPointer.evaluate((node) => getComputedStyle(node).visibility), 'visible');
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('video')).cursor === 'none',
      null,
      { timeout: 3000 },
    );
    await page.mouse.move(355, 245);
    assert.notEqual(await pointer(), 'none');
    await press(0);
    assert.equal(await pointer(), 'none');
    await localPointer.evaluate((node) => node.remove());
    await page.evaluate(() => {
      window.sent = [];
      window.releases = 0;
      window.app = {
        getStream: () => ({ getInput: () => ({ raiseAllKeys: () => window.releases++ }) }),
      };
      for (const type of ['keydown', 'keyup'])
        document.addEventListener(type, (e) => window.sent.push(e.code));
      for (const key of [
        { code: 'MetaLeft' },
        { code: 'MetaRight' },
        { code: 'KeyR', metaKey: true },
        { code: 'Escape', ctrlKey: true },
        { code: 'Escape', altKey: true },
        { code: 'Tab', altKey: true },
        { code: 'KeyW' },
        { code: 'Tab' },
        { code: 'Escape' },
      ]) {
        for (const type of ['keydown', 'keyup'])
          document
            .querySelector('#input')
            .dispatchEvent(new KeyboardEvent(type, { ...key, bubbles: true, cancelable: true }));
      }
    });
    assert.deepEqual(await page.evaluate(() => window.sent), [
      'KeyW',
      'KeyW',
      'Tab',
      'Tab',
      'Escape',
      'Escape',
    ]);
    await page.evaluate(() => {
      const kb = document.createElement('div');
      kb.className = 'stream-keyboard-simulated';
      kb.innerHTML = '<button>WIN</button><button>SPACE</button><button>WIN</button>';
      document.querySelector('#root').append(kb);
    });
    assert.equal(await page.locator('.stream-keyboard-simulated button:disabled').count(), 2);
    assert.notEqual(await pointer(), 'none');
    await page.evaluate(() => document.querySelector('.stream-keyboard-simulated').remove());
    const beforeBlur = await page.evaluate(() => window.releases);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.locator('#hp-launch').waitFor();
    assert.ok((await page.evaluate(() => window.releases)) > beforeBlur);
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-menu')), true);
    await press(16);
    assert.equal(await page.locator('#hp-deck').isVisible(), false);
    area = null;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(1700);
    assert.equal(await page.locator('#root').evaluate((e) => getComputedStyle(e).opacity), '0');
    await page.locator('#hp-launch').waitFor({ state: 'hidden' });
    assert.equal(restores, 5);
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-menu')), false);
    await page.click('#hp-menu');
    await page.locator('#hp-deck').waitFor();
    assert.notEqual(await pointer(), 'none');
    await press(15, 15, 15, 15, 0);
    await page.getByText('Confirmer la sortie').waitFor();
    const cancel = page.locator('#hp-deck').getByRole('button', { name: 'Annuler', exact: true });
    const checkCancel = async () => {
      assert.equal(await cancel.evaluate((b) => b === document.activeElement), true);
      assert.equal(await cancel.locator('path').evaluate((p) => getComputedStyle(p).fill), 'none');
    };
    await checkCancel();
    await press(0);
    await page.getByRole('button', { name: 'Fermer la session Windows' }).click();
    await checkCancel();
    await cancel.click();
    assert.equal(quits, 0);
    await press(1);
    await page.keyboard.press('F2');
    await page.locator('#hp-deck').waitFor();
    await press(16);
    await page.locator('#hp-deck').waitFor({ state: 'hidden' });
    assert.deepEqual(
      await page.evaluate(async () => {
        const pad = navigator.getGamepads()[0];
        pad.buttons[8].pressed = pad.buttons[9].pressed = true;
        await new Promise(requestAnimationFrame);
        pad.buttons[8].pressed = pad.buttons[9].pressed = false;
        pad.buttons[2].pressed = true;
        const during = navigator.getGamepads()[0].buttons[2].pressed;
        pad.buttons[2].pressed = false;
        await window.press(1);
        pad.buttons[2].pressed = true;
        return [during, navigator.getGamepads()[0].buttons[2].pressed];
      }),
      [false, true],
    );
    // Release of the old WebSocket and Sunshine client can lag behind unload.
    const claimed = claims.slice();
    await page.keyboard.press('F2');
    await page.locator('#hp-deck').waitFor();
    await press(5);
    await page.locator('.hp-choice').first().click();
    await page.locator('.hp-choice').first().click();
    busy = true;
    await page.getByRole('button', { name: 'Reconnecter le flux' }).click();
    await page.getByText('Fermeture de la connexion précédente…').waitFor();
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(() => window.playerStarted), undefined);
    busy = false;
    await page.waitForFunction(() => window.profile?.videoSize === '1080p');
    // Simulate 12s without frames on both attempts. The second failure must
    // offer a temporary profile, not reload indefinitely or change preferences.
    const advance = async () => {
      await page.waitForTimeout(600);
      await page.evaluate(() => {
        const original = performance.now.bind(performance);
        performance.now = () => original() + 13000;
      });
    };
    await advance();
    await page.waitForURL(/reconnect=retry/);
    await page.waitForFunction(() => window.profile?.videoSize === '1080p');
    await advance();
    await page.getByRole('button', { name: 'Essayer en 720p' }).click();
    await page.waitForURL(/reconnect=safe/);
    await page.waitForFunction(
      () => window.profile?.videoSize === '720p' && window.profile.bitrate === 6000,
    );
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage['hollyplay.stream.preferences.v1']).videoSize),
      '1080p',
    );
    assert.equal(await page.locator('#root').evaluate((e) => getComputedStyle(e).opacity), '0');
    await page.evaluate(() => {
      const video = document.createElement('video');
      Object.defineProperties(video, {
        videoWidth: { value: 1280 },
        videoHeight: { value: 720 },
        readyState: { value: 4 },
        currentTime: { get: () => performance.now() / 1000 },
        getVideoPlaybackQuality: { value: () => ({ totalVideoFrames: performance.now() / 16 }) },
      });
      document.querySelector('#root').append(video);
    });
    await page.locator('#hp-launch').waitFor({ state: 'hidden' });
    assert.equal(new URL(page.url()).searchParams.has('reconnect'), false);
    assert.deepEqual(claims, claimed);
    assert.deepEqual(commands, ['wake', 'start']);
    assert.equal(quits, 0);
    current = 55;
    await page.goto('https://hollyplay.test/');
    await page.getByRole('button', { name: 'Reprendre', exact: true }).waitFor();
    await press(15, 0);
    await page.getByRole('button', { name: 'Changer de jeu' }).waitFor();
    await press(13, 0);
    await page.getByRole('button', { name: 'Annuler', exact: true }).waitFor();
    await press(0);
    await page.locator('#panel').waitFor({ state: 'hidden' });
    current = 0;
    await page.click('#quit-game');
    await page.locator('#panel').getByRole('button', { name: 'Quitter le jeu' }).click();
    await page.getByText('Jeu fermé.').waitFor();
    assert.equal(quits, 1);
    await press(1);
    await page.click('#native');
    await page.getByText('PC prêt. Sélectionne « Desktop »', { exact: false }).waitFor();
    assert.equal(claims.at(-1), 'desktop');
    assert.equal(new URL(page.url()).pathname, '/');
    assert.deepEqual(commands, ['wake', 'start']);
    adminDesktop = { live: true, state: 'running', hostId: 7, protectedDesktop: false };
    await page.goto(new URL('/stream.html?manage=1&hostId=7&appId=33', page.url()).href);
    await page.evaluate(() => {
      window.framesReceived = 100;
      const video = document.createElement('video');
      Object.defineProperties(video, {
        videoWidth: { value: 1920 },
        videoHeight: { value: 1080 },
        readyState: { value: 4 },
        getVideoPlaybackQuality: { value: () => ({ totalVideoFrames: window.framesReceived }) },
      });
      document.querySelector('#root').append(video);
    });
    const loader = page.locator('#hp-launch');
    await loader.waitFor({ state: 'hidden' });
    assert.notEqual(await pointer(), 'none');
    adminDesktop.protectedDesktop = true;
    await loader.getByText('Windows affiche un écran protégé', { exact: false }).waitFor();
    assert.equal(await page.locator('#root').evaluate((e) => getComputedStyle(e).opacity), '0');
    adminDesktop.protectedDesktop = false;
    await loader.getByText('Rétablissement du bureau Windows…').waitFor();
    await page.waitForTimeout(600);
    assert.ok(await loader.isVisible());
    await page.evaluate(() => {
      window.framesReceived += 3;
    });
    await loader.waitFor({ state: 'hidden' });
    // If the connection died while Windows was showing the prompt, try
    // reconnecting the owned desktop, without starting a new game or seat.
    adminDesktop.protectedDesktop = true;
    await loader.getByText('Windows affiche un écran protégé', { exact: false }).waitFor();
    adminDesktop = { live: false, state: 'running', clients: 0, protectedDesktop: false };
    await loader.getByText('Rétablissement du bureau Windows…').waitFor();
    await page.waitForEvent('framenavigated', {
      predicate: (frame) => frame === page.mainFrame(),
      timeout: 11000,
    });
    await page.waitForLoadState('domcontentloaded');
    assert.equal(new URL(page.url()).searchParams.get('manage'), '1');
    assert.ok(await page.evaluate(() => sessionStorage.getItem('hp.desktop.reconnect')));
    assert.deepEqual(commands, ['wake', 'start']);
    assert.deepEqual(errors, []);
    console.log(
      'PASS library, controller, offline wake, launch, resume, switch guard, native handoff and protected desktop recovery',
    );
  } finally {
    await browser.close();
  }
}
test().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
