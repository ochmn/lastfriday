/**
 * A tiny arithmetic evaluator so no agent does sums in its head.
 * Supports + - * / parentheses, commas in calls, and a few functions.
 * There is no eval and no access to anything outside the expression.
 */

/** Rounds halves away from zero, without the usual floating point surprise at 1.005. */
export function roundTo(n: number, digits = 0): number {
  const scale = 10 ** digits;
  return (Math.sign(n) * Math.round((Math.abs(n) + 1e-9) * scale)) / scale;
}

/** "1,250" inside a call would silently become two arguments, so refuse what only a separator can explain. */
const SEPARATOR = "Write numbers without thousands separators";
const single = (name: string, fn: (n: number) => number) => (...n: number[]) => {
  if (n.length !== 1) throw new Error(`${name} takes one number. ${SEPARATOR}`);
  return fn(n[0]);
};

const FUNCTIONS: Record<string, (...n: number[]) => number> = {
  round: (n, digits = 0, ...rest) => {
    if (rest.length || !Number.isInteger(digits) || digits < 0 || digits > 6) {
      throw new Error(`round takes a number and up to 6 decimal places. ${SEPARATOR}`);
    }
    return roundTo(n, digits);
  },
  ceil: single("ceil", (n) => Math.ceil(n - 1e-9)),
  floor: single("floor", (n) => Math.floor(n + 1e-9)),
  min: (...n) => Math.min(...n),
  max: (...n) => Math.max(...n),
};

export function calculate(expression: string): number {
  if (expression.length > 600) throw new Error("Expression is too long");
  const tokens = expression.match(/\d+(?:\.\d+)?|[a-z]+|[-+*/(),]|\S/gi) ?? [];
  let at = 0;
  let depth = 0;

  const peek = () => tokens[at];
  const expect = (t: string) => {
    if (tokens[at++] !== t) throw new Error(`Expected "${t}"`);
  };

  function sum(): number {
    let left = product();
    while (peek() === "+" || peek() === "-") {
      const op = tokens[at++];
      const right = product();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function product(): number {
    let left = factor();
    while (peek() === "*" || peek() === "/") {
      const op = tokens[at++];
      const right = factor();
      if (op === "/" && right === 0) throw new Error("Division by zero");
      left = op === "*" ? left * right : left / right;
    }
    return left;
  }

  function factor(): number {
    if (++depth > 100) throw new Error("Expression is nested too deeply");
    try {
      const token = tokens[at++];
      if (token === undefined) throw new Error("Expression ended early");
      if (token === "-") return -factor();
      if (token === "(") {
        const value = sum();
        expect(")");
        return value;
      }
      if (/^\d/.test(token)) return Number(token);
      const name = token.toLowerCase();
      if (Object.hasOwn(FUNCTIONS, name)) {
        expect("(");
        const args = [sum()];
        while (peek() === ",") {
          at++;
          args.push(sum());
        }
        expect(")");
        return FUNCTIONS[name](...args);
      }
      throw new Error(`"${token}" is not allowed`);
    } finally {
      depth--;
    }
  }

  const value = sum();
  if (at !== tokens.length) throw new Error(`Unexpected "${tokens[at]}"`);
  if (!Number.isFinite(value)) throw new Error("Result is not a finite number");
  return value;
}
