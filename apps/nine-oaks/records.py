"""The practice's records system: OpenEMR, or a small stand-in when OPENEMR_URL isn't set.

The stand-in behaves like OpenEMR where it matters: it accepts a double booking
and can't change an appointment. Everything that makes booking safe is in
booking.py, above both, so tests with the stand-in test the same code.

OpenEMR 8.0.0 needs care (tested 2026-12): it answers 200 to a write it
rejected, with the reasons in the body; it can't list or add insurance
companies through its API, so their ids are in OPENEMR_IDS.
"""
import asyncio
import datetime
import json
import os
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request

from aiapp import app

import practice


class RecordsDown(Exception):
    """The records system didn't answer, so we don't know whether a write happened."""


class RecordsRefused(Exception):
    """The records system answered, and said no."""


class StandIn:
    name = "stand-in"

    async def _up(self):
        if await app.kv.get("records-down"):
            raise RecordsDown("the records system isn't answering")

    async def appointments(self, first: str, last: str) -> list[dict]:
        await self._up()
        page = await app.table("emr_appointments").find({"book": "all"}, order_by="date", range={"gte": first, "lte": last}, limit=1000)
        out = [{"id": d.id, **d.data} for d in page.docs]
        while page.next:
            page = await app.table("emr_appointments").find({"book": "all"}, order_by="date", range={"gte": first, "lte": last}, limit=1000, after=page.next)
            out += [{"id": d.id, **d.data} for d in page.docs]
        return out

    async def create(self, patient: str, clinician: str, date: str, start: str, reason: str) -> str:
        await self._up()
        eid = str(await app.kv.incr("emr-next"))
        await app.table("emr_appointments").create(eid.zfill(9), {"book": "all", "patient": patient, "clinician": clinician, "date": date, "start": start,
                                                                  "end": practice.hhmm(practice.minutes(start) + practice.SLOT), "reason": reason})
        if await app.kv.get("records-lose-answer"):  # tests: written, but the answer is lost
            await app.kv.delete("records-lose-answer")
            raise RecordsDown("no answer")
        return eid.zfill(9)

    async def remove(self, patient: str, eid: str) -> None:
        await self._up()
        await app.table("emr_appointments").delete(eid)

    async def set_insurance(self, patient: str, insurer: str, member: str, since: str) -> None:
        await self._up()
        await app.kv.hset("emr-insurance", {patient: json.dumps({"insurer": insurer, "member": member, "since": since})})


class OpenEMR:
    """OpenEMR's standard REST API. OPENEMR_IDS is a JSON file made when the practice was set up:
    {"patients": {"rosa": {"pid", "uuid"}}, "clinicians": {"osei": "5"}, "offices": {"Riverside": "4"}, "insurers": {...}}."""
    name = "OpenEMR"

    def __init__(self):
        e = os.environ
        self.url, self.user, self.password = e["OPENEMR_URL"].rstrip("/"), e["OPENEMR_USER"], e["OPENEMR_PASSWORD"]
        self.client, self.secret, self.scope = e["OPENEMR_CLIENT_ID"], e["OPENEMR_CLIENT_SECRET"], e["OPENEMR_SCOPE"]
        with open(e["OPENEMR_IDS"], encoding="utf-8") as f:
            self.ids = json.load(f)
        self.tls = ssl.create_default_context()
        if e.get("OPENEMR_TEST_CERTIFICATE") == "self-signed":  # a test server on a private network only
            self.tls.check_hostname, self.tls.verify_mode = False, ssl.CERT_NONE
        self.token, self.until = "", 0.0
        self.patients = {str(v["pid"]): k for k, v in self.ids["patients"].items()}
        self.clinicians = {str(v): k for k, v in self.ids["clinicians"].items()}

    def _http(self, method, path, body=None, form=False):
        data = None if body is None else (urllib.parse.urlencode(body) if form else json.dumps(body)).encode()
        h = {"Content-Type": "application/x-www-form-urlencoded" if form else "application/json"}
        if not form:
            h["Authorization"] = "Bearer " + self.token
        try:
            with urllib.request.urlopen(urllib.request.Request(self.url + path, data, h, method=method), context=self.tls, timeout=9) as r:
                return json.loads(r.read() or b"null")
        except urllib.error.HTTPError as e:
            if e.code == 401 and not form:
                self.until = 0
            if e.code >= 500:
                raise RecordsDown(f"OpenEMR answered {e.code}") from None
            raise RecordsRefused(f"OpenEMR answered {e.code}") from None
        except (OSError, ValueError) as e:  # no connection, a timeout, an answer cut short
            raise RecordsDown(f"OpenEMR isn't answering ({type(e).__name__})") from None

    def _call(self, method, path, body=None):
        if time.time() > self.until:
            t = self._http("POST", "/oauth2/default/token", {"grant_type": "password", "client_id": self.client, "client_secret": self.secret, "scope": self.scope,
                                                             "user_role": "users", "username": self.user, "password": self.password}, form=True)
            self.token, self.until = t["access_token"], time.time() + t.get("expires_in", 3600) - 90
        r = self._http(method, "/apis/default/api" + path, body)
        if isinstance(r, dict) and (r.get("validationErrors") or r.get("internalErrors")):  # it says 200 and means no
            raise RecordsRefused("OpenEMR refused the write: " + ", ".join(list(r.get("validationErrors") or {}) or ["internal error"]))
        return r

    async def _ask(self, method, path, body=None):
        return await asyncio.to_thread(self._call, method, path, body)

    async def appointments(self, first: str, last: str) -> list[dict]:
        r = await self._ask("GET", "/appointment")  # it has no filter by day
        rows = r if isinstance(r, list) else (r or {}).get("data") or []
        return [{"id": str(a["pc_eid"]), "patient": self.patients.get(str(a["pc_pid"]), "other:" + str(a["pc_pid"])), "clinician": self.clinicians.get(str(a["pc_aid"]), ""),
                 "date": a["pc_eventDate"], "start": a["pc_startTime"][:5], "end": a["pc_endTime"][:5]}
                for a in rows if first <= a["pc_eventDate"] <= last and a["pc_apptstatus"] not in ("x", "%")]

    async def create(self, patient, clinician, date, start, reason) -> str:
        office = self.ids["offices"][practice.CLINICIANS[clinician][1]]
        r = await self._ask("POST", f"/patient/{self.ids['patients'][patient]['pid']}/appointment", {
            "pc_catid": "5", "pc_title": "Office Visit", "pc_duration": str(practice.SLOT * 60), "pc_hometext": reason[:200] or "Visit", "pc_apptstatus": "-",
            "pc_eventDate": date, "pc_startTime": start, "pc_facility": office, "pc_billing_location": office, "pc_aid": self.ids["clinicians"][clinician]})
        eid = (r or {}).get("id") or ((r or {}).get("data") or {}).get("id")
        if not eid:
            raise RecordsDown("OpenEMR didn't say which appointment it made")
        return str(eid)

    async def remove(self, patient, eid) -> None:
        await self._ask("DELETE", f"/patient/{self.ids['patients'][patient]['pid']}/appointment/{eid}")

    async def set_insurance(self, patient, insurer, member, since) -> None:
        p, who = practice.PATIENTS[patient], self.ids["patients"][patient]["uuid"]
        first, last = p["name"].split(" ", 1)
        old = ((await self._ask("GET", f"/patient/{who}/insurance")) or {}).get("data") or []
        body = {"type": "primary", "provider": str(self.ids["insurers"][insurer]), "plan_name": insurer, "policy_number": member, "subscriber_fname": first, "subscriber_lname": last,
                "subscriber_relationship": "self", "subscriber_DOB": p["born"], "subscriber_street": p["street"], "subscriber_postal_code": "60601", "subscriber_city": "Chicago",
                "subscriber_state": "IL", "subscriber_sex": p["sex"], "accept_assignment": "TRUE", "date": since, "date_end": ""}
        for o in old:
            if o.get("policy_number") == member:
                return
        for o in old:  # end the old plan, don't overwrite it: earlier visits are billed to it
            if o.get("type") == "primary" and (o.get("date_end") or "0000-00-00")[:10] == "0000-00-00":
                ended = (datetime.date.fromisoformat(since) - datetime.timedelta(days=1)).isoformat()
                keep = {k: o.get(k) or body.get(k) for k in body}
                await self._ask("PUT", f"/patient/{who}/insurance/{o['uuid']}", {**keep, "uuid": o["uuid"], "date": str(o["date"])[:10], "date_end": ended})
        await self._ask("POST", f"/patient/{who}/insurance", body)


_system = None


def system():
    global _system
    if _system is None:
        _system = OpenEMR() if os.environ.get("OPENEMR_URL") else StandIn()
    return _system
