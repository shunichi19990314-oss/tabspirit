/**
 * Safe arithmetic expression parser (recursive descent). No eval, no Function.
 * Supports + - * / % ^, parentheses, unary minus, constants pi/e,
 * and functions sqrt/abs/floor/ceil/round/sin/cos/tan/log/ln.
 */

type Token =
  | { kind: 'num'; value: number }
  | { kind: 'ident'; value: string }
  | { kind: 'op'; value: string };

const FUNCTIONS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  log: Math.log10,
  ln: Math.log,
};

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = input.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/,/g, '');
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const text = s.slice(i, j);
      const value = Number(text);
      if (!Number.isFinite(value) || (text.match(/\./g) ?? []).length > 1) {
        throw new Error(`Invalid number: ${text}`);
      }
      tokens.push({ kind: 'num', value });
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(c)) {
      let j = i;
      while (j < s.length && /[a-zA-Z0-9_]/.test(s[j])) j++;
      tokens.push({ kind: 'ident', value: s.slice(i, j).toLowerCase() });
      i = j;
      continue;
    }
    if ('+-*/%^()'.includes(c)) {
      tokens.push({ kind: 'op', value: c });
      i++;
      continue;
    }
    throw new Error(`Unexpected character: ${c}`);
  }
  return tokens;
}

export function evaluateExpression(input: string): number {
  const tokens = tokenize(input);
  if (tokens.length === 0) throw new Error('Empty expression');
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const isOp = (v: string): boolean => {
    const t = peek();
    return t?.kind === 'op' && t.value === v;
  };

  function parseExpr(): number {
    let value = parseTerm();
    while (isOp('+') || isOp('-')) {
      const op = (tokens[pos++] as { value: string }).value;
      const rhs = parseTerm();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  }

  function parseTerm(): number {
    let value = parseFactor();
    for (;;) {
      if (isOp('*') || isOp('/') || isOp('%')) {
        const op = (tokens[pos++] as { value: string }).value;
        const rhs = parseFactor();
        if ((op === '/' || op === '%') && rhs === 0) throw new Error('Division by zero');
        value = op === '*' ? value * rhs : op === '/' ? value / rhs : value % rhs;
      } else if (peek()?.kind === 'num' || peek()?.kind === 'ident' || isOp('(')) {
        // Implicit multiplication: 2pi, 3(1+2), 2 sqrt(9)
        value *= parseFactor();
      } else {
        return value;
      }
    }
  }

  function parseFactor(): number {
    const base = parseUnary();
    if (isOp('^')) {
      pos++;
      return Math.pow(base, parseFactor()); // right-associative
    }
    return base;
  }

  function parseUnary(): number {
    if (isOp('-')) { pos++; return -parseUnary(); }
    if (isOp('+')) { pos++; return parseUnary(); }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const t = peek();
    if (!t) throw new Error('Unexpected end of expression');
    if (t.kind === 'num') { pos++; return t.value; }
    if (t.kind === 'op' && t.value === '(') {
      pos++;
      const value = parseExpr();
      if (!isOp(')')) throw new Error('Missing closing parenthesis');
      pos++;
      return value;
    }
    if (t.kind === 'ident') {
      pos++;
      if (t.value in CONSTANTS) return CONSTANTS[t.value];
      const fn = FUNCTIONS[t.value];
      if (!fn) throw new Error(`Unknown name: ${t.value}`);
      if (!isOp('(')) throw new Error(`Function ${t.value} needs parentheses`);
      pos++;
      const arg = parseExpr();
      if (!isOp(')')) throw new Error('Missing closing parenthesis');
      pos++;
      return fn(arg);
    }
    throw new Error(`Unexpected token: ${t.value}`);
  }

  const result = parseExpr();
  if (pos !== tokens.length) throw new Error('Trailing characters in expression');
  if (!Number.isFinite(result)) throw new Error('Result is not a finite number');
  return result;
}

export function formatNumber(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  return String(Math.round(n * 1e10) / 1e10);
}
