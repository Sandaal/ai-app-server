// Generated pages (ADR 0118): a page is data, blocks from a fixed set of
// components. renderPage builds it with DOM calls only (createElement and
// textContent, never innerHTML), so nothing in a page can run as script,
// whoever made it. Native elements, labels, headers and text equivalents
// keep it usable by keyboard and screen reader. A calculator (calc) works
// out its results from formulas (expr.ts), never code.
import { compileFormula } from "./expr.js";
export const UI_CONTENT_TYPE = "application/vnd.aiapp.ui+json";
export const VIEW_STYLE = `
.page { display: grid; gap: 14px; }
.page h2, .page h3, .page h4 { margin: 6px 0 0; line-height: 1.25; }
.page p { margin: 0; white-space: pre-wrap; }
.page table { border-collapse: collapse; width: 100%; }
.page th, .page td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--bd, #e3e3e8); }
.page caption { text-align: left; font-weight: 600; padding-bottom: 6px; }
.page .callout { padding: 10px 12px; border-radius: 8px; border-left: 4px solid var(--a, #2f6feb); background: rgba(47,111,235,.08); }
.page .callout.warning { border-color: #b26a00; background: rgba(178,106,0,.1); } .page .callout.error { border-color: #c62828; background: rgba(198,40,40,.08); }
.page .callout.success { border-color: #2e7d32; background: rgba(46,125,50,.08); }
.page .stat { border: 1px solid var(--bd, #e3e3e8); border-radius: 8px; padding: 10px 12px; }
.page .stat .v { font-size: 1.6em; font-weight: 650; }
.page .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; }
.page form { display: grid; gap: 8px; border: 1px solid var(--bd, #e3e3e8); border-radius: 8px; padding: 12px; }
.page label { display: grid; gap: 4px; font-weight: 500; }
.page input:not([type=checkbox]), .page select, .page textarea { font: inherit; padding: 6px 8px; border: 1px solid var(--bd, #c9c9d1); border-radius: 6px; }
.page label.check { display: flex; gap: 8px; align-items: center; }
.page :focus-visible { outline: 3px solid var(--a, #2f6feb); outline-offset: 2px; }
.page figure { margin: 0; } .page figcaption { font-weight: 600; }
.page svg { width: 100%; height: auto; max-height: 320px; }
.page .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.page .result:empty { display: none; }
.page .calc { display: grid; gap: 10px; border: 1px solid var(--bd, #e3e3e8); border-radius: 8px; padding: 12px; }
.page .calc h3 { margin: 0; }
.page .calc .in { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
.page .calc dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; margin: 0; }
.page .calc dl div { border-left: 3px solid var(--a, #2f6feb); padding-left: 8px; }
.page .calc dt { font-size: .9em; } .page .calc dd { margin: 0; font-size: 1.35em; font-weight: 650; }
.page .calc .row { display: flex; gap: 8px; align-items: center; } .page .calc input[type=range] { flex: 1; }
`;
const COLORS = ["#2f6feb", "#e8590c", "#2b8a3e", "#ae3ec9", "#c92a2a", "#1098ad", "#5c940d", "#d6336c", "#495057"];
const SVG = "http://www.w3.org/2000/svg";
/** Links a page may show: https, mailto, or a path on this server. */
export function safeHref(h) {
    if (typeof h !== "string")
        return null;
    if (/^\/(?!\/)[^\s\\]*$/.test(h))
        return h;
    try {
        const u = new URL(h);
        if (u.protocol === "https:" && u.host && !u.username)
            return u.href;
        if (u.protocol === "mailto:")
            return u.href;
    }
    catch { /* not a URL */ }
    return null;
}
/** Routes a form or button may call: a path in the same app, not a built-in one. */
export function safeRoute(r) {
    return typeof r === "string" && /^\/[A-Za-z0-9._~/-]{0,254}$/.test(r) && !r.includes("..") && !r.includes("//") && !r.startsWith("/_") ? r : null;
}
/** Shows a calculator's number: money with 2 digits, percent with a %, "—" when undefined. */
export function formatResult(x, o = {}) {
    if (!Number.isFinite(x))
        return "—";
    const fixed = typeof o.digits === "number" ? Math.min(Math.max(Math.trunc(o.digits), 0), 6) : undefined;
    const money = o.format === "money";
    const text = x.toLocaleString(undefined, {
        minimumFractionDigits: fixed ?? (money ? 2 : 0),
        maximumFractionDigits: fixed ?? 2,
    });
    const unit = typeof o.unit === "string" ? o.unit : "";
    if (o.format === "percent")
        return text + "%" + (unit ? " " + unit : "");
    if (money && /^[$€£¥₹]$/.test(unit))
        return (x < 0 ? "-" + unit + text.slice(1) : unit + text);
    return unit ? text + " " + unit : text;
}
const str = (v) => (typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "");
const arr = (v) => (Array.isArray(v) ? v : []);
let uid = 0;
/** Builds a page as DOM nodes. */
export function renderPage(page, opts = {}) {
    const d = opts.document || globalThis.document;
    if (!d)
        throw new Error("renderPage needs a document");
    const el = (tag, text, cls) => {
        const e = d.createElement(tag);
        if (text !== undefined)
            e.textContent = text;
        if (cls)
            e.className = cls;
        return e;
    };
    const root = el("div", undefined, "page");
    if (page && typeof page.title === "string" && page.title)
        root.append(el("h2", page.title));
    const showResult = (box, v) => {
        box.replaceChildren();
        if (v && typeof v === "object" && Array.isArray(v.blocks))
            box.append(renderPage(v, opts));
        else
            box.append(el("p", typeof v === "string" ? v : JSON.stringify(v, null, 2)));
    };
    const run = async (route, body, box, btn) => {
        if (!opts.call)
            return;
        btn.disabled = true;
        box.setAttribute("aria-busy", "true");
        try {
            showResult(box, await opts.call(route, body));
        }
        catch (e) {
            box.replaceChildren(el("p", e.message || "Something went wrong.", "callout error"));
        }
        finally {
            btn.disabled = false;
            box.removeAttribute("aria-busy");
        }
    };
    const block = (b, top) => {
        switch (b.type) {
            case "heading": {
                const lv = Math.min(Math.max(Number(b.level) || 1, 1), 3);
                return el(["h2", "h3", "h4"][lv - 1], str(b.text));
            }
            case "text": return el("p", str(b.text));
            case "callout": {
                const tone = ["info", "success", "warning", "error"].includes(str(b.tone)) ? str(b.tone) : "info";
                const c = el("p", str(b.text), "callout " + tone);
                c.setAttribute("role", tone === "error" ? "alert" : "note");
                return c;
            }
            case "divider": return el("hr");
            case "list": {
                const l = el(b.ordered ? "ol" : "ul");
                for (const it of arr(b.items))
                    l.append(el("li", str(it)));
                return l;
            }
            case "table": return table(b);
            case "stat": {
                const s = el("div", undefined, "stat");
                s.setAttribute("role", "group");
                s.setAttribute("aria-label", str(b.label));
                s.append(el("div", str(b.label)), el("div", str(b.value) + (b.unit ? " " + str(b.unit) : ""), "v"));
                if (b.note)
                    s.append(el("div", str(b.note), "muted"));
                return s;
            }
            case "link": {
                const href = safeHref(b.href);
                if (!href)
                    return null;
                const a = el("a", str(b.text) || href);
                a.href = href;
                if (/^https:/.test(href)) {
                    a.target = "_blank";
                    a.rel = "noopener noreferrer";
                }
                const p = el("p");
                p.append(a);
                return p;
            }
            case "chart": return chart(b);
            case "button": {
                const route = safeRoute(b.route);
                if (!route)
                    return null;
                const wrap = el("div");
                const btn = el("button", str(b.label) || "Go");
                btn.type = "button";
                const box = el("div", undefined, "result");
                box.setAttribute("aria-live", "polite");
                btn.addEventListener("click", () => run(route, b.body ?? {}, box, btn));
                wrap.append(btn, box);
                return wrap;
            }
            case "form": return form(b);
            case "calc": return calc(b);
            case "columns": {
                if (!top)
                    return null;
                const c = el("div", undefined, "cols");
                for (const cell of arr(b.cells)) {
                    const col = el("div", undefined, "page");
                    for (const x of arr(cell)) {
                        const n = x && typeof x === "object" ? block(x, false) : null;
                        if (n)
                            col.append(n);
                    }
                    c.append(col);
                }
                return c;
            }
        }
        return null; // not a page component: shown as nothing
    };
    const table = (b) => {
        const t = el("table");
        if (b.caption)
            t.append(el("caption", str(b.caption)));
        const cols = arr(b.columns);
        if (cols.length) {
            const tr = el("tr");
            for (const c of cols) {
                const th = el("th", str(c));
                th.scope = "col";
                tr.append(th);
            }
            const head = el("thead");
            head.append(tr);
            t.append(head);
        }
        const body = el("tbody");
        for (const r of arr(b.rows)) {
            const tr = el("tr");
            for (const c of arr(r))
                tr.append(el("td", str(c)));
            body.append(tr);
        }
        t.append(body);
        return t;
    };
    const chart = (b) => {
        const labels = arr(b.labels).map(str);
        const series = arr(b.series).map((s) => ({ name: str(s.name), values: arr(s.values).map(Number) }));
        const kind = ["bar", "line", "pie"].includes(str(b.kind)) ? str(b.kind) : "bar";
        const fig = el("figure");
        const title = str(b.title) || "Chart";
        fig.append(el("figcaption", title));
        const svg = d.createElementNS(SVG, "svg");
        const W = 600, H = 260, P = 30;
        svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
        svg.setAttribute("role", "img");
        const unit = b.unit ? " " + str(b.unit) : "";
        svg.setAttribute("aria-label", title + ": " + series.map((s) => (s.name ? s.name + ": " : "") +
            s.values.map((v, i) => (labels[i] ?? "") + " " + v + unit).join(", ")).join("; "));
        const shape = (tag, attrs, tip) => {
            const n = d.createElementNS(SVG, tag);
            for (const [k, v] of Object.entries(attrs))
                n.setAttribute(k, String(v));
            if (tip) {
                const t = d.createElementNS(SVG, "title");
                t.textContent = tip;
                n.append(t);
            }
            svg.append(n);
            return n;
        };
        const all = series.flatMap((s) => s.values).filter(Number.isFinite);
        if (kind === "pie" && series[0]) {
            const vals = series[0].values.map((v) => Math.max(0, v || 0));
            const total = vals.reduce((a, v) => a + v, 0) || 1;
            let a0 = -Math.PI / 2;
            const cx = W / 2, cy = H / 2, r = H / 2 - P / 2;
            vals.forEach((v, i) => {
                const a1 = a0 + (v / total) * Math.PI * 2;
                const large = a1 - a0 > Math.PI ? 1 : 0;
                const p = (a) => `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`;
                shape("path", { d: `M ${cx} ${cy} L ${p(a0)} A ${r} ${r} 0 ${large} 1 ${p(a1)} Z`, fill: COLORS[i % COLORS.length] }, (labels[i] ?? "") + ": " + v + unit);
                a0 = a1;
            });
        }
        else if (all.length) {
            const lo = Math.min(0, ...all), hi = Math.max(0, ...all) || 1;
            const y = (v) => H - P - ((v - lo) / (hi - lo || 1)) * (H - 2 * P);
            const n = Math.max(labels.length, 1), step = (W - 2 * P) / n;
            shape("line", { x1: P, x2: W - P, y1: y(0), y2: y(0), stroke: "#999" });
            series.forEach((s, si) => {
                const color = COLORS[si % COLORS.length];
                if (kind === "line") {
                    shape("polyline", { points: s.values.map((v, i) => `${(P + step * (i + 0.5)).toFixed(1)},${y(v).toFixed(1)}`).join(" "), fill: "none", stroke: color, "stroke-width": 2 });
                    s.values.forEach((v, i) => shape("circle", { cx: P + step * (i + 0.5), cy: y(v), r: 3, fill: color }, (s.name ? s.name + ", " : "") + (labels[i] ?? "") + ": " + v + unit));
                }
                else {
                    const bw = (step * 0.8) / series.length;
                    s.values.forEach((v, i) => {
                        const x = P + step * i + step * 0.1 + bw * si;
                        shape("rect", { x: x.toFixed(1), y: Math.min(y(v), y(0)).toFixed(1), width: Math.max(bw - 1, 1).toFixed(1), height: Math.abs(y(v) - y(0)).toFixed(1), fill: color }, (s.name ? s.name + ", " : "") + (labels[i] ?? "") + ": " + v + unit);
                    });
                }
            });
            labels.forEach((l, i) => { if (n <= 27) {
                const t = shape("text", { x: P + step * (i + 0.5), y: H - 8, "text-anchor": "middle", "font-size": 11, fill: "currentColor" });
                t.textContent = l;
            } });
        }
        fig.append(svg);
        // The numbers as a table too, for screen readers and copying.
        const data = el("details");
        data.append(el("summary", "Data"));
        data.append(table({ type: "table", columns: ["", ...series.map((s) => s.name || "Value")], rows: labels.map((l, i) => [l, ...series.map((s) => String(s.values[i] ?? ""))]) }));
        fig.append(data);
        return fig;
    };
    const form = (b) => {
        const route = safeRoute(b.route);
        if (!route)
            return null;
        const f = el("form");
        f.noValidate = false;
        if (b.title) {
            const h = el("h3", str(b.title));
            h.id = "f" + ++uid;
            f.append(h);
            f.setAttribute("aria-labelledby", h.id);
        }
        const inputs = [];
        for (const raw of arr(b.fields)) {
            const fd = raw;
            const name = str(fd.name);
            if (!/^[A-Za-z][A-Za-z0-9_]{0,62}$/.test(name))
                continue;
            const kind = str(fd.kind) || "text";
            const label = el("label", undefined, kind === "checkbox" ? "check" : undefined);
            let node;
            if (kind === "textarea")
                node = el("textarea");
            else if (kind === "select") {
                node = el("select");
                for (const o of arr(fd.options)) {
                    const op = el("option", str(o));
                    op.value = str(o);
                    node.append(op);
                }
            }
            else {
                node = el("input");
                node.type = ["number", "date", "email", "checkbox"].includes(kind) ? kind : "text";
            }
            node.name = name;
            if (fd.required)
                node.required = true;
            if (fd.placeholder && "placeholder" in node)
                node.placeholder = str(fd.placeholder);
            const text = el("span", str(fd.label) || name);
            if (kind === "checkbox")
                label.append(node, text);
            else
                label.append(text, node);
            f.append(label);
            inputs.push({ name, kind, node });
        }
        const btn = el("button", str(b.submit) || "Send");
        btn.type = "submit";
        const box = el("div", undefined, "result");
        box.setAttribute("aria-live", "polite");
        f.append(btn, box);
        f.addEventListener("submit", (ev) => {
            ev.preventDefault();
            if (typeof f.reportValidity === "function" && !f.reportValidity())
                return;
            const values = {};
            for (const i of inputs) {
                if (i.kind === "checkbox")
                    values[i.name] = i.node.checked;
                else if (i.kind === "number")
                    values[i.name] = i.node.value === "" ? null : Number(i.node.value);
                else
                    values[i.name] = i.node.value;
            }
            void run(route, values, box, btn);
        });
        return f;
    };
    const calc = (b) => {
        const box = el("section", undefined, "calc");
        box.setAttribute("role", "group");
        const title = el("h3", str(b.title) || "Calculator");
        title.id = "c" + ++uid;
        box.setAttribute("aria-labelledby", title.id);
        box.append(title);
        const ins = [];
        const known = new Set();
        const inWrap = el("div", undefined, "in");
        for (const raw of arr(b.inputs)) {
            const f = raw;
            const name = str(f.name);
            if (!/^[A-Za-z][A-Za-z0-9_]{0,62}$/.test(name) || known.has(name))
                continue;
            const kind = ["number", "range", "select", "checkbox"].includes(str(f.kind)) ? str(f.kind) : "number";
            const value = Number(f.value) || 0;
            const label = el("label", undefined, kind === "checkbox" ? "check" : undefined);
            const text = el("span", str(f.label) || name);
            let node;
            let values;
            if (kind === "select") {
                node = el("select");
                values = [];
                for (const o of arr(f.options)) {
                    const om = o;
                    const op = el("option", str(om.label));
                    op.value = String(values.length);
                    if (Number(om.value) === value)
                        op.selected = true;
                    values.push(Number(om.value) || 0);
                    node.append(op);
                }
            }
            else {
                const i = el("input");
                i.type = kind;
                for (const k of ["min", "max", "step"])
                    if (typeof f[k] === "number")
                        i[k] = String(f[k]);
                if (kind === "number" && typeof f.step !== "number")
                    i.step = "any";
                if (kind === "checkbox")
                    i.checked = value !== 0;
                else
                    i.value = String(value);
                node = i;
            }
            node.name = name;
            if (kind === "checkbox")
                label.append(node, text);
            else if (kind === "range") {
                const shown = el("output");
                const row = el("span", undefined, "row");
                row.append(node, shown);
                const unit = str(f.unit);
                const show = () => { shown.textContent = formatResult(node.valueAsNumber, { unit }); };
                node.addEventListener("input", show);
                show();
                label.append(text, row);
            }
            else {
                if (f.unit)
                    text.textContent += " (" + str(f.unit) + ")";
                label.append(text, node);
            }
            inWrap.append(label);
            ins.push({ name, kind, node, values });
            known.add(name);
        }
        box.append(inWrap);
        const outs = [];
        const dl = el("dl");
        for (const raw of arr(b.outputs)) {
            const o = raw;
            let f;
            try {
                f = compileFormula(str(o.expr), (n) => known.has(n));
            }
            catch {
                continue;
            }
            const item = el("div"), out = el("output");
            out.setAttribute("aria-live", "polite");
            const dd = el("dd");
            dd.append(out);
            item.append(el("dt", str(o.label) || str(o.name)), dd);
            dl.append(item);
            const name = str(o.name);
            if (/^[A-Za-z][A-Za-z0-9_]{0,62}$/.test(name))
                known.add(name);
            outs.push({ name, label: str(o.label) || name, f, o, node: out });
        }
        if (outs.length)
            box.append(dl);
        // A table worked out row by row (repeat).
        const rep = b.repeat && typeof b.repeat === "object" ? b.repeat : null;
        let count = null;
        const cols = [];
        let tbody = null;
        if (rep) {
            try {
                count = compileFormula(str(rep.count), (n) => known.has(n));
            }
            catch {
                count = null;
            }
            const inRow = new Set(["row"]);
            for (const raw of arr(rep.columns)) {
                const o = raw;
                try {
                    cols.push({ name: str(o.name), f: compileFormula(str(o.expr), (n) => known.has(n) || inRow.has(n)), o });
                }
                catch {
                    continue;
                }
                if (o.name)
                    inRow.add(str(o.name));
            }
            if (count && cols.length) {
                const t = table({ type: "table", caption: rep.caption, columns: cols.map((c) => str(c.o.label) || c.name) });
                tbody = t.querySelector("tbody");
                const wrap = el("div");
                wrap.style.maxHeight = "420px";
                wrap.style.overflow = "auto";
                wrap.tabIndex = 0;
                wrap.setAttribute("role", "region");
                wrap.setAttribute("aria-label", str(rep.caption) || "Table");
                wrap.append(t);
                box.append(wrap);
            }
        }
        const read = () => {
            const v = {};
            for (const i of ins) {
                if (i.kind === "checkbox")
                    v[i.name] = i.node.checked ? 1 : 0;
                else if (i.values)
                    v[i.name] = i.values[Number(i.node.value)] ?? 0;
                else
                    v[i.name] = i.node.value === "" ? NaN : Number(i.node.value);
            }
            return v;
        };
        const results = {};
        const update = () => {
            const v = read();
            for (const o of outs) {
                const x = o.f.eval(v);
                if (o.name)
                    v[o.name] = x;
                results[o.name || o.label] = x;
                o.node.textContent = formatResult(x, o.o);
            }
            if (tbody && count) {
                const n = Math.min(Math.max(Math.round(count.eval(v)) || 0, 0), 540);
                const rows = [];
                for (let r = 1; r <= n; r++) {
                    const rv = { ...v, row: r };
                    const tr = el("tr");
                    for (const c of cols) {
                        const x = c.f.eval(rv);
                        if (c.name)
                            rv[c.name] = x;
                        tr.append(el("td", formatResult(x, c.o)));
                    }
                    rows.push(tr);
                }
                tbody.replaceChildren(...rows);
            }
        };
        for (const i of ins)
            i.node.addEventListener(i.kind === "select" || i.kind === "checkbox" ? "change" : "input", update);
        update();
        const route = safeRoute(b.route);
        if (route && opts.call) {
            const btn = el("button", str(b.submit) || "Send");
            btn.type = "button";
            const res = el("div", undefined, "result");
            res.setAttribute("aria-live", "polite");
            btn.addEventListener("click", () => { update(); void run(route, { ...read(), results: { ...results } }, res, btn); });
            box.append(btn, res);
        }
        return ins.length ? box : null;
    };
    const tag = (b, n) => {
        if (typeof b.id === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(b.id))
            n.dataset.block = b.id;
        return n;
    };
    for (const b of arr(page && page.blocks)) {
        let n = b && typeof b === "object" ? block(b, true) : null;
        if (!n)
            continue;
        n = tag(b, n);
        root.append(opts.wrap ? opts.wrap(b, n) : n);
    }
    return root;
}
