import { findModules } from './scad-modules.js';

export const PART_FALLBACK = 'module part(name) { children(); }';
const MAX_PARTS = 128;
const tokens = (source: string) => [...source.matchAll(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|[a-zA-Z_$][\w$]*|[^\s]/g)]
  .filter(token => !token[0].startsWith('//') && !token[0].startsWith('/*'));

/** Only calls count; comments, strings, and module definitions do not. */
const hasCalls = (source: string, name: string) => {
  const list = tokens(source);
  return list.some((token, index) => token[0] === name && list[index + 1]?.[0] === '(' && list[index - 1]?.[0] !== 'module');
};
export const hasPartCalls = (source: string): boolean => hasCalls(source, 'part');
export const hasColorCalls = (source: string): boolean => hasCalls(source, 'color');

export function portablePartSource(source: string): string {
  return hasPartCalls(source) && !findModules(source).some(module => module.name === 'part')
    ? `${source}\n\n// Display named parts in ordinary OpenSCAD.\n${PART_FALLBACK}\n` : source;
}

export interface PartDiscovery {
  source: string;
  names: Map<number, string>;
  readLog(line: string): boolean;
  sourceFor(name: string): string;
}

/** Evaluate SCAD normally, using temporary render nodes to retain part boundaries in CSG. */
export function preparePartDiscovery(source: string): PartDiscovery {
  for (const module of findModules(source).filter(module => module.name === 'part')) {
    const body = tokens(source.slice(module.bodyStart, module.bodyEnd)).map(token => token[0]).join('');
    if (body !== '{children();}' && body !== 'children();') {
      throw new Error('part() is reserved for named objects. Its optional fallback must only call children().');
    }
  }
  const nonce = Math.random().toString(36).slice(2);
  const helper = `__chat_scad_${nonce}`;
  const marker = `CHAT_SCAD_PART_${nonce}`;
  const base = 100_000_000 + Math.floor(Math.random() * 100) * 10_000_000;
  const names = new Map<number, string>();
  const list = tokens(source);
  let rewritten = '', cursor = 0;
  list.forEach((token, index) => {
    if (token[0] !== 'part' || list[index + 1]?.[0] !== '(' || list[index - 1]?.[0] === 'module') return;
    rewritten += source.slice(cursor, token.index) + helper;
    cursor = token.index! + 4;
  });
  rewritten += source.slice(cursor);
  // CSG is only used for boundary discovery/validation: its numeric output is
  // rounded. Mesh passes always evaluate the original source at full precision.
  const withPrelude = (body: string) => `${rewritten}\n
function ${helper}_hash(s, i=0, h=0) = i == len(s) ? h : ${helper}_hash(s, i+1, (h*31+ord(s[i])) % 10000000);
module ${helper}(name) {
  assert(is_string(name) && len(name)>0 && len(name)<=150, "part() needs a nonempty name of at most 150 characters");
  assert(is_undef($${helper}_inside), "Nested part() is unsupported; put each part at an assembly boundary");
  let($${helper}_inside=true, id=${base}+${helper}_hash(name)) {
    ${body}
  }
}
`;
  const discovery = `echo("${marker}", [floor(id/1000000), floor(id/1000)%1000, id%1000], [for(i=[0:len(name)-1]) [floor(ord(name[i])/1024), ord(name[i])%1024]]);
    render(convexity=id) children();`;
  return { source: `$preview=false;\n${withPrelude(discovery)}`, names, sourceFor(name) {
    const ids = [...names].filter(([, label]) => label === name).map(([id]) => id);
    if (!ids.length) throw new Error('Unknown named part.');
    return withPrelude(`if (${ids.map(id => `id==${id}`).join(' || ')}) children();`);
  }, readLog(line) {
    const prefix = `ECHO: "${marker}", `;
    if (!line.startsWith(prefix)) return false;
    // Small integer chunks avoid echo's numeric rounding and unescaped strings.
    const [digits, points] = JSON.parse(`[${line.slice(prefix.length)}]`) as [number[], number[][]];
    const id = digits[0] * 1_000_000 + digits[1] * 1000 + digits[2];
    const name = points.map(([high, low]) => String.fromCodePoint(high * 1024 + low)).join('').trim();
    if (!name) throw new Error('part() names must contain a visible character.');
    if (names.has(id) && names.get(id) !== name) throw new Error('Two part() names have the same internal identifier. Please rename one.');
    if (!names.has(id) && names.size >= MAX_PARTS) throw new Error(`A model can contain at most ${MAX_PARTS} named parts.`);
    names.set(id, name);
    return true;
  } };
}

interface CsgNode { name: string; header: string; text: string; children?: CsgNode[] }

/** The compiler has already expanded variables, loops, conditionals, and modules. */
function parseCsg(source: string): CsgNode[] {
  let cursor = 0;
  const space = () => { while (/\s/.test(source[cursor] ?? '') && cursor < source.length) cursor++; };
  const read = (depth: number): CsgNode[] => {
    if (depth > 256) throw new Error('Named-part geometry is nested too deeply.');
    const nodes: CsgNode[] = [];
    while (cursor < source.length) {
      space();
      if (cursor === source.length || source[cursor] === '}') break;
      const start = cursor;
      const match = /^(?:[!#%*]\s*)*([a-zA-Z_$][\w$]*)\s*\(/.exec(source.slice(cursor));
      if (!match) throw new Error('Could not read the compiler geometry tree for part().');
      cursor += match[0].length;
      let brackets = 1, quoted = false;
      while (cursor < source.length && brackets) {
        const char = source[cursor++];
        if (quoted && char === '\\') cursor++;
        else if (char === '"') quoted = !quoted;
        else if (!quoted && char === '(') brackets++;
        else if (!quoted && char === ')') brackets--;
      }
      if (brackets || quoted) throw new Error('Incomplete compiler geometry tree.');
      const header = source.slice(start, cursor);
      space();
      let children: CsgNode[] | undefined;
      if (source[cursor] === '{') {
        cursor++;
        children = read(depth + 1);
        space();
        if (source[cursor++] !== '}') throw new Error('Incomplete compiler geometry tree.');
      } else if (source[cursor++] !== ';') throw new Error('Invalid compiler geometry tree.');
      nodes.push({ name: match[1], header, text: source.slice(start, cursor), children });
    }
    return nodes;
  };
  const nodes = read(0);
  space();
  if (cursor !== source.length) throw new Error('Unexpected end of compiler geometry tree.');
  return nodes;
}

export interface PartProgram { name?: string; source: string }

/** Keep transforms/colors around boundaries, and leave each part's internal CSG intact. */
export function splitPartCsg(source: string, names: ReadonlyMap<number, string>): PartProgram[] {
  const parts = new Map<string, string[]>();
  const visit = (node: CsgNode, ancestors: CsgNode[]): string => {
    if (/^[!#%*\s]*[%*]/.test(node.header)) return '';
    const marker = node.name === 'render' ? /^([!#%*\s]*)render\(convexity\s*=\s*(\d+)\)$/.exec(node.header) : null;
    const name = marker ? names.get(Number(marker[2])) : undefined;
    if (name !== undefined) {
      const unsupported = ancestors.find(parent => !['group', 'multmatrix', 'color'].includes(parent.name));
      if (unsupported) throw new Error(`part("${name}") is inside ${unsupported.name}(). Put Boolean operations inside each part(), with transforms and colors outside.`);
      if (ancestors.some(parent => /^[!#%*\s]*[%*]/.test(parent.header)) || /[%*]/.test(marker![1])) return '';
      const inner = node.children?.map(child => child.text).join('\n') ?? '';
      const wrapped = ancestors.reduceRight((text, parent) => `${parent.header} {\n${text}\n}`, `${marker![1]}group() {\n${inner}\n}`);
      const existing = parts.get(name) ?? [];
      existing.push(wrapped);
      parts.set(name, existing);
      return '';
    }
    if (!node.children) return ['group', 'multmatrix', 'color', 'render'].includes(node.name) ? '' : node.text;
    const children = node.children.map(child => visit(child, [...ancestors, node])).filter(Boolean);
    return children.length ? `${node.header} {\n${children.join('\n')}\n}` : '';
  };
  const unnamed = parseCsg(source).map(node => visit(node, [])).filter(Boolean).join('\n');
  const programs: PartProgram[] = [...parts].map(([name, pieces]) => ({ name, source: pieces.join('\n') }));
  if (unnamed) programs.push({ source: unnamed });
  return programs;
}
