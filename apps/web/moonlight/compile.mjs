// The pinned Moonlight release includes generated UniFFI/WASM bindings. Keep the
// upstream transport intact and adapt the browser input and settings boundaries.
// This is a build step. An upstream change must be reviewed before a release.
import ts from 'typescript';
import { audioOutput } from './audio.mjs';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Script } from 'node:vm';
import assert from 'node:assert/strict';
const source = readFileSync(process.argv[2], 'utf8');
assert.equal(
  createHash('sha256').update(source).digest('hex'),
  'acd9770269a852c6c7585d9dfcc7418985115a0e825c7841dbc3c2136b36011b',
  'Review Moonlight version and adapter',
);
const file = ts.createSourceFile('stream.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const changes = new Map();
function edit(id, start, end, text) {
  assert(!changes.has(id), 'Ambiguous adapter: ' + id);
  changes.set(id, { start, end, text });
}
function replace(id, node, text) {
  edit(id, node.getStart(), node.end, text);
}
function prepend(id, body, statement) {
  edit(id, body.getStart() + 1, body.getStart() + 1, statement);
}
function inspect(node) {
  // Retain the stock fallbacks on browsers without Web Audio. Prefer native
  // Opus decoding, then Moonlight's WASM decoder, with bounded playout.
  if (
    ts.isVariableDeclaration(node) &&
    node.name.getText() === 'iu' &&
    node.initializer?.getText().includes('pipes:[oa,ra,ia]')
  ) {
    const pipelines = node.initializer;
    assert(ts.isArrayLiteralExpression(pipelines) && pipelines.getText().includes('pipes:[oa,ea,Gs]'));
    const offset = pipelines.elements[1].getStart();
    edit(
      'audio-clock',
      offset,
      offset,
      '...((make)=>[{pipes:[oa,ra],output:make(ru,"audiosample")},' +
        '{pipes:[oa,ea],output:make(ru,"audiopcm")}])(' +
        audioOutput.toString() +
        '),',
    );
  }
  // Resolve before constructing the player. The pinned constructor merges its
  // final argument over both the server defaults and legacy mlSettings.
  if (ts.isNewExpression(node) && node.expression.getText() === 'bu') {
    const role = node.arguments[3];
    const options = node.arguments[4];
    assert(role.getText().endsWith('.role') && options.getText().includes('videoSizeCustom'));
    replace(
      'auto-settings',
      options,
      'yield import("/quality.js").then(m=>m.prepareStream(' + role.getText() + '))',
    );
  }
  if (ts.isMethodDeclaration(node) && node.name.getText() === 'createTransportOptions') {
    const walk = (child) => {
      if (ts.isPropertyAssignment(child) && child.name.getText() === 'supportedCodecs') {
        const preferred = child.parent.properties.find((p) => p.name?.getText() === 'preferredCodecs');
        assert(preferred && ts.isIdentifier(preferred.initializer));
        replace(
          'auto-codecs',
          child.initializer,
          '(yield import("/quality.js")).negotiate(' +
            child.initializer.getText() +
            ',' +
            preferred.initializer.getText() +
            ')',
        );
      }
      ts.forEachChild(child, walk);
    };
    walk(node.body);
  }
  if (ts.isNewExpression(node) && node.expression.getText() === 'WebSocket') {
    const url = node.arguments[0];
    if (url.getText().includes('/host/stream/web_socket'))
      replace(
        'spectator',
        url,
        url.getText() + '+(new URLSearchParams(location.search).get("observe")==="1"?"?observe=1":"")',
      );
  }
  if (
    ts.isFunctionDeclaration(node) &&
    node.body?.getText().includes('"zh_CN"') &&
    node.body.getText().length < 300
  )
    prepend(
      'locale',
      node.body,
      'if(window.HollyLocale)return window.HollyLocale.language==="fr"?"fr-FR":"en";',
    );
  if (
    ts.isMethodDeclaration(node) &&
    node.parent.members?.some((m) => m.name?.getText() === 'sendControllerRemove')
  ) {
    const method = node.name.getText();
    const params = node.parameters.map((p) => p.name.getText());
    if (method === 'sendKey') {
      const [, key, mods] = params;
      prepend('windows', node.body, 'if(' + key + '===91||' + key + '===92||' + mods + '?.meta)return;');
    }
    if (method === 'onGamepadDisconnect') {
      const event = params[0];
      replace(
        'disconnect',
        node.body,
        '{const index=' +
          event +
          '.gamepad.index;const slot=this.gamepads.findIndex(p=>p?.gamepadIndex===index);if(slot<0)return;this.sendControllerRemove(slot);delete this.gamepadRumbleCurrent[index];this.gamepads[slot]=null}',
      );
    }
    if (method === 'setGamepadEffect') {
      const [index, , effect] = params;
      const assignment = node.body.statements.at(-1);
      assert(assignment.getText().startsWith('Object.assign('));
      // Ignore late packets from controllers that have disappeared.
      replace(
        'late-effect',
        node.body,
        '{const state=this.gamepadRumbleCurrent[' +
          index +
          '];if(state)Object.assign(state,' +
          effect +
          ')}',
      );
    }
    if (method === 'onGamepadConnect' || method === 'onGamepadUpdate') {
      const [pad] = params;
      const walk = (child) => {
        if (
          method === 'onGamepadConnect' &&
          ts.isElementAccessExpression(child) &&
          child.expression.getText() === 'this.gamepadRumbleCurrent'
        )
          replace('rumble', child.argumentExpression, pad + '.index');
        if (ts.isCallExpression(child) && child.expression.getText() === 'this.sendControllerAdd')
          replace(
            'slot',
            child.arguments[0],
            'this.gamepads.findIndex(p=>p?.gamepadIndex===' + pad + '.index)',
          );
        if (method === 'onGamepadUpdate' && ts.isForStatement(child)) {
          for (const statement of child.statement.statements)
            if (
              ts.isIfStatement(statement) &&
              ts.isReturnStatement(statement.thenStatement) &&
              statement.expression.getText().includes('null')
            )
              replace('sparse', statement.thenStatement, 'continue;');
        }
        ts.forEachChild(child, walk);
      };
      ts.forEachChild(node.body, walk);
    }
  }
  ts.forEachChild(node, inspect);
}
inspect(file);
assert.deepEqual([...changes.keys()].sort(), [
  'audio-clock',
  'auto-codecs',
  'auto-settings',
  'disconnect',
  'late-effect',
  'locale',
  'rumble',
  'slot',
  'sparse',
  'spectator',
  'windows',
]);
let result = source;
for (const { start, end, text } of [...changes.values()].sort((a, b) => b.start - a.start))
  result = result.slice(0, start) + text + result.slice(end);
new Script(result);
writeFileSync(process.argv[3], result);
