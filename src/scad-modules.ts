/** A source outline, not an evaluated CSG/instance tree. */
export interface ScadModule {
  id: number;
  name: string;
  line: number;
  start: number;
  bodyStart: number;
  bodyEnd: number;
}

export function findModules(source: string): ScadModule[] {
  // Strings and comments are single tokens so braces/keywords inside them cannot
  // be mistaken for syntax. Positions refer to the untouched editor source.
  const tokens = [...source.matchAll(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|[a-zA-Z_$][\w$]*|[^\s]/g)]
    .filter(token => !token[0].startsWith('//') && !token[0].startsWith('/*'));
  const pairs = new Map<number, number>();
  const stack: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const value = tokens[i][0];
    if ('([{'.includes(value)) stack.push(i);
    else if (')]}'.includes(value)) {
      const open = stack.pop();
      if (open != null && '([{'.indexOf(tokens[open][0]) === ')]}'.indexOf(value)) pairs.set(open, i);
    }
  }
  const statementEnd = (start: number): number | undefined => {
    for (let i = start; i < tokens.length; i++) {
      const value = tokens[i][0];
      if (value === 'if' && tokens[i + 1]?.[0] === '(') {
        const condition = pairs.get(i + 1);
        if (condition == null) return;
        const thenEnd = statementEnd(condition + 1);
        if (thenEnd == null) return;
        return tokens[thenEnd]?.[0] === 'else' ? statementEnd(thenEnd + 1) : thenEnd;
      }
      if (value === ';') return i + 1;
      if (value === '{') {
        const end = pairs.get(i);
        return end == null ? undefined : end + 1;
      }
      if (value === '(' || value === '[') {
        const end = pairs.get(i);
        if (end == null) return;
        i = end;
      }
    }
  };
  const modules: ScadModule[] = [];
  let line = 1, lastOffset = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i][0] !== 'module' || !/^[a-zA-Z_$][\w$]*$/.test(tokens[i + 1]?.[0] ?? '') || tokens[i + 2]?.[0] !== '(') continue;
    const argsEnd = pairs.get(i + 2);
    if (argsEnd == null) continue;
    const body = argsEnd + 1;
    const end = statementEnd(body);
    if (end == null || !tokens[body]) continue;
    const start = tokens[i].index!;
    line += (source.slice(lastOffset, start).match(/\n/g) ?? []).length;
    lastOffset = start;
    modules.push({ id: start, name: tokens[i + 1][0], line, start,
      bodyStart: tokens[body].index!, bodyEnd: tokens[end - 1].index! + tokens[end - 1][0].length });
  }
  return modules;
}

export function applyModuleVisibility(source: string, modules: ScadModule[], hidden: ReadonlySet<number>): string {
  // Empty the definition, keeping its signature and line numbers. Every call to
  // that definition becomes empty, including calls through print wrappers.
  const ranges = modules.filter(module => hidden.has(module.id))
    .sort((a, b) => a.bodyStart - b.bodyStart);
  let result = '', cursor = 0;
  for (const module of ranges) {
    if (module.bodyStart < cursor) continue; // An enclosing hidden module owns it.
    result += source.slice(cursor, module.bodyStart) + ';' + source.slice(module.bodyStart + 1, module.bodyEnd).replace(/[^\r\n]/g, ' ');
    cursor = module.bodyEnd;
  }
  return result + source.slice(cursor);
}
