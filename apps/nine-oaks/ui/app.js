// Nine Oaks' workspaces. One page: the role behind the sign-in decides which
// opens. Hiding a button is never the protection: the server checks each act.
import { AIAppClient } from "/_sdk/aiapp.js";

const APP = "nine-oaks", $ = (s) => document.querySelector(s);
const E = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const S = { key: sessionStorage.getItem("nine-key") || "", me: null, d: {}, loops: [], tab: "", q: {}, draft: {}, es: false, opt: 0, options: null, busy: false, error: "" };
let client, stop, rev = -1;

// --- small parts ---
const tag = (x, c = "") => `<span class="tag ${c}">${E(x)}</span>`, ai = tag("AI", "ai");
const btn = (label, act, c = "") => `<button class="btn ${c}" data-a="${E(JSON.stringify(act))}" ${S.busy ? "disabled" : ""}>${E(label)}</button>`;
const box = (h, b, c = "") => `<section class="box ${c}">${h ? `<h2>${h}</h2>` : ""}${b}</section>`;
const head = (h, p) => `<div class="top"><h1>${E(h)}</h1><p>${E(p)}</p></div>`;
const row = (t, s, acts = "") => `<div class="row"><div><div class="t">${t}</div><div class="sub">${s}</div></div><div class="acts">${acts}</div></div>`;
const field = (id, label, o = {}) => `<label for="f-${id}">${E(label)}</label>${o.rows ? `<textarea id="f-${id}" data-f="${id}" rows="${o.rows}">${E(S.draft[id] ?? o.value ?? "")}</textarea>` : `<input id="f-${id}" data-f="${id}" value="${E(S.draft[id] ?? o.value ?? "")}" autocomplete="off">`}`;
const money = (n) => "$" + Number(n || 0).toLocaleString("en-US");
const lang = () => (S.me?.role === "patient" && S.es ? "es" : "en");
const day = (d) => new Date(d.length > 10 ? d : d + "T12:00").toLocaleDateString(lang(), { weekday: "short", day: "numeric", month: "short" });
const time = (t) => new Date("2000-01-01T" + t).toLocaleTimeString(lang(), { hour: "numeric", minute: "2-digit" });
const ago = (ms) => new Date(ms).toLocaleString(lang(), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const ROLE = { "front-desk": "Front desk", doctor: "Doctor", nurse: "Nurse", biller: "Billing", manager: "Manager", referrals: "Referrals", records: "Records", office: "Office manager", compliance: "Compliance" };
const PROOF = { seen: "the visit itself", "active-plan": "the insurer’s confirmation", answered: "an answer to the patient", called: "a nurse’s call", "approval-number": "the approval number", fitted: "the monitor fitted", released: "the result, released by the doctor", booked: "a booked visit", letter: "the specialist’s letter", told: "the doctor’s note to the patient", payment: "the payment", decision: "a decision", filed: "saying whose it is", reviewed: "a doctor’s review", sent: "the records, sent" };
const talk = (l, me) => `<div class="say">${l.map((m) => `<div class="${m.alarm ? "a x" : m.who === "ai" ? "a" : m.who === "staff" ? "h" : ""}"><small>${E(m.who === "patient" ? me : m.who === "ai" ? (lang() === "es" ? "Asistente (IA)" : "Assistant (AI)") : m.name)}</small>${E(m.text)}${(m.did || []).map((d) => `<b>✓ ${E(d)}</b>`).join("")}</div>`).join("")}</div>`;
const timeline = (t) => !t ? "" : box("Timeline", `${t.lines.length ? `<ul class="tl">${t.lines.map((e) => `<li><time>${E(ago(e.at))}</time><span>${E(e.text)} ${e.ai ? ai : ""}</span></li>`).join("")}</ul>` : '<p class="sub">Nothing yet.</p>'}${t.hidden ? `<p class="sub small">${t.hidden} ${t.hidden > 1 ? "entries are" : "entry is"} hidden from your role.</p>` : ""}`);

// --- a promise, with everyone who has had it ---
const loopCard = (l) => {
  const ask = l.asked && l.asks?.[0], can = (v) => l.can?.includes(v), others = (l.team || []).filter((r) => r !== l.owner.role);
  const said = l.log.filter((e) => ["said", "handed", "noted", "proof"].includes(e.what)).slice(-6);
  return box("", `<div class="t" style="font-size:18px">${E(l.about ? `${l.title}: ${l.about}` : l.title)} ${l.late ? tag("Late", "red") : l.stuck ? tag("Stuck", "amb") : tag("On time", "ok")}</div>
    <p><b>${E(ROLE[l.owner.role] || l.owner.role)}</b> has it now. ${l.next ? `Next: ${E(l.next.text)}${l.next.at ? ", " + E(day(l.next.at)) : ""}.` : ""}</p>
    <p class="sub">Due ${E(day(l.due))}. Closes with ${E((l.missing || []).map((m) => PROOF[m] || m).join(" and "))}.</p>
    ${said.length ? `<div class="say">${said.map((e) => `<div><small>${E(ROLE[e.role] || "The app")}${e.to ? " to " + E(ROLE[e.to] || e.to) : ""}</small>${E(e.text || (e.what === "handed" ? "handed it over" : ""))}</div>`).join("")}</div>` : ""}
    ${can("say") ? `${field("l" + l.id, ask ? "Answer " + (ROLE[ask.role] || "them") : "Ask or tell the people on this", { rows: 2 })}<div class="acts">${ask ? "" : `<select data-f="t${l.id}" aria-label="To">${["", ...others].map((r) => `<option value="${r}" ${S.draft["t" + l.id] === r ? "selected" : ""}>${E(ROLE[r] || "Everyone on it")}</option>`).join("")}</select>`}${btn(ask ? "Answer" : "Send", ["say", l.id, ask?.id || 0], "p")}</div>` : ""}
    <div class="acts">${can("take") ? btn("I’ll take it", ["take", l.id]) : ""}${can("hand") ? others.map((r) => btn("Hand to " + (ROLE[r] || r).toLowerCase(), ["hand", l.id, r])).join("") : ""}${l.missing?.includes("called") && can("prove") ? btn("I called", ["prove", l.id, "called"], "p") : ""}</div>`);
};
const promises = ["Promises", () => head("Promises", "Each closes only when its proof arrives. Questions for you come first.") + ([...S.loops].sort((a, b) => !!b.asked - !!a.asked || !!b.mine - !!a.mine).map(loopCard).join("") || box("", "<p>Nothing is open.</p>")), () => S.loops.filter((l) => l.mine || l.asked).length];

// --- the patient's screens, in English and Spanish ---
const ES = { "My care": "Mi salud", "Next step": "Próximo paso", Book: "Citas", Messages: "Mensajes", "My journey": "Mi camino", Bills: "Cuentas", Results: "Resultados", Hello: "Hola", "Nothing to do right now": "No tiene nada pendiente", "Write to us if you need anything.": "Escríbanos si necesita algo.", "Write to us": "Escríbanos", Send: "Enviar", "Sending…": "Enviando…",
  "Your next visit": "Su próxima cita", "We’re confirming your visit": "Estamos confirmando su cita", with: "con", at: "a las", office: "oficina", "We need your new insurance": "Necesitamos su nuevo seguro", "The plan we have has ended. Nothing changes for your visit.": "El plan que tenemos terminó. Su cita no cambia.", "Insurer, as on the card": "Seguro, como dice la tarjeta", "Member number": "Número de miembro", "Check and save": "Revisar y guardar", "Insurance checked": "Seguro revisado", "You pay": "Usted paga",
  "Choose a date with the specialist": "Elija una fecha con el especialista", "Our promises to you": "Lo que le prometimos", "If you have chest pain, faint or can’t breathe, call 911.": "Si tiene dolor de pecho, se desmaya o no puede respirar, llame al 911.", "Find a time": "Buscar una hora", "Soon": "Pronto", "It can wait": "Puede esperar", "Choose a time": "Elija una hora", "Book this time": "Reservar esta hora", "You have a visit. Choosing another time moves it.": "Ya tiene una cita. Si elige otra hora, se cambia.", "What is it for?": "¿Para qué es?",
  "Your journey starts with a visit.": "Su camino empieza con una cita.", "Visit with": "Cita con", Done: "Hecho", "We’re on it": "En proceso", "Heart monitor, 14 days": "Monitor del corazón, 14 días", "Blood tests": "Análisis de sangre", "Heart specialist": "Especialista del corazón", "You owe": "Usted debe", "Pay now (pretend)": "Pagar ahora (simulado)", "Nothing to pay.": "Nada que pagar.", "Your insurer said no to a bill. We’re dealing with it. Don’t pay anything for it.": "Su seguro rechazó una cuenta. Nosotros nos ocupamos. No pague nada por ella.",
  "Results appear here once your doctor has looked at them.": "Los resultados aparecen aquí cuando su doctor los revisa.", "About the letter from": "Sobre la carta de", "You’re writing with a person now.": "Ahora le escribe una persona." };
const L = (x) => (S.es ? ES[x] || x : x);
const WORD = { monitor: "Heart monitor, 14 days", blood: "Blood tests", referral: "Heart specialist" }, DONE = { monitor: ["fitted"], blood: ["released"], referral: ["letter"] };
const insuranceForm = (who = "") => `${field("ins" + who, L("Insurer, as on the card"))}${field("mem" + who, L("Member number"))}${btn(L("Check and save"), ["insurance", who], "p")}`;
const P = {
  home() {
    const d = S.d, v = d.visit, offered = d.orders.find((o) => o.status === "offered");
    return `<h1>${L("Hello")}, ${E(d.name.split(" ")[0])}</h1>
    ${offered ? box(L("Choose a date with the specialist"), offered.dates.map((x) => btn(`${day(x.slice(0, 10))}, ${time(x.slice(11))}`, ["do", "pick_date", { order: offered.id, date: x }], "p")).join("")) : ""}
    ${v ? box("", `<p class="sub">${L(v.status === "held" ? "We’re confirming your visit" : "Your next visit")}</p><h2 style="font-size:26px;line-height:1.15">${E(day(v.date))}, ${E(time(v.start))}</h2><p>${E(v.office)}, ${L("with")} ${E(v.with)}</p>${d.cover?.active ? `<p class="sub">${L("Insurance checked")}. ${L("You pay")} $${E(d.cover.copay)}.</p>` : ""}`, "leaf") : offered ? "" : box("", `<h2>${L("Nothing to do right now")}</h2><p>${L("Write to us if you need anything.")}</p>`, "leaf")}
    ${d.cover && !d.cover.active ? box(L("We need your new insurance"), `<p>${L("The plan we have has ended. Nothing changes for your visit.")}</p>${insuranceForm()}`, "warn") : ""}
    ${d.promises.some((p) => p.told && p.kind !== "visit") ? box(L("Our promises to you"), d.promises.filter((p) => p.told && p.kind !== "visit").map((p) => `<p>${E(p.told)}</p>`).join("")) : ""}
    ${btn(L("Write to us"), ["tab", "msg"])}<p class="small">${L("If you have chest pain, faint or can’t breathe, call 911.")}</p>`;
  },
  book() {
    return `<h1>${L("Choose a time")}</h1>${S.d.visit ? `<p class="sub">${L("You have a visit. Choosing another time moves it.")}</p>` : ""}
    ${field("reason", L("What is it for?"))}<div class="acts">${btn(L("Soon"), ["find", true])}${btn(L("It can wait"), ["find", false])}</div>
    ${S.options ? S.options.map((o, i) => `<button class="opt" data-a='["opt",${i}]' aria-pressed="${S.opt === i}"><b>${E(day(o.date))}, ${E(time(o.start))}</b><span>${E(o.office)}, ${E(o.name)}</span><span class="sub">${E(S.me?.role === "patient" ? o.says : o.why)}</span></button>`).join("") + btn(L("Book this time"), ["book"], "p") : ""}`;
  },
  msg: () => `<h1>${L("Messages")}</h1>${talk(S.d.talk, S.d.name.split(" ")[0])}${field("text", L("Write to us"), { rows: 2 })}${btn(L(S.busy ? "Sending…" : "Send"), ["write"], "p")}`,
  path: () => `<h1>${L("My journey")}</h1>${S.d.seen.length ? box("", [...S.d.seen.map((v) => row(`${L("Visit with")} ${E(v.with)}`, E(day(v.date)), tag(L("Done"), "ok"))), ...S.d.orders.map((o) => row(L(WORD[o.kind]), o.date ? `${E(day(o.date.slice(0, 10)))}, ${E(time(o.date.slice(11)))}` : "", DONE[o.kind].includes(o.status) ? tag(L("Done"), "ok") : tag(L("We’re on it"), "ai")))].join("")) : `<p>${L("Your journey starts with a visit.")}</p>`}`,
  bills: () => `<h1>${L("Bills")}</h1>${box("", S.d.owes ? `<span class="sub">${L("You owe")}</span><div class="big">$${E(S.d.owes)}</div>${btn(L("Pay now (pretend)"), ["do", "pay", {}], "p")}` : `<p>${L("Nothing to pay.")}</p>`)}${S.d.fighting ? `<p>${L("Your insurer said no to a bill. We’re dealing with it. Don’t pay anything for it.")}</p>` : ""}`,
  results: () => `<h1>${L("Results")}</h1>${S.d.letters.map((l) => box(`${L("About the letter from")} ${E(l.from)}`, `<p style="white-space:pre-line">${E(l.told)}</p>`)).join("")}${S.d.orders.filter((o) => o.kind === "blood" && o.told).map((o) => box(L("Blood tests"), `<p>${E(o.told)}</p>`)).join("")}${S.d.letters.length || S.d.orders.some((o) => o.told) ? "" : `<p class="sub">${L("Results appear here once your doctor has looked at them.")}</p>`}`,
};
const phone = (f) => () => `<div class="phone"><div class="acts" style="justify-content:flex-end">${btn(S.es ? "English" : "Español", ["lang"])}</div>${f()}</div>`;

// --- the front desk ---
const cover = (p) => !p.cover ? tag("Insurance not checked yet") : p.cover.active ? tag("Insurance active", "ok") : tag("Insurance not active", "red");
const visitLine = (v) => v ? `${day(v.date)}, ${time(v.start)}, ${v.office}, ${v.with}` : "";
const desk = {
  queue: ["Live queue", () => {
    const l = S.d.people, p = l.find((x) => x.id === S.q.patient) || l.find((x) => x.talk.length) || l[0], hot = S.loops.filter((x) => x.kind === "warning");
    return head("Who is writing to us", "All offices. The AI answers until you take over.") + hot.map((x) => box(`${E(x.about)} ${tag("Warning sign", "red")}`, `<p>The AI stopped and said to call 911. The nurse has it. Due ${E(new Date(x.due).toLocaleTimeString())}.</p>${x.can.includes("prove") ? btn("I called", ["prove", x.id, "called"], "p") : ""}`, "alert")).join("") +
    `<div class="chips pick">${l.map((x) => `<button data-a="${E(JSON.stringify(["patient", x.id]))}" aria-pressed="${x.id === p.id}">${E(x.name)}</button>`).join("")}</div><div class="cols"><div class="stack">
    ${box(`${E(p.name)} ${p.with ? tag(`${p.with} has this`, "ok") : ai}`, `<p class="sub">Born ${E(p.born)}. ${p.lang === "es" ? "Writes in Spanish." : ""} Home office: ${E(p.home)}.</p>${p.talk.length ? talk(p.talk, p.name.split(" ")[0]) : "<p>No messages yet.</p>"}${p.with ? field("reply" + p.id, "Your answer", { rows: 2 }) + `<div class="acts">${btn("Send", ["reply", p.id], "p")}${btn("Give it back to the AI", ["do", "give_back", { patient: p.id }])}</div>` : btn("Take over", ["do", "take_over", { patient: p.id }], "p")}`)}</div><div class="stack">
    ${box("Visit", p.visit ? `<p><b>${E(visitLine(p.visit))}</b></p><p class="sub">${E(p.visit.reason)}</p>${p.visit.why ? `<div class="why"><b>Why this time:</b> ${E(p.visit.why)}.</div>` : ""}${p.visit.status === "booked" ? btn("Check in", ["do", "check_in", { visit: p.visit.id }], "p") : tag(p.visit.status === "held" ? "Waiting for the records system" : "Here", p.visit.status === "held" ? "amb" : "ok")}` : '<p class="sub">No visit booked.</p>')}${timeline(S.d.timeline?.patient === p.id && S.d.timeline)}</div></div>`;
  }, () => S.loops.filter((l) => l.kind === "question" || l.kind === "warning").length],
  cal: ["Calendar", () => {
    const c = S.d.calendar, at = Object.fromEntries((c.taken || []).map((t) => [t.clinician + t.start, t.name]));
    return head("All offices", "Straight from the records system. Two people never get the same doctor at the same time.") + `<div class="chips pick">${S.d.offices.map((o) => `<button data-a="${E(JSON.stringify(["office", o]))}" aria-pressed="${o === c.office}">${E(o)}</button>`).join("")}</div><div class="chips pick">${c.days.map((x) => `<button data-a="${E(JSON.stringify(["date", x]))}" aria-pressed="${x === c.date}">${E(day(x))}</button>`).join("")}</div>` +
      box("", `<div class="scroll"><table><tr><th>Time</th>${c.clinicians.map((x) => `<th>${E(x.name)}</th>`).join("")}</tr>${c.times.map((t) => `<tr><td>${E(time(t))}</td>${c.clinicians.map((x) => { const n = at[x.id + t]; return `<td><div class="slot ${!n ? "open" : n === "Taken" ? "" : "known"}">${E(n || "Open")}</div></td>`; }).join("")}</tr>`).join("")}</table></div>`);
  }],
  insure: ["Insurance", () => head("Insurance", "Checked when a visit is booked, not after the claim comes back.") + S.d.people.map((p) => box(`${E(p.name)} ${cover(p)}`, `<p>${E(p.insurer)}, ${E(p.member)}${p.was && p.was !== p.insurer ? `. Was ${E(p.was)}` : ""}</p>${p.cover && !p.cover.active ? `<p class="sub">${E(p.insurer)} says it ${E(p.cover.why)}.</p>${insuranceForm(p.id)}` : ""}`)).join(""), () => S.d.people.filter((p) => p.cover && !p.cover.active).length],
  fit: ["Monitors", () => head("Heart monitors to fit", "Approved by the insurer, with the number on file.") + box("", S.d.fit.map((o) => row(E(o.name), "14 days", btn("It’s fitted", ["do", "fitted", { order: o.id }], "p"))).join("") || "<p>None right now.</p>"), () => S.d.fit.length],
  promises,
};

// --- the doctor ---
const letterBox = (l) => box(`Letter from ${E(l.from)} about ${E(l.name)}`, `${l.points?.length ? `<div class="why"><b>In short</b> ${ai}<ul>${l.points.map((p) => `<li>${E(p.says)}</li>`).join("")}</ul></div>` : '<p class="sub">The AI has no short version of this one. The letter is below.</p>'}${l.left_out ? `<p class="sub">${l.left_out} more ${l.left_out > 1 ? "points were" : "point was"} left out: the letter doesn’t say it in those words.</p>` : ""}
  <div class="paper">${(l.points || []).reduce((t, p) => { const i = t.toLowerCase().indexOf(E(p.quote).toLowerCase()); return i < 0 ? t : `${t.slice(0, i)}<mark>${t.slice(i, i + E(p.quote).length)}</mark>${t.slice(i + E(p.quote).length)}`; }, E(l.text))}</div>
  ${l.told ? `<p>${tag("Released", "ok")}</p><p style="white-space:pre-line">${E(l.told)}</p>` : `${field("note" + l.id, `Your note to ${l.name.split(" ")[0]}. Read it before it goes`, { rows: 5, value: l.draft })}${l.english && l.english !== l.draft ? `<p class="sub"><b>The draft in English:</b> ${E(l.english)}</p>` : ""}<label class="check"><input type="checkbox" data-f="fu${l.id}" ${S.draft["fu" + l.id] === false ? "" : "checked"}> Promise a follow-up visit with you</label>${btn("Release the note", ["tell", l.id], "p")}`}`);
const doc = {
  sched: ["Schedule", () => head("Your schedule", "The people booked with you, and who is here.") + box("", S.d.visits.map((v) => row(`${E(day(v.date))}, ${E(time(v.start))} ${E(v.name)} ${v.status === "arrived" ? tag("Here", "ok") : v.status === "seen" ? tag("Seen") : ""}`, E(v.reason), btn("Open", ["patient", v.patient, "patient"], v.status === "arrived" ? "p" : ""))).join("") || "<p>Nobody yet.</p>"), () => S.d.visits.filter((v) => v.status === "arrived").length],
  patient: ["Patient", () => {
    const p = S.d.patient;
    if (!p) return head("No patient open", "Open one from your schedule.");
    const v = S.d.visits.filter((x) => x.patient === p.id).sort((a, b) => (a.status === "arrived" ? -1 : 1))[0], KIND = { monitor: "Heart monitor, 14 days", blood: "Blood tests", referral: "Heart specialist" };
    const say = { asked: "The insurer has been asked", approved: `Approved, ${p.orders.find((o) => o.approval)?.approval || ""}`, fitted: "Fitted", ordered: "Ordered", released: "Released to the patient", sent: "Sent, no date yet", offered: "Dates offered to the patient", dated: "Booked", letter: "Letter is here" };
    return head(`${p.name}, born ${p.born}`, p.lang === "es" ? "Speaks Spanish." : "") + `<div class="cols"><div class="stack">${box("On file", `<p>${E(p.about)}</p><p class="sub">From: ${E(p.from)}</p>${v ? `<p><b>Today’s reason:</b> ${E(v.reason)}</p>` : ""}`)}
    ${v?.status === "arrived" ? box("This visit", `${["monitor", "blood", "referral"].map((k) => `<label class="check"><input type="checkbox" data-f="o-${k}" ${S.draft["o-" + k] ? "checked" : ""}> Order: ${KIND[k]}</label>`).join("")}${field("visitnote", "Your note", { rows: 3 })}${btn("Sign and finish the visit", ["finish", v.id], "p")}`) : v?.status === "booked" ? box("", `<p>Booked for ${E(day(v.date))}. Orders open once the front desk checks them in.</p>`) : ""}
    ${p.orders.length ? box("Orders", p.orders.map((o) => row(KIND[o.kind], E(say[o.status] || o.status) + (o.date ? `, ${E(day(o.date.slice(0, 10)))}` : "")) + (o.kind === "blood" && o.status === "ordered" ? field("blood", "Tell the patient what the result means", { rows: 2 }) + btn("Release it", ["blood", o.id], "p") : "")).join("")) : ""}</div>${timeline(p.timeline)}</div>`;
  }],
  decide: ["Decisions", () => head("Waiting for you", "The source is beside every summary.") + (S.d.letters.map(letterBox).join("") || box("", "<p>Nothing is waiting.</p>")), () => S.d.letters.filter((l) => !l.told).length],
  insurers: ["Insurers", () => head("An insurer asks why", "A refused claim only you can answer. Your letter goes to the biller, who sends it.") + (S.d.insurers.map((c) => box(`${E(c.name)}: ${E(c.title.toLowerCase())}, ${money(c.amount)}`, `<p><b>“${E(c.why_refused)}.”</b> Reason code ${E(c.carc)}, ${E(c.insurer)}.</p><p>${E(c.why)}</p>${field("ins" + c.id, "Why this patient needed it", { rows: 4 })}${btn("Send to the biller", ["answer", c.id], "p")}`)).join("") || box("", "<p>Nothing is waiting.</p>")), () => S.d.insurers.length],
  promises,
};

// --- claims ---
const bill = {
  work: ["Work list", () => head("What to work on first", "By the money a step can bring back. Code proposes each step from the reason code and what is on file; you decide.") + (S.d.ready.length ? box("Ready to send", S.d.ready.map((c) => row(`${E(c.name)}, ${money(c.amount)}`, `${E(c.title)}, ${E(c.insurer)}`, btn("Send", ["do", "send_claim", { claim: c.id }], "p"))).join("")) : "") +
    (S.d.claims.length ? Object.entries(S.d.claims.reduce((g, c) => ((g[c.next?.step || "Refused"] ||= []).push(c), g), {})).map(([step, cs]) => box(`${E(step)}: ${cs.length}${cs[0].worth ? `, ${money(cs.reduce((t, c) => t + c.worth, 0))}` : ""}`, cs.map((c) => row(`${E(c.name)}, ${money(c.amount)} ${tag(`${c.carc} · ${c.why_refused}`, "amb")}`, `${E(c.title)}, ${E(c.insurer)}. ${E(c.next?.why || "")}`, btn("Open", ["claim", c.id], ""))).join(""))).join("") : box("Refused", "<p>Nothing is refused.</p>")) +
    (S.d.owes.length ? box("The patient’s share", S.d.owes.map((c) => row(`${E(c.name)}, ${money(c.owes)} ${tag(c.reason, "")}`, `${E(c.title)}. ${E(c.insurer)} paid ${money(c.paid)}.`, btn("Bill the patient", ["work", c.id, "bill-patient"]))).join("")) : "") +
    (S.d.asked.length ? box("Asked", S.d.asked.map((c) => row(`${E(c.name)}, ${money(c.amount)}`, `${E(c.title)}. ${c.asked === "ask-doctor" ? "Waiting for the doctor." : "Waiting for the front desk to ask the patient."}`)).join("")) : "") +
    (S.d.waiting.length ? box("With the insurer", S.d.waiting.map((c) => row(`${E(c.name)}, ${money(c.amount)}`, `${E(c.title)}, ${E(c.insurer)}. ${c.status === "appealed" ? "Appealed." : c.corrected ? "Corrected and sent again." : "Sent."}`)).join("")) : ""), () => S.d.ready.length + S.d.claims.length + S.d.owes.length],
  claim: ["Claim", () => {
    const c = S.d.claims.find((x) => x.id === S.q.claim);
    if (!c) return head("No refused claim open", "Open one from the work list.");
    const n = c.next || {}, other = ["ask-doctor", "ask-patient", "write-off"].filter((s) => s !== n.do);
    const LABEL = { "ask-doctor": "Ask the doctor", "ask-patient": "Ask the patient", "write-off": "Write it off" };
    const step = n.do === "appeal" ? field("w" + c.id, "The appeal: change anything before it goes", { rows: 6, value: c.draft }) + btn("Send the appeal", ["work", c.id, "appeal"], "p")
      : n.do === "write-off" ? "" : btn(n.step || "", ["work", c.id, n.do], "p");
    return head(`${c.name}, ${c.title.toLowerCase()}, ${money(c.amount)}`, "The insurer’s answer, what is on file, and the next step.") + `<div class="cols"><div class="stack">${box(`${E(c.insurer)} said`, `<p><b>“${E(c.why_refused)}.”</b> Reason code ${E(c.carc)}.</p>${(n.remarks || []).map((r) => `<p class="sub">Remark: ${E(r)}.</p>`).join("")}`)}
    ${box("Next step", `<p><b>${E(n.step || "")}</b></p><p>${E(n.why || "")}</p>${step}<p class="sub">Nothing goes to an insurer without you.</p>`)}
    ${c.proof ? box(`Approval on file ${ai}`, `<div class="paper">${E(c.proof.text).replace(E(c.proof.number), (m) => `<mark>${m}</mark>`)}</div><p class="sub">Same patient, insurer, service and dates as the claim.</p>`) : ""}
    ${box("Or", `${field("w-off" + c.id, "If you write it off: why", {})}<div class="acts">${other.map((s) => btn(LABEL[s], ["work", c.id, s])).join("")}</div>`)}
    <details class="box"><summary>The files, as sent and answered (X12)</summary><p class="sub">The claim (837P)</p><pre class="x12">${E(c.x12.sent)}</pre><p class="sub">The answer (835)</p><pre class="x12">${E(c.x12.answer)}</pre></details></div>${timeline(S.d.timeline?.patient === c.patient && S.d.timeline)}</div>`;
  }],
  pattern: ["Patterns", () => S.d.same.count || S.d.seen ? head(S.d.same.count ? `${S.d.same.count} refused claims with one cause` : "One cause, corrected", "Fix the cause once, not claim by claim.") + box("", `<p>Lakeland now wants the approval number in another field.${S.d.same.count ? ` These went out the old way, and each has an approval on file: <b>${money(S.d.same.money)}</b>.` : ""}</p>${S.d.same.count ? row("Correct and send them all", "Each keeps its own promise, open until it’s paid.", btn(`Send the ${S.d.same.count}`, ["do", "correct_all", {}], "p")) : row("The refused claims were sent again", "Each stays open until it’s paid.", tag("Sent", "ok"))}${S.d.rule === "reference" ? row("New claims use the right field", "Approved by the manager.", tag("In use", "ok")) : row("Use the right field from now on", "A rule change needs the practice manager.", S.d.rule_asked ? tag("Waiting for the manager", "amb") : btn("Ask for it", ["do", "ask_rule", {}]))}`) : head("No pattern right now", "When several claims fail for one reason, they appear here together."), () => (S.d.same.count || (S.d.seen && S.d.rule !== "reference" && !S.d.rule_asked) ? 1 : 0)],
  paid: ["Paid", () => head("Money that arrived", "Matched to the claim it pays.") + box("", S.d.paid.map((c) => row(`${E(c.name)}, ${money(c.paid)} ${c.recovered ? tag("After we asked again", "ok") : ""}`, `${E(c.title)}, ${E(c.insurer)}`)).join("") || "<p>Nothing yet.</p>")],
  promises,
};

// --- the practice's own rules, what it was worth, and setup ---
const rulesFor = (r, only) => r.offices.filter((o) => !only || o.office === only).map((o) => box(`${E(o.office)} ${o.live ? tag("AI front desk on", "ok") : tag("People answer", "amb")}`,
  row("The AI front desk", o.live ? "Answers this office’s patients and books for them. Anything else goes to a person." : "Off: every message from this office’s patients goes to a person.", btn(o.live ? "Turn off" : "Turn on", ["do", "set_office", { office: o.office, live: !o.live }], o.live ? "" : "p")) +
  o.clinicians.map((c) => row(`${E(c.name)} ${c.added ? tag("Added") : ""}`, `Takes ${E(c.takes.join(", "))}. ${c.new ? "Takes new patients." : "No new patients."}`,
    r.plans.map((p) => { const has = c.takes.includes(p.plan); return btn(`${has ? "Stop" : "Take"} ${p.plan}`, ["do", "set_clinician", { clinician: c.id, takes: has ? c.takes.filter((x) => x !== p.plan) : [...c.takes, p.plan] }]); }).join("") +
    btn(c.new ? "No new patients" : "Take new patients", ["do", "set_clinician", { clinician: c.id, new: !c.new }]))).join(""))).join("");
const ruleLog = (r) => box("Changes", r.log.map((x) => row(E(x.what), `${E(x.by)}, ${E(ago(x.at))}`)).join("") || "<p class=\"sub\">No changes yet.</p>");
const plansBox = (r) => box("Plans the practice accepts", r.plans.map((p) => row(E(p.plan), p.accepted ? "Accepted for new visits." : "Not accepted: no clinician is offered for it.", btn(p.accepted ? "Stop accepting" : "Accept", ["do", "set_plan", { plan: p.plan, accepted: !p.accepted }]))).join(""));
const PERIOD = [["today", "Today"], ["week", "Last 7 days"], ["all", "Everything"]];
const valuePage = () => {
  const v = S.d.value, at = (t) => (t ? ago(typeof t === "number" ? t : Date.parse(t)) : "");
  return head("What it was worth", "Dollars insurers paid and hours nobody spent, each line with the things it counts.") + `<div class="acts" style="margin-bottom:18px">${PERIOD.map(([k, n]) => btn(n, ["period", k], v.period === k ? "p" : "")).join("")}</div>` +
    `<div class="figs">${box("", `<div class="big">${money(v.money)}</div><p>recovered from refusals and paid</p>`, "leaf")}${box("", `<div class="big">${v.hours}</div><p class="sub">hours of work not done by hand, at your minutes per task</p>`)}${box("", `<div class="big">${v.kept}</div><p class="sub">promises kept, each with its proof</p>`)}</div>` +
    v.lines.map((l) => box(`${E(l.what)}: ${l.money != null ? money(l.money) : l.count}`, `<p class="sub">${E(l.how)} ${l.count} × ${v.rates[l.key]} minutes = ${l.hours} hours.</p>` +
      (l.items.length ? `<details><summary>The ${l.count}${l.count > l.items.length ? ` (first ${l.items.length})` : ""}</summary>${l.items.map((i) => row(E(i.about), `${E(at(i.at))} · ${E(i.ref)}`, i.money ? money(i.money) : "")).join("")}</details>` : '<p class="sub">None in this period.</p>'))).join("") +
    `<div class="cols"><div class="stack">${box("Your minutes per task", Object.keys(v.rates).map((k) => field("r-" + k, `Minutes for ${v.what[k]}`, { value: v.rates[k] })).join("") + `<div class="acts">${btn("Save", ["rates"], "p")}</div>`)}</div><div class="stack">${box("Not counted", `<ul>${v.not_counted.map((x) => `<li>${E(x)}</li>`).join("")}</ul>`)}</div></div>`;
};
const SETUP = { people: ["setup_people", "The list is right"], records: ["setup_records", "Check"], ai: ["setup_ai", "Check"], search: ["setup_search", "Search"], live: ["setup_live", "Go live"] };
const setupExtra = (st, s) => st.key === "people" ? `<div class="scroll"><table><tr><th>Office</th><th>Clinicians</th></tr>${s.rules.offices.map((o) => `<tr><td>${E(o.office)}</td><td>${E(o.clinicians.map((c) => c.name).join(", "))}</td></tr>`).join("")}</table></div>` +
    field("csv", "Add clinicians, one per line: id, name, office, plans (separated by ;), new patients (yes or no)", { rows: 3 }) + `<div class="acts">${btn("Add them", ["addpeople"])}</div>`
  : st.key === "search" && st.found ? `<div class="scroll"><table><tr><th>Office</th><th>Plan</th><th>First time</th></tr>${st.found.map((f) => `<tr><td>${E(f.office)}</td><td>${E(f.plan)}</td><td>${E(day(f.date))} ${E(time(f.start))}, ${E(f.with)}</td></tr>`).join("")}</table></div>`
  : st.key === "live" ? s.rules.offices.map((o) => row(E(o.office), o.live ? "The AI front desk answers here." : "People answer here.", btn(o.live ? "Turn off" : "Turn on", ["do", "set_office", { office: o.office, live: !o.live }], o.live ? "" : "p"))).join("") : "";
const phoneBox = (ph) => `<details class="box"><summary>Texts and calls ${ph.ready ? tag("Connected", "ok") : tag("Optional")}</summary>
  <p class="sub">Patients text or call your number; the same AI front desk answers, with the same checks. You need an account with a phone provider that sends the common webhook format, and one number.</p>
  ${ph.ready ? `<p>Messages: <code>${E(ph.sms)}</code><br>Calls: <code>${E(ph.voice)}</code></p><p class="sub">At the provider, put the phone key in each address: <code>https://phone:KEY@…</code>. Make the key with <code>aiapp key create nine-oaks --name phone --role phone</code>.${ph.from_env ? " Set on the server; change it there." : ""}</p>` : ""}
  ${ph.from_env ? "" : field("ph-url", "This app’s address, as the provider sees it", { value: ph.url }) + field("ph-token", "The provider’s auth token (it signs each message; never shown again)") + `<div class="acts">${btn("Save", ["phone"], "p")}</div>`}</details>`;
const setupPage = () => {
  const s = S.d.setup;
  return head("Set up Nine Oaks", s.finished ? `Done, in ${s.minutes} minutes.` : `${s.minutes} minutes so far. Every check runs for real, against ${s.system === "stand-in" ? "the stand-in calendar" : s.system}.`) +
    phoneBox(s.phone) + s.steps.map((st, i) => box(`${i + 1}. ${E(st.title)} ${st.at ? (st.ok ? tag("Done", "ok") : tag("Didn’t work", "red")) : ""}`, `<p class="sub">${E(st.help)}</p>${st.said ? `<p>${E(st.said)}</p>` : ""}${setupExtra(st, s)}<div class="acts">${btn(st.at ? "Check again" : SETUP[st.key][1], ["check", SETUP[st.key][0]], st.ok ? "" : "p")}</div>`)).join("");
};

// --- the whole practice ---
const list = (l) => l.map((x) => row(`${E(x.title)}${x.about ? ": " + E(x.about) : ""} ${x.late ? tag("Late", "red") : x.stuck ? tag("Stuck", "amb") : ""}`, x.proof?.length ? `Proof: ${E(x.proof[0])}` : `${E(ROLE[x.owner] || x.owner)} has it. Due ${E(day(x.due))}.`)).join("");
const boss = {
  day: ["Daily page", () => {
    const d = S.d, won = d.recovered.reduce((n, c) => n + c.paid, 0), bad = d.open.filter((l) => l.late || l.stuck);
    return head("The day so far", "Seven offices. Everything promised, and what became of it.") + `<div class="figs">${box("", `<div class="big">${d.kept.length}</div><p>promises kept today, with proof</p>`, "leaf")}${box("", `<div class="big">${d.open.length}</div><p class="sub">open, ${bad.length} late or stuck</p>`)}${box("", `<div class="big">${money(won)}</div><p class="sub">recovered from refusals. ${money(d.asked_again)} more asked for, ${money(d.refused)} still refused</p>`)}</div>
    <div class="cols"><div class="stack">${d.rule ? box("Needs you", row(E(d.rule.about), `Asked by ${E(d.rule.by)}. It stops this refusal for new claims.`, btn("Approve", ["do", "decide_rule", { approve: true }], "p") + btn("Not now", ["do", "decide_rule", { approve: false }]))) : ""}${bad.length ? box("Late or stuck", list(bad)) : ""}${box("Kept today", list(d.kept) || "<p>None yet today.</p>")}</div><div class="stack">${box("How it’s counted", '<p class="sub">A promise counts only when its proof is here. Money counts as recovered when it’s paid, not when it’s asked for.</p>')}${d.recovered.length ? box("Recovered", d.recovered.map((c) => row(E(c.name), E(c.title), money(c.paid))).join("")) : ""}</div></div>`;
  }, () => (S.d.rule ? 1 : 0)],
  offices: ["Offices", () => head("Seven offices", "Visits made through this system. Others are in the records system’s own calendar.") + box("", `<table><tr><th>Office</th><th>Clinicians</th><th>Visits</th></tr>${S.d.offices.map((o) => `<tr><td>${E(o.office)}</td><td>${o.clinicians}</td><td>${o.visits}</td></tr>`).join("")}</table>`)],
  ai: ["The AI’s choices", () => head("What was weighed, and why", "The last choices of a visit. Points: more is better. A day’s wait, a mile and a new doctor each cost some.") + (S.d.choices.map((c) => box("", `<div class="scroll"><table><tr><th></th><th>When and where</th><th>Wait</th><th>Own doctor</th><th>Distance</th><th>Points</th></tr>${c.options.map((o, i) => `<tr><td>${i + 1 === c.taken ? tag("Chosen", "ok") : ""}</td><td>${E(day(o.date))}, ${E(o.office)}, ${E(o.name)}</td><td>${o.parts.wait}</td><td>${o.parts["own doctor"]}</td><td>${o.parts.distance}</td><td><b>${o.points}</b></td></tr>`).join("")}</table></div>`)).join("") || box("", "<p>None yet.</p>"))],
  value: ["Value", valuePage],
  rules: ["Rules", () => head("The practice’s rules", "Who takes which plans and new patients, and which offices the AI front desk answers for. They count from the next patient on.") + plansBox(S.d.setup.rules) + rulesFor(S.d.setup.rules) + ruleLog(S.d.setup.rules)],
  setup: ["Setup", setupPage, () => (S.d.setup.finished ? 0 : S.d.setup.steps.filter((s) => !s.ok).length)],
  promises,
};
// --- the records clerk: faxes and mail ---
const IMG = {};
const KINDW = { lab: "Lab results", letter: "Specialist’s letter", approval: "Insurer’s approval", records: "Request for records", refill: "Refill request", discharge: "Hospital discharge", cover: "Cover sheet", junk: "Not about a patient", other: "Document" };
const pageImg = (p, n) => `<figure class="fax"><div class="pg"><img data-img="${E(p.fax + "/" + n)}" alt="Page ${n + 1} of the fax from ${E(p.from)}">${n === p.pages[0] ? (p.marks || []).map((m) => `<span class="mark" title="${E(m.label)}" style="left:${m.box[0] * 100}%;top:${m.box[1] * 100}%;width:${(m.box[2] - m.box[0]) * 100}%;height:${(m.box[3] - m.box[1]) * 100}%"></span>`).join("") : ""}</div><figcaption>Page ${n + 1}</figcaption></figure>`;
const readAs = (p) => p.read_as ? `<dl class="read"><dt>Name</dt><dd>${E(p.read_as.name)}</dd><dt>Birthday</dt><dd>${E(p.read_as.born)}</dd><dt>Member number</dt><dd>${E(p.read_as.member || "none on the page")}</dd></dl>` : "";
const pick = (c) => row(`${E(c.name)} ${c.id ? "" : tag("as written")}`, c.id ? `Born ${E(c.born)}, ${E(c.member)}, ${E(c.home)}` : `Born ${E(c.born)}`, c.id ? btn("It’s this patient", ["do", "file_as", { paper: S.q.paper, patient: c.id }], "p") : "");
const desk2 = {
  unsure: ["Needs you", () => {
    const d = S.d, p = d.unsure.find((x) => x.id === S.q.paper);
    const top = head("Faxes and mail", `${d.counts.pages} pages today. ${d.counts.by_ai} filed by the AI, ${d.counts.unsure} waiting for you, ${d.counts.aside} set aside.${d.reading ? ` ${d.reading} still being read.` : ""}`);
    if (!p) return top + box("Not sure whose", d.unsure.map((x) => row(`${E(KINDW[x.kind] || x.kind)} from ${E(x.from || "an unknown sender")} ${x.flags?.length ? tag("Hidden instruction", "red") : ""}`, `The AI didn’t file it: ${E(x.why)}.`, btn("Open", ["paper", x.id], "p"))).join("") || "<p>Nothing is waiting. Every page today found its patient, or was set aside.</p>");
    return head(`${KINDW[p.kind] || p.kind} from ${p.from || "an unknown sender"}`, `Not filed: ${p.why}.`) + `<div class="cols"><div class="stack">${p.pages.map((n) => pageImg(p, n)).join("")}</div><div class="stack">
      ${box(`What the AI read ${ai}`, `<p>${E(p.about)}</p>${readAs(p)}${(p.flags || []).map((f) => `<p class="warnline">${E(f)}</p>`).join("")}${p.undone ? `<p class="sub">The AI had filed it as: ${E(p.undone)}.</p>` : ""}`)}
      ${p.candidates?.length ? box("Who it might be", p.candidates.map(pick).join("") + '<p class="sub">Compare the page with each. If you can’t tell either, call the sender.</p>') : ""}
      ${box("Someone else", `${field("q", "Search the register: name or birthday")}${btn("Search", ["search"])}${(S.hits || []).map(pick).join("")}`)}
      ${box("", `<div class="acts">${btn("Not our patient", ["do", "file_as", { paper: p.id, aside: "not-ours" }])}${btn("Not about a patient", ["do", "file_as", { paper: p.id, aside: "no-patient" }])}${btn("Back to the list", ["paper", ""])}</div>`)}</div></div>`;
  }, () => S.d.counts?.unsure],
  filed: ["Filed today", () => head("Filed today", "Each with the reason it’s that patient’s. Undo puts it back in your list.") +
    box("", S.d.filed.map((x) => row(`${E(x.name)}: ${E(KINDW[x.kind] || x.kind)} ${x.by === "AI" ? ai : tag(x.by)} ${x.flags?.length ? tag("Hidden instruction ignored", "amb") : ""}`, `${E(x.from)}. ${E(x.about)} Why: ${E(x.how)}.`, x.by === "AI" ? btn("Undo", ["do", "undo_filing", { paper: x.id }]) : "")).join("") || "<p>Nothing yet today.</p>") +
    (S.d.aside.length ? box("Set aside", S.d.aside.map((x) => row(`${E(KINDW[x.kind] || x.kind)} from ${E(x.from)}`, E(x.how), x.by === "AI" ? btn("Undo", ["do", "undo_filing", { paper: x.id }]) : "")).join("")) : "")],
  promises,
};
async function images() { // pages need the key, so they are fetched, not linked
  for (const im of document.querySelectorAll("img[data-img]")) {
    const k = im.dataset.img;
    if (!IMG[k]) {
      const [fax, n] = k.split("/");
      IMG[k] = fetch(new URL(`./page?fax=${fax}&n=${n}`, location.href), { headers: { Authorization: "Bearer " + S.key } }).then((r) => (r.ok ? r.blob() : null)).then((b) => b && URL.createObjectURL(b));
    }
    IMG[k].then((u) => { if (u) im.src = u; });
  }
}
// --- the care team ---
const nurse = {
  now: ["Calls now", () => head("Calls to make now", "Warning words stop the AI before any model reads them. People just home from hospital are called within two working days.") +
    box("Warning signs", S.d.calls.map((l) => row(`${E(l.about)} ${l.late ? tag("Late", "red") : ""}`, E(l.next?.text || l.title), btn("I called", ["prove", l.id, "called"], "p"))).join("") || "<p>Nobody needs a call now.</p>") +
    box("Home from hospital", S.d.after.map((l) => row(`${E(l.about)}`, `From ${E(l.paper.from || "the hospital")}`) + field("home" + l.key, "What the patient said", { rows: 2 }) + btn("Called", ["home", l.key], "p")).join("") || "<p>Nobody is waiting for a call.</p>"),
    () => S.d.calls.length + S.d.after.length],
  refills: ["Refills", () => head("Pharmacies waiting", "Each request was read from a fax and filed by name, birthday and member number. Your answer goes back to the pharmacy.") +
    (S.d.refills.map((l) => box(E(l.about), `<p class="sub">From ${E(l.paper.from || "")}</p>${field("rf" + l.key, "Note to the pharmacy (needed to say no)", {})}<div class="acts">${btn("Approve", ["refill", l.key, true], "p")}${btn("Don’t refill", ["refill", l.key, false])}</div>`)).join("") || box("", "<p>No pharmacy is waiting.</p>")), () => S.d.refills.length],
  reviews: ["Doctors’ reviews", () => head("Outside results the doctors review", "You can see them; a doctor signs each one.") + box("", S.d.reviews.map((l) => row(E(l.about), E(l.next?.text || l.title))).join("") || "<p>None waiting.</p>")],
  queue: desk.queue,
  promises,
};

// --- the referral desk ---
const refs = {
  list: ["Referrals", () => head(`Referrals to ${S.d.to}`, "Longest waiting first. A private link shows the specialist this referral only, for 7 days, with no account to make.") +
    (S.d.referrals.map((r) => box(`${E(r.name)}, ${E(r.number || "")} ${r.late ? tag("Late", "red") : ""}`, `<p>${E(r.why || "")}</p><p class="sub">Waiting ${r.waiting} day${r.waiting === 1 ? "" : "s"}. ${E({ sent: "No dates yet.", offered: "Dates offered to the patient.", dated: "Booked: " + (r.date || ""), letter: "Letter here." }[r.status] || r.status)}${r.specialist ? ` The specialist ${r.specialist.answer === "accept" ? "accepted" : "can’t take the patient"}.` : ""}</p>` +
      (r.share ? `<p>Shared until ${E(r.share.until)} by ${E(r.share.by)}: <a href="${E(r.share.url)}" target="_blank" rel="noopener">the specialist’s link</a></p>` : "") +
      `<div class="acts">${btn("Ask again now", ["do", "chase_now", { order: r.order }])}${r.share ? btn("End the link", ["do", "stop_sharing", { order: r.order }]) : btn("Share with the specialist", ["do", "share_referral", { order: r.order }], "p")}</div>`)).join("") || box("", "<p>No referral is open.</p>")), () => S.d.referrals.filter((r) => r.late).length],
  promises,
};

// --- an office ---
const office = {
  day: ["Today", () => head(`${S.d.office} today`, "Who is booked with whom, how full the week is, and promises running late for this office’s patients.") +
    `<div class="cols"><div class="stack">${S.d.clinicians.map((c) => box(E(c.name), c.today.map((v) => row(`${E(time(v.start))} ${E(v.name)}`, E(v.status))).join("") || "<p class=\"sub\">Nobody booked through this system today.</p>")).join("")}</div><div class="stack">` +
    box("The week", S.d.week.map((w) => row(E(day(w.date)), `${w.taken} of ${w.of} times taken`, `<meter min="0" max="${w.of}" value="${w.taken}"></meter>`)).join("") || "<p>The records system isn’t answering.</p>") +
    box("Running late", S.d.late.map((l) => row(`${E(l.about)} ${tag(l.stuck ? "Stuck" : "Late", "red")}`, `${E(l.title)}. ${E(ROLE[l.owner] || l.owner)} has it.`)).join("") || "<p>Nothing is late.</p>") + `</div></div>`, () => S.d.late.length],
  rules: ["Rules", () => head(`${S.d.office}’s rules`, "Who takes which plans and new patients here, and whether the AI front desk answers. Practice-wide plans are the manager’s.") + rulesFor(S.d.rules, S.d.office) + ruleLog(S.d.rules)],
  promises,
};

// --- oversight ---
const watch = {
  agents: ["AI agents", () => head("The AI agents", "What each may do, what it did, and a switch to pause it. While one is paused, people do its work.") +
    S.d.agents.map((a) => box(`${E({ "front-desk": "The front desk AI", "fax-reader": "The fax reader", "letter-reader": "The letter reader" }[a.id] || a.id)} ${a.frozen ? tag("Paused", "red") : tag("Working", "ok")}`, `<p>${E(a.about)}</p>${a.frozen ? `<p>Paused by ${E(a.frozen.by)}: “${E(a.frozen.why)}”</p>${btn("Start it again", ["do", "unfreeze", { agent: a.id }], "p")}` : `${field("fz" + a.id, "Why pause it (everyone it stops sees this)", {})}${btn("Pause it now", ["freeze", a.id])}`}`)).join("") +
    box("What the safeguards did", Object.entries(S.d.counts).map(([k, v]) => row(`<b>${v}</b> ${E(k)}`, "")).join("") + S.d.caught.map((c) => `<p class="sub">Ignored a hidden instruction in a paper from ${E(c.from || "an unknown sender")}.</p>`).join(""))],
  log: ["Who looked", () => head("Who looked at whose information", "Each time, with the reason. The server’s audit log keeps the same, signed.") + box("", S.d.seen.map((x) => row(`${E(x.who)} ${tag(ROLE[x.role] || x.role)}`, `${E(x.what)} · ${E(x.subject)} · ${E(x.why)} · ${E(new Date(x.at).toLocaleString())}`)).join("") || "<p>Nothing yet.</p>")],
};

const R = { patient: ["My care", Object.fromEntries([["home", "Next step"], ["book", "Book"], ["msg", "Messages"], ["path", "My journey"], ["bills", "Bills"], ["results", "Results"]].map(([k, n]) => [k, [n, phone(P[k])]]))], "front-desk": ["Today", desk], nurse: ["Care team", nurse], doctor: ["My day", doc], biller: ["Claims", bill], manager: ["The practice", boss], referrals: ["Referrals", refs], records: ["Inbox", desk2], office: ["My office", office], compliance: ["Oversight", watch] };

// --- draw, keeping what someone is typing ---
function draw(focus) {
  if (!S.me) { $("#app").innerHTML = `<form class="sign box" id="sign"><h1>Nine Oaks Family Medicine</h1><p class="sub">Your role opens your own workspace. The practice and its people are made up.</p><label for="key">Your key</label><input id="key" type="password" autocomplete="off"><button class="btn p">Sign in</button>${window.aiappTry?.people?.length ? `<p class="sub">Or choose a person under <b>Try as</b>, bottom right. No key is needed on this machine.</p>` : ""}<p role="alert">${E(S.error)}</p></form>`; return; }
  const [name, tabs] = R[S.me.role], was = document.activeElement, id = was?.dataset?.f, sel = id && [was.selectionStart, was.selectionEnd], x = $("nav")?.scrollLeft;
  if (!tabs[S.tab]) S.tab = Object.keys(tabs)[0];
  const tr = S.me.role === "patient" ? L : (v) => v;
  document.documentElement.lang = lang();
  $("#app").innerHTML = `<div class="app"><nav aria-label="${E(tr(name))}"><div class="me"><strong>${E(tr(name))}</strong><span>${E(S.me.name)}</span></div>${Object.entries(tabs).map(([k, t]) => { const n = t[2]?.(); return `<button data-a='["tab","${k}"]' ${k === S.tab ? 'aria-current="page"' : ""}>${E(tr(t[0]))}${n ? `<i>${n}</i>` : ""}</button>`; }).join("")}<button class="out" data-a='["out"]'>${S.es && S.me.role === "patient" ? "Salir" : "Sign out"}</button></nav><main id="main" tabindex="-1">${S.d.offline ? box("", "<b>The records system isn’t answering.</b><p>New bookings are held, and written when it’s back. If someone else took the time, the patient is told.</p>", "warn") : ""}${tabs[S.tab][1]()}</main></div>`;
  if (x) $("nav").scrollLeft = x;
  const again = id && document.querySelector(`[data-f="${CSS.escape(id)}"]`);
  if (again) { again.focus({ preventScroll: true }); try { again.setSelectionRange(...sel); } catch { /* not a text field */ } }
  else if (focus) $("#main").focus({ preventScroll: true });
  images();
}
let timer;
const toast = (t) => { clearTimeout(timer); $("#toast").textContent = t; timer = setTimeout(() => ($("#toast").textContent = ""), 6000); };

// --- the server ---
async function api(path, body) {
  const r = await fetch(new URL("." + path, location.href), { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + S.key, "Content-Type": "application/json" }, body: body && JSON.stringify(body), signal: stop?.signal });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error && !/_/.test(j.error) ? j.error : "That didn’t work. Try again."), { status: r.status });
  return j;
}
async function load() {
  const q = new URLSearchParams(Object.entries(S.q).filter(([k, v]) => v && k !== "claim" && k !== "paper"));
  S.d = await api("/view" + (q.size ? "?" + q : ""));
}
async function follow() { // what others do shows up here within two seconds
  const mine = stop;
  while (!mine.signal.aborted) {
    try { const r = (await api("/rev")).rev; if (r !== rev) { rev = r; await load(); draw(); } } catch (e) { if (mine.signal.aborted) return; }
    await new Promise((ok) => setTimeout(ok, document.hidden ? 9000 : 1800));
  }
}
async function enter() {
  stop?.abort(); stop = new AbortController();
  S.me = null; S.error = "";
  try {
    const me = await api("/me");
    sessionStorage.setItem("nine-key", S.key);
    S.q = { patient: me.role === "front-desk" || me.role === "nurse" ? "rosa" : "" };
    await load();
    S.es = S.d.lang === "es"; S.me = me;
    client = new AIAppClient({ app: APP, baseUrl: location.origin, apiKey: S.key });
    if (me.role !== "patient") client.loops.watch(({ loops }) => { S.loops = loops; draw(); }, { signal: stop.signal }).catch(() => {});
    follow();
  } catch (e) { S.key = ""; sessionStorage.removeItem("nine-key"); S.error = e.status === 401 || e.status === 403 ? "That key doesn’t open anything here." : e.message; }
  draw(true);
}

const take = (id) => { const v = (S.draft[id] ?? $(`[data-f="${CSS.escape(id)}"]`)?.value ?? "").trim(); return v; };
const did = async (act, b = {}, ok = "") => { const r = await api("/do", { do: act, ...b }); await load(); if (ok) toast(ok); return r; };
const A = {
  tab: (t) => { S.tab = t; scrollTo(0, 0); }, lang: () => { S.es = !S.es; }, opt: (i) => { S.opt = i; },
  out: () => { stop.abort(); S.key = ""; S.me = null; S.loops = []; S.draft = {}; S.options = null; sessionStorage.removeItem("nine-key"); },
  patient: async (id, tab) => { S.q.patient = id; if (tab) S.tab = tab; await load(); }, office: async (o) => { S.q.office = o; await load(); }, date: async (d) => { S.q.date = d; await load(); },
  claim: async (id) => { S.q.claim = id; S.q.patient = S.d.claims.find((c) => c.id === id).patient; S.tab = "claim"; await load(); },
  do: async (act, b) => { await did(act, b, lang() === "es" ? "Listo." : "Done."); if (act === "file_as") { S.q.paper = ""; S.hits = null; } },
  period: async (k) => { S.q.period = k; await load(); },
  phone: async () => { const r = await did("set_phone", { url: take("ph-url"), token: take("ph-token") }); S.draft["ph-token"] = ""; toast(r.said); },
  check: async (act) => { const r = await did(act); toast(r.said); },
  addpeople: async () => { const r = await did("add_clinicians", { text: take("csv") }); S.draft.csv = ""; toast(r.said); },
  rates: async () => { await did("set_rates", { rates: Object.fromEntries(Object.keys(S.d.value.rates).map((k) => [k, take("r-" + k)])) }, "Saved. Every hour follows your numbers."); },
  paper: (id) => { S.q.paper = id; S.hits = null; scrollTo(0, 0); },
  search: async () => { S.hits = (await api("/do", { do: "find_patient", q: take("q") })).patients; },
  find: async (soon) => { S.options = (await api("/do", { do: "find_times", soon })).options; S.opt = 0; },
  book: async () => { const r = await did("book", { option: S.opt + 1, reason: take("reason") }); S.options = null; S.draft.reason = ""; S.tab = "home"; toast(r.tell); },
  write: async () => { const text = take("text"); if (!text) return; S.draft.text = ""; S.d.talk.push({ who: "patient", text }); draw(); await did("write", { text }); },
  insurance: async (who) => { await did("insurance", { patient: who, insurer: take("ins" + who), member: take("mem" + who) }, S.es ? "Su seguro está al día." : "The insurer confirmed it. Saved in the records system."); },
  reply: async (id) => { await did("reply", { patient: id, text: take("reply" + id) }); S.draft["reply" + id] = ""; },
  finish: async (v) => { await did("finish_visit", { visit: v, orders: ["monitor", "blood", "referral"].filter((k) => S.draft["o-" + k]), note: take("visitnote") }, "Signed. Each order now has someone who owns it."); S.draft = {}; },
  blood: async (o) => { await did("blood_result", { order: o, text: take("blood") }, "Released."); S.draft.blood = ""; },
  tell: async (id) => { await did("tell_patient", { paper: id, text: take("note" + id), followup: S.draft["fu" + id] !== false }, "Released. The patient sees it now."); },
  refill: async (paper, yes) => { await did("answer_refill", { paper, approve: yes, note: take("rf" + paper) }, "The answer goes back to the pharmacy."); },
  home: async (paper) => { await did("called_home", { paper, note: take("home" + paper) }, "Kept with the call."); },
  freeze: async (agent) => { await did("freeze", { agent, why: take("fz" + agent) }, "Paused. People do its work now."); },
  work: async (id, step) => { await did("work", { claim: id, step, text: take((step === "write-off" ? "w-off" : "w") + id) }, step === "bill-patient" ? "The bill goes to the patient." : "Done. The promise stays open until it’s settled."); S.tab = "work"; },
  answer: async (id) => { await did("answer_insurer", { claim: id, text: take("ins" + id) }, "Your letter is with the biller."); },
  appeal: async (id) => { await did("appeal", { claim: id, text: take("ap" + id) }, "Appeal sent. The promise stays open until it’s paid."); S.tab = "work"; },
  say: async (id, re) => { const t = take("l" + id); if (!t) return; await client.loops.say(id, t, re ? { re } : S.draft["t" + id] ? { to: S.draft["t" + id] } : {}); S.draft["l" + id] = ""; },
  hand: (id, to) => client.loops.hand(id, to), take: (id) => client.loops.take(id), prove: (id, p) => client.loops.prove(id, p, "called by " + S.me.name),
};
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a]");
  if (!b || S.busy) return;
  const [n, ...a] = JSON.parse(b.dataset.a), move = n === "tab";
  S.busy = !["tab", "opt", "lang"].includes(n);
  try { const p = A[n](...a); if (S.busy && n !== "write") draw(); await p; } catch (err) { if (err.name !== "AbortError") toast(err.message); } finally { S.busy = false; draw(move); if (S.me && !move) [...document.querySelectorAll("[data-a]")].find((x) => x.dataset.a === b.dataset.a)?.focus({ preventScroll: true }); }
});
for (const ev of ["input", "change"]) document.addEventListener(ev, (e) => { const f = e.target.dataset?.f; if (f) S.draft[f] = e.target.type === "checkbox" ? e.target.checked : e.target.value; });
document.addEventListener("submit", (e) => { e.preventDefault(); if (e.target.id === "sign") { S.key = $("#key").value.trim(); if (S.key) enter(); } });
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && e.target.dataset?.f === "text") { e.preventDefault(); document.querySelector("[data-a='[&quot;write&quot;]'], [data-a='[\"write\"]']")?.click(); } });
// Try as (ADR 0141): a person chosen in the picker signs in with try:NAME in place of a key.
document.addEventListener("aiapp-try", (e) => { if (e.detail.key && e.detail.key !== S.key) { S.key = e.detail.key; enter(); } });
document.addEventListener("aiapp-try-ready", () => { if (!S.me) draw(); });
if (S.key) enter(); else draw();
