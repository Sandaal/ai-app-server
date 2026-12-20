"""Puts the made-up practice into a TEST OpenEMR, and writes the ids the app needs.

    python setup_openemr.py register > client.env     # then enable the client in OpenEMR's Admin
    python setup_openemr.py fill openemr-ids.json --insurer "Lakeland PPO=1" --insurer "Prairie Choice HMO=2"

Uses the same OPENEMR_ variables as records.py. OpenEMR 8.0.0 can't list or add
insurance companies through its API, so add the two in its own pages first and
pass their ids. Never run this against a system with real patients.
"""
import json
import os
import sys

os.environ.setdefault("OPENEMR_SCOPE", "openid offline_access api:oemr " + " ".join(
    f"user/{x}.read user/{x}.write" for x in ("patient", "facility", "practitioner", "appointment", "insurance")))

import practice  # noqa: E402


def client():
    """records.OpenEMR without its ids file: there is none yet."""
    import ssl

    from records import OpenEMR
    o, e = OpenEMR.__new__(OpenEMR), os.environ
    o.url, o.user, o.password = e["OPENEMR_URL"].rstrip("/"), e.get("OPENEMR_USER", ""), e.get("OPENEMR_PASSWORD", "")
    o.client, o.secret, o.scope, o.token, o.until = e.get("OPENEMR_CLIENT_ID", ""), e.get("OPENEMR_CLIENT_SECRET", ""), e["OPENEMR_SCOPE"], "", 0.0
    o.tls = ssl.create_default_context()
    if e.get("OPENEMR_TEST_CERTIFICATE") == "self-signed":
        o.tls.check_hostname, o.tls.verify_mode = False, ssl.CERT_NONE
    return o


def register():
    o = client()
    r = o._http("POST", "/oauth2/default/registration", {"application_type": "private", "redirect_uris": ["https://localhost/cb"], "client_name": "Nine Oaks",
                                                          "token_endpoint_auth_method": "client_secret_post", "contacts": ["it@example.com"], "scope": o.scope})
    print(f"OPENEMR_CLIENT_ID={r['client_id']}\nOPENEMR_CLIENT_SECRET={r['client_secret']}\nOPENEMR_SCOPE={o.scope}")


def fill(path, insurers):
    o = client()
    made = lambda r: r["data"][0] if isinstance(r["data"], list) else r["data"]
    ids = {"offices": {}, "clinicians": {}, "patients": {}, "insurers": insurers}
    for n, office in enumerate(practice.OFFICES):
        ids["offices"][office] = str(made(o._call("POST", "/facility", {
            "name": office, "facility_npi": "1234567893", "phone": "312-555-0118", "street": f"{18 + n} Example St", "city": "Chicago", "state": "IL", "postal_code": "60601",
            "email": "office@example.com", "color": "#1d4d3b", "service_location": "1", "billing_location": "1"}))["id"])
    for c, (name, office, _, _) in practice.CLINICIANS.items():
        first, last = name.replace("Dr. ", "").replace(", NP", "").split(" ", 1)
        ids["clinicians"][c] = str(made(o._call("POST", "/practitioner", {
            "fname": first, "lname": last, "npi": "1234567893", "username": "no-" + c, "active": "1", "facility": office, "facility_id": ids["offices"][office],
            "specialty": "Family Medicine", "calendar": "1", "authorized": "1"}))["id"])

    def patient(first, last, born, sex, street):
        r = made(o._call("POST", "/patient", {"title": "", "fname": first, "lname": last, "DOB": born, "sex": sex, "street": street, "postal_code": "60601", "city": "Chicago", "state": "IL"}))
        return {"pid": r["pid"], "uuid": r["uuid"]}
    for id, p in practice.PATIENTS.items():
        ids["patients"][id] = patient(*p["name"].split(" ", 1), p["born"], p["sex"], p["street"])
    with open(path, "w", encoding="utf-8") as f:
        json.dump(ids, f, indent=1)
    for id, p in practice.PATIENTS.items():
        first, last = p["name"].split(" ", 1)
        o._call("POST", f"/patient/{ids['patients'][id]['uuid']}/insurance", {
            "type": "primary", "provider": str(insurers[p["insurer"]]), "plan_name": p["insurer"], "policy_number": p["member"], "subscriber_fname": first, "subscriber_lname": last,
            "subscriber_relationship": "self", "subscriber_DOB": p["born"], "subscriber_street": p["street"], "subscriber_postal_code": "60601", "subscriber_city": "Chicago",
            "subscriber_state": "IL", "subscriber_sex": p["sex"], "accept_assignment": "TRUE", "date": "2024-01-01", "date_end": ""})
    walk_in, n = patient("Other", "Patients", "1980-01-01", "Female", "1 Example St"), 0
    for day, date in enumerate(practice.workdays(5)):  # a busy practice
        for i, (c, (_, office, _, _)) in enumerate(practice.CLINICIANS.items()):
            for j, m in enumerate(practice.slots()):
                if (office in practice.FULL and day < 2) or (i * 5 + j * 7 + day * 3) % 9 > 2:
                    o._call("POST", f"/patient/{walk_in['pid']}/appointment", {
                        "pc_catid": "5", "pc_title": "Office Visit", "pc_duration": "1200", "pc_hometext": "Booked", "pc_apptstatus": "-", "pc_eventDate": date, "pc_startTime": practice.hhmm(m),
                        "pc_facility": ids["offices"][office], "pc_billing_location": ids["offices"][office], "pc_aid": ids["clinicians"][c]})
                    n += 1
    print(f"{len(ids['offices'])} offices, {len(ids['clinicians'])} clinicians, {len(ids['patients'])} patients, {n} appointments. Ids: {path}")


if __name__ == "__main__":
    if sys.argv[1:] == ["register"]:
        register()
    elif len(sys.argv) > 2 and sys.argv[1] == "fill":
        fill(sys.argv[2], dict(a.split("=", 1) for a in sys.argv[3:] if a != "--insurer"))
    else:
        sys.exit(__doc__)
