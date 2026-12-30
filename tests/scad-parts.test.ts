import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasColorCalls, hasPartCalls, PART_FALLBACK, portablePartSource, preparePartDiscovery, splitPartCsg } from '../src/scad-parts.js';

test('part detection ignores comments, strings, layout variables, and fallback definitions', () => {
  for (const source of ['// part("x") cube(1);', 's="part(\\"x\\")";', 'part="plate"; cube(1);', PART_FALLBACK]) {
    assert.equal(hasPartCalls(source), false);
  }
  assert.equal(hasPartCalls('module piece() { part(str("leg", 1)) cube(1); } piece();'), true);
});

test('color detection ignores comments, strings, and variables', () => {
  for (const source of ['cube(1);', '// color("red") cube(1);', '/* color("red") */ cube(1);', 's="color(1)";', 'color="red"; cube(1);']) {
    assert.equal(hasColorCalls(source), false);
  }
  assert.equal(hasColorCalls('module piece() { color ("red") cube(1); } piece();'), true);
});

test('portable downloads include one fallback and preserve ordinary sources exactly', () => {
  assert.equal(portablePartSource('cube(1);'), 'cube(1);');
  const source = portablePartSource('part("Body") cube(1);');
  assert.ok(source.includes(PART_FALLBACK));
  assert.equal(portablePartSource(source), source);
});

test('discovery reserves part() but accepts the portable fallback', () => {
  assert.throws(() => preparePartDiscovery('module part(name) cube(1); part("x");'), /reserved/);
  const discovery = preparePartDiscovery(`${PART_FALLBACK}\npart("Body") cube(1);`);
  assert.ok(discovery.source.includes(PART_FALLBACK));
  assert.ok(!discovery.source.includes('\npart("Body")'));
  assert.ok(discovery.source.startsWith('$preview=false;'));
});

test('CSG splitting preserves parent transforms and colors, internal booleans, and unnamed geometry', () => {
  const programs = splitPartCsg(`multmatrix([[1,0,0,20],[0,1,0,0],[0,0,1,0],[0,0,0,1]]) {
    color([1,0,0,1]) { render(convexity = 123) { difference() { cube(size=[10,10,10]); sphere(r=2); } } }
  }
  render(convexity = 456) { cube(size=[2,2,2]); }
  cube(size=[1,1,1]);`, new Map([[123, 'Body'], [456, 'Handle']]));
  assert.deepEqual(programs.map(program => program.name), ['Body', 'Handle', undefined]);
  assert.match(programs[0].source, /multmatrix.*20/);
  assert.match(programs[0].source, /color\(\[1,0,0,1\]\)/);
  assert.match(programs[0].source, /difference\(\)/);
  assert.ok(programs.every(program => !program.source.includes('convexity')));
  assert.equal(programs[2].source, 'cube(size=[1,1,1]);');
});

test('matching names group disconnected pieces and geometry under Boolean boundaries is rejected', () => {
  const names = new Map([[123, 'Legs']]);
  const programs = splitPartCsg('render(convexity=123) { cube(1); } render(convexity=123) { sphere(2); }', names);
  assert.equal(programs.length, 1);
  assert.match(programs[0].source, /cube\(1\)/);
  assert.match(programs[0].source, /sphere\(2\)/);
  for (const operator of ['union', 'difference', 'intersection', 'hull', 'minkowski', 'linear_extrude']) {
    assert.throws(() => splitPartCsg(`${operator}() { render(convexity=123) { cube(1); } cube(2); }`, names), /Put Boolean operations inside each part/);
  }
});

test('CSG parser handles punctuation in text and omits background parts', () => {
  assert.equal(splitPartCsg('group() { %render(convexity=123) { cube(1); } }', new Map([[123, 'Hidden']])).length, 0);
  const result = splitPartCsg('render(convexity=123) { text(text="a } ; \\\" ( b"); }', new Map([[123, 'Label']]));
  assert.match(result[0].source, /text\(text=/);
  assert.throws(() => splitPartCsg('group() { cube(1);', new Map()), /Incomplete/);
  assert.equal(splitPartCsg('render(convexity=123) { cube(1); } group(); color([1,0,0,1]); group() { group(); }', new Map([[123, 'Body']])).length, 1);
});
