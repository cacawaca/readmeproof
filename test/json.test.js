import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkJson, checkJsonBlock } from '../src/index.js';

const parses = (text) => { try { JSON.parse(text); return true; } catch { return false; } };

test('agrees with JSON.parse on thousands of damaged documents', () => {
  let seed = 1;
  const random = (n) => { // mulberry32
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
  const samples = ['{"a": [1, -2.5e3, true, null], "b": {"c": "x\\n\\u00e9"}}', '[]', '[{"k": ""}, 0, "\\\\"]', '"s"', ' {\n "z" : 1 }\r\n'];
  const pieces = ['{', '}', '[', ']', ',', ':', '"', '\\', '0', '1', '-', '.', 'e', 'true', "'", ' ', '\n', '\t', 'x', '//', '#'];
  let broken = 0;
  for (let n = 0; n < 20000; n++) {
    let text = samples[random(samples.length)];
    for (let edits = 1 + random(2); edits > 0; edits--) {
      const at = random(text.length + 1);
      text = text.slice(0, at) + (random(3) ? pieces[random(pieces.length)] : '') + text.slice(at + random(2));
    }
    assert.equal(checkJson(text).ok, parses(text), JSON.stringify(text));
    if (!parses(text)) broken++;
  }
  assert.ok(broken > 5000);
});

test('points at the mistake', () => {
  const at = (text) => { const { message, position } = checkJson(text); return [message.split(':')[0].split(',')[0], position]; };
  assert.deepEqual(at('{"a": 1,}'), ['trailing comma', 7]);
  assert.deepEqual(at("{'a': 1}"), ['expected a property name', 1]);
  assert.deepEqual(at('{a: 1}'), ['property name needs "double quotes"', 1]);
  assert.deepEqual(at('{"p": "C:\\Users"}')[1], 9);
  assert.deepEqual(at('{"a": [1, 2}'), ['expected "', 11]);
});

test('documentation shortcuts are not mistakes', () => {
  for (const text of ['{ "a": 1, ... }', '{ "a": { ... }, "b": 2 }', '[1, 2, …]', '{ "token": <your token> }', '{\n  "a": 1,\n  // ...\n}', '"scripts": { "x": "y" }', '"a": 1,\n"b": 2,', '{"a":1}\n{"a":2}', '']) {
    const result = checkJsonBlock(text);
    assert.ok(result.ok || result.shortcut, text);
  }
  assert.equal(checkJsonBlock('{"a": "..."  "b": 1}').ok, false);
  assert.ok(!checkJsonBlock('{"a": "..."  "b": 1}').shortcut, 'dots inside a string excuse nothing');
  assert.ok(checkJsonBlock('{"a": 1, // note\n"b": 2,}', { comments: true }).ok);
  assert.equal(checkJsonBlock('name: test\non: push').ok, false);
});
