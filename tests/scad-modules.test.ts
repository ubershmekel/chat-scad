import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { applyModuleVisibility, findModules } from '../src/scad-modules.js';

test('outlines real definitions while ignoring strings, comments and functions', () => {
  const source = '// module fake() {}\n/* module nope() {} */\ntext("module fake() { \\\" }");\nfunction size(x) = x;\nmodule handle(x = [1,2]) { echo("}"); cylinder(x[0]); }\nmodule pyramid() translate([0,0,2]) cube(5);';
  const modules = findModules(source);
  assert.deepEqual(modules.map(({ name, line }) => ({ name, line })), [
    { name: 'handle', line: 5 }, { name: 'pyramid', line: 6 },
  ]);
  const hidden = applyModuleVisibility(source, modules, new Set([modules[0].id]));
  assert.ok(!hidden.includes('cylinder'));
  assert.ok(hidden.includes('cube(5)'));
  assert.equal(hidden.split('\n').length, source.split('\n').length);
  assert.equal(applyModuleVisibility(source, modules, new Set()), source);
});

test('hides complete conditional bodies and overlapping nested definitions', () => {
  const source = 'module a() if (true) cube(2); else sphere(3);\nmodule b() { module nested() { cube(4); } nested(); }\na(); b();';
  const modules = findModules(source);
  assert.deepEqual(modules.map(module => module.name), ['a', 'b', 'nested']);
  const hidden = applyModuleVisibility(source, modules, new Set(modules.map(module => module.id)));
  assert.ok(!hidden.includes('sphere'));
  assert.ok(!hidden.includes('nested'));
  assert.ok(hidden.endsWith('a(); b();'));
});

test('dreidel exposes handle and pyramid without changing the checked-in source', async () => {
  const source = await readFile(new URL('../samples/wide_dreidel_v6.scad', import.meta.url), 'utf8');
  const modules = findModules(source);
  for (const name of ['handle', 'pyramid', 'handle_print', 'pyramid_print']) assert.ok(modules.some(module => module.name === name));
  const handle = modules.find(module => module.name === 'handle')!;
  const hidden = applyModuleVisibility(source, modules, new Set([handle.id]));
  assert.ok(hidden.includes('module handle() ;'));
  assert.ok(hidden.includes('module pyramid() {'));
  assert.equal(hidden.split('\n').length, source.split('\n').length);
});
