"""Texts and calls: the same AI front desk, with the same checks, by SMS and by voice.

Works with any phone provider that sends the common webhook format (Twilio's, which several
others accept too): a form POST with From, Body or SpeechResult, signed in X-Twilio-Signature.
Nothing here needs an account until a practice connects its own number:

  1. Create a key for the provider:  aiapp key create nine-oaks --name phone --role phone
  2. Set, where the server runs:      NINE_OAKS_PHONE_TOKEN  the provider's auth token (it signs each request)
                                      NINE_OAKS_PHONE_URL    this app's address as the provider sees it,
                                                             e.g. https://clinic.example.org/apps/nine-oaks
                                      (or enter both on the manager's Setup page; the environment wins)
  3. At the provider, for the number: messages -> https://phone:KEY@.../phone/sms
                                      calls    -> https://phone:KEY@.../phone/voice

A request must carry the key (the server checks it) and the provider's signature (checked here).
Caller ID can be faked, so the phone desk does what the message desk does and no more: it books
and moves visits, takes new insurance after the insurer confirms it, and passes the rest to a
person. Warning words stop it before any model, as on the web.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import urllib.parse
from xml.sax.saxutils import escape

from aiapp import Response, app

import care
import front_desk
import practice
from care import No, action, event, say, touch, tr

LANG = {"en": "en-US", "es": "es-US"}


async def config() -> dict:
    """The environment first; else what the manager entered on the Setup page."""
    saved = json.loads(await app.kv.get("phone/config") or "{}")
    return {"token": os.environ.get("NINE_OAKS_PHONE_TOKEN") or saved.get("token", ""),
            "url": (os.environ.get("NINE_OAKS_PHONE_URL") or saved.get("url", "")).rstrip("/"), "from_env": bool(os.environ.get("NINE_OAKS_PHONE_TOKEN"))}


async def status() -> dict:
    """For the Setup page: never the token itself."""
    c = await config()
    return {"ready": bool(c["token"] and c["url"]), "url": c["url"], "from_env": c["from_env"],
            "sms": c["url"] + "/phone/sms" if c["url"] else "", "voice": c["url"] + "/phone/voice" if c["url"] else ""}


@action("manager")
async def set_phone(me, b):
    """The provider's auth token and this app's public address. The environment, if set, wins."""
    url, token = str(b.get("url") or "").strip().rstrip("/"), str(b.get("token") or "").strip()
    if not re.fullmatch(r"https://[^\s/@]+(/[^\s@]*)?", url):
        raise No(400, "the address should start with https:// and have no name or password in it")
    if len(token) < 16:
        raise No(400, "the auth token looks too short; copy it from the provider's console")
    await app.kv.put("phone/config", json.dumps({"url": url, "token": token}))
    await app.audit.record("phone.config", "phone", details={"by": me["name"], "url": url})
    await touch()
    return {"ok": True, "said": "Saved. Point the provider at the two addresses shown."}


def form(req) -> dict:
    return dict(urllib.parse.parse_qsl(req.body.decode("utf-8", "replace"), keep_blank_values=True))


def signature(token: str, url: str, fields: dict) -> str:
    """The provider's signature: HMAC-SHA1 over the URL and every field, sorted by name."""
    data = url + "".join(k + v for k, v in sorted(fields.items()))
    return base64.b64encode(hmac.new(token.encode(), data.encode(), hashlib.sha1).digest()).decode()


def digits(number: str) -> str:
    d = re.sub(r"\D", "", number or "")
    return d[-10:]


def caller(number: str):
    """The patient whose phone this is, or None. Only numbers on file count."""
    d = digits(number)
    return next((id for id, p in practice.PATIENTS.items() if d and digits(p.get("phone", "")) == d), None)


def xml(*parts) -> Response:
    return Response(body='<?xml version="1.0" encoding="UTF-8"?><Response>' + "".join(parts) + "</Response>", content_type="text/xml")


def spoken(text: str, lang: str) -> str:
    return f'<Say language="{LANG[lang]}">{escape(text)}</Say>'


async def checked(req, path: str):
    """The fields, if the request is the provider's; else the response that refuses it."""
    c, fields = await config(), form(req)
    if not c["token"] or not c["url"]:
        return None, Response({"error": "the phone isn't set up here: set NINE_OAKS_PHONE_TOKEN and NINE_OAKS_PHONE_URL"}, status=503)
    if not hmac.compare_digest(signature(c["token"], c["url"] + path, fields), req.headers.get("x-twilio-signature", "")):
        return None, Response({"error": "the provider's signature doesn't match"}, status=403)
    return fields, None


def reply_words(p, r) -> str:
    """What the patient hears or reads: the AI's words, then what code did, if the words left it out."""
    words = (r.get("answer") or "").strip()
    extra = [d for d in r.get("did") or [] if d not in words]
    if r.get("person") and not words:
        words = tr(p, "A person on our team will answer you.", "Una persona de nuestro equipo le responderá.")
    return " ".join([words] + extra).strip()


async def stranger(number: str, text: str, how: str) -> str:
    """A number not on file: nothing about anyone, and a person follows up."""
    d = digits(number) or "hidden"
    await app.loops.open("question", key=f"phone-{d}", about=f"A {how} from a number not on file (…{d[-4:]}): {text[:160]}", data={"phone": d})
    return "This is Nine Oaks Family Medicine. We don't have this number on file, so a person from our team will get back to you. If this is an emergency, call 911."


async def sms(req):
    fields, refused = await checked(req, "/phone/sms")
    if refused:
        return refused
    text = (fields.get("Body") or "").strip()[:1600]
    id = caller(fields.get("From", ""))
    if not id:
        return xml(f"<Message>{escape(await stranger(fields.get('From', ''), text, 'text'))}</Message>")
    if not text:
        return xml()
    p = await care.patient_of(id)
    await say(p["id"], "patient", text, via="text")
    r = await front_desk.answer(p, text)
    words = reply_words(p, r)
    return xml(f"<Message>{escape(words)}</Message>" if words else "")


async def voice(req):
    """One turn of a call. The first request has no speech: greet and listen. Later ones carry it."""
    fields, refused = await checked(req, "/phone/voice")
    if refused:
        return refused
    id = caller(fields.get("From", ""))
    heard = (fields.get("SpeechResult") or "").strip()[:1200]
    if not id:
        return xml(spoken(await stranger(fields.get("From", ""), heard or "(a call)", "call"), "en"), "<Hangup/>")
    p = await care.patient_of(id)
    lang = p["lang"]
    listen = lambda say_first: f'<Gather input="speech" action="voice" method="POST" language="{LANG[lang]}" speechTimeout="auto">{spoken(say_first, lang)}</Gather>'
    if not heard:
        await event(p["id"], "contact", "Called the practice. The AI front desk answered.", ai=True)
        first = p["name"].split()[0]
        return xml(listen(tr(p, f"Nine Oaks Family Medicine. Hello {first}, how can I help?", f"Nine Oaks Family Medicine. Hola {first}, ¿en qué le puedo ayudar?")),
                   spoken(tr(p, "We didn't hear you. Goodbye.", "No le escuchamos. Adiós."), lang))
    await say(p["id"], "patient", heard, via="call")
    r = await front_desk.answer(p, heard)
    words = reply_words(p, r)
    if r.get("warning") or r.get("person"):  # a person takes it from here
        return xml(spoken(words, lang), "<Hangup/>")
    return xml(listen(words + " " + tr(p, "Anything else?", "¿Algo más?")), spoken(tr(p, "Thank you. Goodbye.", "Gracias. Adiós."), lang))
