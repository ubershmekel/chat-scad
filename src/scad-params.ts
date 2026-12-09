interface ParameterLocation {
  name: string;
  line: number;
  valueStart: number;
  valueEnd: number;
  expression: string;
}
export type ScadParameter = ParameterLocation & (
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string; options: string[] }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'expression'; value: string }
);

function decodeString(literal: string): string {
  const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };
  // OpenSCAD uses two/four/six hex digits for x/u/U, and does not combine
  // surrogate escapes. Decode once so an escaped backslash remains literal.
  return literal.slice(1, -1).replace(/\\(?:x([\da-fA-F]{2})|u([\da-fA-F]{4})|U([\da-fA-F]{6})|(\r\n|[\s\S]))/g,
    (_, byte: string | undefined, short: string | undefined, long: string | undefined, char: string | undefined) => {
      const hex = byte ?? short ?? long;
      if (hex != null) {
        const point = Number.parseInt(hex, 16);
        if (byte != null && point > 0x7f) return `x${byte}`;
        return point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff) ? ' ' : String.fromCodePoint(point);
      }
      if (char === '\n' || char === '\r' || char === '\r\n') return '';
      return escapes[char!] ?? char!;
    });
}

function encodeString(value: string): string {
  const escapes: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t', '"': '\\"', '\\': '\\\\' };
  return '"' + value.replace(/["\\\u0000-\u001f\u007f-\u009f]/g,
    char => escapes[char] ?? `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`) + '"';
}

function stringOptions(comment: string): string[] {
  const match = /^[\t ]*\/\/[\t ]*\[((?:"(?:\\[\s\S]|[^"\\])*"|[^\]\r\n])*)\]/.exec(comment);
  if (!match) return [];
  const options: string[] = [];
  let start = 0, quoted = false, escaped = false;
  for (let i = 0; i <= match[1].length; i++) {
    const char = match[1][i];
    if (i === match[1].length || (char === ',' && !quoted)) {
      const option = match[1].slice(start, i).trim();
      if (option) options.push(option.startsWith('"') && option.endsWith('"') ? decodeString(option) : option);
      start = i + 1;
    } else if (escaped) escaped = false;
    else if (quoted && char === '\\') escaped = true;
    else if (char === '"') quoted = !quoted;
  }
  return options;
}

/** Top-level assignments only; local variables and function/module arguments are scoped. */
export function findParameters(source: string): ScadParameter[] {
  const tokens = [...source.matchAll(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|[a-zA-Z_$][\w$]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[^\s]/g)]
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
        const conditionEnd = pairs.get(i + 1);
        if (conditionEnd == null) return;
        const thenEnd = statementEnd(conditionEnd + 1);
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
  const parameters: ScadParameter[] = [];
  let line = 1, lastOffset = 0;
  for (let i = 0; i < tokens.length;) {
    if (['include', 'use'].includes(tokens[i][0]) && tokens[i + 1]?.[0] === '<') {
      i += 2;
      while (i < tokens.length && tokens[i][0] !== '>') i++;
      i++;
      continue;
    }
    const end = statementEnd(i);
    if (end == null) break;
    if (/^[a-zA-Z_$][\w$]*$/.test(tokens[i][0]) && tokens[i + 1]?.[0] === '=' && end > i + 3 && tokens[end - 1]?.[0] === ';') {
      const valueStart = tokens[i + 2].index!;
      const last = tokens[end - 2];
      const valueEnd = last.index! + last[0].length;
      const expression = source.slice(valueStart, valueEnd);
      line += (source.slice(lastOffset, tokens[i].index!).match(/\n/g) ?? []).length;
      lastOffset = tokens[i].index!;
      const location = { name: tokens[i][0], line, valueStart, valueEnd, expression };
      const numeric = expression.replace(/\s/g, '');
      if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(numeric) && Number.isFinite(Number(numeric))) {
        parameters.push({ ...location, kind: 'number', value: Number(numeric) });
      } else if (/^"(?:\\[\s\S]|[^"\\])*"$/.test(expression)) {
        const commentStart = tokens[end - 1].index! + 1;
        const lineEnd = source.indexOf('\n', commentStart);
        parameters.push({ ...location, kind: 'string', value: decodeString(expression), options: stringOptions(source.slice(commentStart, lineEnd < 0 ? undefined : lineEnd)) });
      } else if (expression === 'true' || expression === 'false') {
        parameters.push({ ...location, kind: 'boolean', value: expression === 'true' });
      } else parameters.push({ ...location, kind: 'expression', value: expression });
    }
    i = Math.max(i + 1, end);
  }
  return parameters;
}

export function replaceParameter(source: string, parameter: ScadParameter, value: string | number | boolean): string {
  let expression: string;
  if (parameter.kind === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Enter a finite number.');
    expression = String(value);
  } else if (parameter.kind === 'string') expression = encodeString(String(value));
  else if (parameter.kind === 'boolean') expression = value ? 'true' : 'false';
  else {
    expression = String(value).trim();
    if (!expression) throw new Error('Enter an OpenSCAD expression.');
    const probe = findParameters(`__value = ${expression};`);
    if (probe.length !== 1 || probe[0].expression !== expression) throw new Error('Enter a single, balanced OpenSCAD expression.');
  }
  return source.slice(0, parameter.valueStart) + expression + source.slice(parameter.valueEnd);
}

export function scaleParameter(value: number, position: number): number {
  return Number((value * Math.pow(2, position)).toPrecision(12));
}

/** Restore loaded parameter expressions while preserving other source edits. */
export function resetParameters(source: string, original: string): string {
  const defaults = new Map<string, string[]>();
  for (const parameter of findParameters(original)) {
    const expressions = defaults.get(parameter.name) ?? [];
    expressions.push(parameter.expression);
    defaults.set(parameter.name, expressions);
  }
  const replacements = findParameters(source).map(parameter => ({ parameter, expression: defaults.get(parameter.name)?.shift() }));
  for (const { parameter, expression } of replacements.reverse()) {
    if (expression != null) source = source.slice(0, parameter.valueStart) + expression + source.slice(parameter.valueEnd);
  }
  return source;
}
