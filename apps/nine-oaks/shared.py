"""The referral, shared with the specialist by a private link: no account to make.

The link is signed by the server for one referral, and for GET only, for 7 days at
most (app.links). It shows what the specialist needs to see the patient, and
nothing else of the record. The referral desk can end it at any time."""
import datetime
import html

from aiapp import Response, app

import care
import practice
import roster
from care import No, T, event, get, ms

E = html.escape


async def page(req, m) -> Response:
    q, link = req.query, bool(req.principal.claims.get("aiapp_link"))
    o = await get("orders", q.get("ref") or "", "referral")
    share = o.get("share") or {}
    if o.get("kind") != "referral" or not share or share.get("id") != q.get("s"):
        raise No(403, "this link has ended. Please call Nine Oaks Family Medicine at 312-555-0100.")
    who = "the specialist, by the shared link" if link else m["name"]
    answer = q.get("do")
    if answer in ("accept", "decline") and link and not o.get("specialist"):
        o = await care.change("orders", o, specialist={"answer": answer, "at": ms()})
        loop = await app.loops.get(("referral", o["id"]))
        said = f"{practice.SPECIALIST['name']} {'accepted the referral' if answer == 'accept' else 'cannot take this patient'}, by the shared link."
        if loop and loop["status"] == "open":
            await app.loops.note(loop, said)
            if answer == "decline":
                await app.loops.next(loop, "Find another specialist")
        await event(o["patient"], "clinical", said)
    await care.opened(m | {"name": who}, "referral.shared", o["patient"], "the specialist sees the referral")
    p = await T("patients").get(o["patient"])
    p = p.data if p else roster.REGISTER.get(o["patient"], {})
    visit = (await T("visits").get(o.get("visit") or "-"))
    visit = visit.data if visit else {}
    others = [x for x in await care.rows("orders", {"patient": o["patient"]}) if x["id"] != o["id"]]
    left = max(60, int(datetime.datetime.fromisoformat(share["until"] + "T23:59:00").replace(tzinfo=practice.TZ).timestamp() - practice.now().timestamp()))
    buttons = ""
    if link and not o.get("specialist"):
        yes = await app.links.url("/shared", query={"ref": o["id"], "s": share["id"], "do": "accept"}, expires=min(left, 7 * 86400))
        no = await app.links.url("/shared", query={"ref": o["id"], "s": share["id"], "do": "decline"}, expires=min(left, 7 * 86400))
        buttons = f'<p><a class="btn p" href="{E(yes)}">We accept this referral</a> <a class="btn" href="{E(no)}">We can’t take this patient</a></p>'
    elif o.get("specialist"):
        buttons = f"<p><b>{'You accepted this referral.' if o['specialist']['answer'] == 'accept' else 'You said you can’t take this patient. Thank you for telling us.'}</b></p>"
    state = {"sent": "Waiting for your dates.", "offered": "You offered dates; the patient is choosing.", "dated": f"Booked with you: {E(o.get('date') or '')}.",
             "letter": "Your letter arrived. Thank you."}.get(o["status"], E(o["status"]))
    body = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>Referral {E(o.get('number') or '')}</title>
<style>body{{font:16px/1.5 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1b1b1b}}h1{{font-size:1.5rem}}section{{border:1px solid #d5ddd8;border-radius:10px;padding:1rem 1.2rem;margin:1rem 0}}
dt{{color:#5a6b61}}dd{{margin:0 0 .5rem}}.btn{{display:inline-block;padding:.6rem 1rem;border-radius:8px;border:1px solid #1e4d3a;color:#1e4d3a;text-decoration:none;margin-right:.5rem}}.btn.p{{background:#1e4d3a;color:#fff}}
.sub{{color:#5a6b61;font-size:.9rem}}</style></head><body>
<p class="sub">Nine Oaks Family Medicine · shared with {E(practice.SPECIALIST['name'])} until {E(share['until'])} · made up for a demonstration</p>
<h1>Referral {E(o.get('number') or '')}: {E(o['name'])}</h1>
<section><dl><dt>Born</dt><dd>{E(p.get('born', ''))}</dd><dt>Speaks</dt><dd>{'Spanish' if p.get('lang') == 'es' else 'English'}</dd>
<dt>Insurance</dt><dd>{E(p.get('insurer', ''))}, member {E(p.get('member', ''))}</dd>
<dt>Why we refer</dt><dd>{E(o.get('why') or visit.get('reason') or 'See the note')}</dd>
<dt>The doctor's note</dt><dd>{E(visit.get('note') or '—')}</dd>
<dt>Also ordered</dt><dd>{E(', '.join(f"{x['kind']} ({x['status']})" for x in others) or 'Nothing else')}</dd></dl></section>
<section><p><b>Where it stands:</b> {state}</p>{buttons}
<p>Please fax your letter to <b>312-555-0100</b> with the referral number <b>{E(o.get('number') or '')}</b>, the patient's name and birthday. It is filed only when all three agree.</p></section>
<p class="sub">This page shows this referral only. The link ends on {E(share['until'])}, or sooner if we end it. Questions: 312-555-0100.</p>
</body></html>"""
    return Response(body.encode(), content_type="text/html; charset=utf-8", headers={"Cache-Control": "no-store"})
