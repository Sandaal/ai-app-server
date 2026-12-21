// Formulas for calculators in generated pages (ADR 0132): arithmetic over
// named numbers, parsed here into closures. Nothing in a formula can reach
// a property, call a function outside the fixed list or run code. The
// server parses the same language (genui/expr.go), and the cases in
// test/expr-cases.json keep the two the same.
const MAX_LEN = 540, MAX_DEPTH = 27, MAX_NODES = 270;
/** Functions and their argument counts (-1: one or more; -2: one or two). */
export const FORMULA_FUNCS = {
    min: -1, max: -1, sum: -1, round: -2, floor: 1, ceil: 1, abs: 1, sqrt: 1, pow: 2, log: 1, exp: 1, if: 3, clamp: 3,
};
const CONSTS = { pi: Math.PI };
const b2f = (b) => (b ? 1 : 0);
const truthy = (x) => x !== 0 && !Number.isNaN(x);
/** Parses a formula; known, when given, says which names it may read. Throws on a bad one. */
export function compileFormula(src, known) {
    if (typeof src !== "string")
        throw new Error("not a formula");
    if (src.length > MAX_LEN)
        throw new Error(`a formula is at most ${MAX_LEN} characters`);
    let pos = 0, tok = "", num = 0, isNum = false, nodes = 0;
    const names = [];
    const letter = (c) => /[A-Za-z_]/.test(c), digit = (c) => c >= "0" && c <= "9";
    const next = () => {
        while (pos < src.length && " \t\r\n".includes(src[pos]))
            pos++;
        isNum = false;
        if (pos >= src.length) {
            tok = "";
            return;
        }
        const start = pos, c = src[pos];
        if (digit(c) || c === ".") {
            while (pos < src.length && (digit(src[pos]) || src[pos] === "."))
                pos++;
            if (pos < src.length && (src[pos] === "e" || src[pos] === "E")) {
                let q = pos + 1;
                if (src[q] === "+" || src[q] === "-")
                    q++;
                if (q < src.length && digit(src[q])) {
                    pos = q;
                    while (pos < src.length && digit(src[pos]))
                        pos++;
                }
            }
            tok = src.slice(start, pos);
            if (!/^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(tok))
                throw new Error(`"${tok}" is not a number`);
            num = Number(tok);
            isNum = true;
            return;
        }
        if (letter(c)) {
            while (pos < src.length && (letter(src[pos]) || digit(src[pos])))
                pos++;
            tok = src.slice(start, pos);
            return;
        }
        const two = src.slice(pos, pos + 2);
        if (["<=", ">=", "==", "!=", "&&", "||"].includes(two)) {
            pos += 2;
            tok = two;
            return;
        }
        if (!"+-*/%^()<>!?:,".includes(c))
            throw new Error(`"${c}" can't be used in a formula`);
        pos++;
        tok = c;
    };
    const at = (t) => tok === t; // a call, so TypeScript doesn't assume tok stayed the same
    const node = (n) => { if (++nodes > MAX_NODES)
        throw new Error("the formula is too long"); return n; };
    const expr = (d) => {
        if (d > MAX_DEPTH)
            throw new Error("the formula nests too deeply");
        const c = or(d);
        if (tok !== "?")
            return c;
        next();
        const a = expr(d + 1);
        if (!at(":"))
            throw new Error('"?" needs a ":"');
        next();
        const b = expr(d + 1);
        return node((v) => (truthy(c(v)) ? a(v) : b(v)));
    };
    const binary = (d, ops, sub, apply, once = false) => {
        let l = sub(d);
        while (ops.includes(tok)) {
            const op = tok;
            next();
            const a = l, b = sub(d);
            l = node((v) => apply(op, a(v), b(v)));
            if (once)
                break;
        }
        return l;
    };
    const or = (d) => binary(d, ["||"], and, (_, a, b) => b2f(truthy(a) || truthy(b)));
    const and = (d) => binary(d, ["&&"], cmp, (_, a, b) => b2f(truthy(a) && truthy(b)));
    const cmp = (d) => binary(d, ["<", "<=", ">", ">=", "==", "!="], sum, (op, a, b) => b2f(op === "<" ? a < b : op === "<=" ? a <= b : op === ">" ? a > b : op === ">=" ? a >= b : op === "==" ? a === b : a !== b), true);
    const sum = (d) => binary(d, ["+", "-"], prod, (op, a, b) => (op === "+" ? a + b : a - b));
    const prod = (d) => binary(d, ["*", "/", "%"], unary, (op, a, b) => (op === "*" ? a * b : b === 0 ? NaN : op === "/" ? a / b : a % b));
    const unary = (d) => {
        if (d > MAX_DEPTH)
            throw new Error("the formula nests too deeply");
        const op = tok;
        if (op === "-" || op === "+" || op === "!") {
            next();
            const x = unary(d + 1);
            return node((v) => (op === "-" ? -x(v) : op === "!" ? b2f(!truthy(x(v))) : x(v)));
        }
        return power(d);
    };
    const power = (d) => {
        const a = atom(d);
        if (tok !== "^")
            return a;
        next();
        const b = unary(d + 1); // right to left: 2^3^2 is 2^9
        return node((v) => Math.pow(a(v), b(v)));
    };
    const atom = (d) => {
        if (isNum) {
            const f = num;
            next();
            return node(() => f);
        }
        if (tok === "(") {
            next();
            const x = expr(d + 1);
            if (!at(")"))
                throw new Error('a "(" is not closed');
            next();
            return x;
        }
        if (tok && letter(tok[0])) {
            const name = tok;
            next();
            if (tok === "(")
                return call(name, d);
            if (Object.prototype.hasOwnProperty.call(CONSTS, name)) {
                const c = CONSTS[name];
                return node(() => c);
            }
            if (known && !known(name))
                throw new Error(`"${name}" is not an input or an earlier result`);
            if (!names.includes(name))
                names.push(name);
            return node((v) => (Object.prototype.hasOwnProperty.call(v, name) ? Number(v[name]) : 0));
        }
        if (tok === "")
            throw new Error("the formula ends too soon");
        throw new Error(`unexpected "${tok}"`);
    };
    const call = (name, d) => {
        if (!Object.prototype.hasOwnProperty.call(FORMULA_FUNCS, name))
            throw new Error(`${name}() is not a formula function`);
        const want = FORMULA_FUNCS[name];
        next(); // "("
        const args = [];
        while (tok !== ")") {
            args.push(expr(d + 1));
            if (tok === ",")
                next();
            else if (tok !== ")")
                throw new Error(`${name}(): expected "," or ")"`);
        }
        next();
        const n = args.length;
        if ((want === -1 && n === 0) || (want === -2 && (n < 1 || n > 2)) || (want > 0 && n !== want))
            throw new Error(`${name}() takes ${want > 0 ? want : "more"} argument(s)`);
        const a = (i, v) => args[i](v);
        switch (name) {
            case "min":
            case "max":
            case "sum":
                return node((v) => {
                    let r = a(0, v);
                    for (let i = 1; i < n; i++) {
                        const x = a(i, v);
                        r = name === "min" ? (Number.isNaN(r) || Number.isNaN(x) ? NaN : Math.min(r, x)) : name === "max" ? (Number.isNaN(r) || Number.isNaN(x) ? NaN : Math.max(r, x)) : r + x;
                    }
                    return r;
                });
            case "round":
                return node((v) => {
                    const digits = n === 2 ? Math.max(0, Math.min(9, Math.trunc(a(1, v)))) : 0;
                    const m = Math.pow(10, digits);
                    // To 15 digits first, so 2.345 * 100 is 234.5, not 234.49999...; halves round up, as on the server.
                    return Math.floor(Number((a(0, v) * m).toPrecision(15)) + 0.5) / m;
                });
            case "floor": return node((v) => Math.floor(a(0, v)));
            case "ceil": return node((v) => Math.ceil(a(0, v)));
            case "abs": return node((v) => Math.abs(a(0, v)));
            case "sqrt": return node((v) => Math.sqrt(a(0, v)));
            case "log": return node((v) => Math.log(a(0, v)));
            case "exp": return node((v) => Math.exp(a(0, v)));
            case "pow": return node((v) => Math.pow(a(0, v), a(1, v)));
            case "if": return node((v) => (truthy(a(0, v)) ? a(1, v) : a(2, v)));
            default: return node((v) => Math.min(Math.max(a(0, v), a(1, v)), a(2, v))); // clamp
        }
    };
    next();
    const root = expr(0);
    if (tok !== "")
        throw new Error(`unexpected "${tok}"`);
    return { names, eval: (vars) => root(vars || {}) };
}
