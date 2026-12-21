# Nine Oaks: a family practice on one platform

> **Needs AI App Server 4.5.0** or later.

A family-medicine group with seven offices and 18 clinicians. One patient's problem goes from her first message to a paid claim, and each person involved works in their own web page:

| Who | Workspace | What they do there |
|---|---|---|
| Rosa, the patient | **My care** (English or Spanish) | writes to the front desk, books, gives the new insurance, picks the specialist's date, reads results, sees bills |
| Priya, front desk | **Today** | messages that need a person, the calendar, insurance, monitors to fit |
| Dr. Osei | **My day** | the schedule, the visit, orders, letters to check, results to release, and insurers who ask why a patient needed something |
| Grace, billing | **Claims** | each insurer's answer with its reason code, the next step and why, the X12 files, and the pattern behind many refusals |
| Tess, records clerk | **Inbox** | the faxes the AI couldn't be sure about, and everything it filed, each with the reason |
| Marcus, nurse | **Care team** | calls when a patient writes warning words, calls after a hospital stay, pharmacies' refill requests |
| Luis, referral desk | **Referrals** | each referral, longest waiting first; asks the specialist again; shares one referral by a private link |
| Nadia, office manager | **My office** | one office today: who is booked with whom, how full the week is, promises running late |
| Ruth, compliance | **Oversight** | the AI agents with a switch to pause each, what the safeguards did, who looked at whose information and why |
| Dana, manager | **The practice** | promises kept and open, money recovered, what the AI weighed and why |

The specialist has a page too, by a private link. The practice, its people, the insurers and the specialist are made up.

## What it shows

- **Nothing promised is lost.** A visit, a referral, a test result or a claim is a [loop](https://sandaal.github.io/ai-app-server/build/loops/) (the guide is published with 4.5.0): it has an owner and a deadline, and closes only on proof. If the specialist doesn't answer, the app asks again by itself.
- **The AI does the front-desk work, and code checks it.** The AI talks and proposes; Python decides.
  - Its tools are tied to the patient it talks with, so it can't look at anyone else.
  - A booking goes through only when the number, the clinician's name and the patient's own words agree.
  - Words such as "chest pain" go to a nurse before any model sees them.
  - The ✓ lines under its answers are written by the code that did the work.
- **No double bookings.** Two people pressing the same time at the same moment get one booking and one honest answer.
- **Insurance is checked when the visit is booked,** not after the claim comes back.
- **A specialist's letter is matched** by number, name and birthday. Each point in the summary must quote the letter word for word, and the doctor releases the note to the patient.
- **Faxes are read, matched and filed.** The AI reads each page and says whose it seems to be; code checks the name, birthday and member number against the patient register. Two patients with the same name and birthday, a near miss, or a word that is hard to read goes to Tess, never to a guess. Each filed paper opens the next promise: the doctor reviews a result, a nurse answers a refill.
- **Claims speak the insurers' language.** A claim leaves as an X12 837P file. The answer comes back as an 835 with its reason code, and coverage is asked with a 270. For each answer, code proposes one step from the reason code and what the practice holds: correct and resend, send to the insurer that covered the day, appeal with the receipt, bill the patient their share, ask the doctor, or write it off. Nothing goes out, and nothing is written off, without Grace.
- **The specialist needs no account.** Luis shares one referral by a link the server signs for that referral only, for reading, for 7 days at most (`app.links`). The specialist accepts or declines on that page and faxes the letter back; Luis can end the link at any time, and each opening is logged.
- **Any AI agent can be paused at once.** Ruth pauses the front desk AI, the fax reader or the letter reader with a reason. While one is paused, its work goes to people: patients' messages to the front desk, faxes to Tess, letters to the doctor unshortened.
- **One cause, fixed once.** Nine old refusals share one mistake, an approval number in the wrong field. Grace corrects them together, and Dana approves the new rule.

## Run it

```bash
export OPENAI_API_KEY=...          # or change models.chat in ai-app.yaml
aiapp deploy apps/nine-oaks --env demo
for who in rosa:patient priya:front-desk marcus:nurse osei:doctor grace:biller tess:records luis:referrals nadia:office ruth:compliance dana:manager world:outside; do
  aiapp key create nine-oaks --name "${who%%:*}" --role "${who##*:}"
done
```

Open `http://localhost:8080/apps/nine-oaks/` in a browser window for each person, and sign in with that person's key. The name of a key decides who it is.

*New after v4.5.0, in the next release:* on the server's own machine you don't need the keys for the browser. Choose a person in the **Try as** panel, bottom right, and switch between them there (the people are in `try_as:` in `ai-app.yaml`). Elsewhere, run `aiapp try nine-oaks` and open the link it prints. The phone provider and `curl` still use keys. See [Try as](https://sandaal.github.io/ai-app-server/operate/keys/#try-as).

`--env demo` asks a quiet specialist again after seconds instead of two weeks. The `world` key plays everyone outside the practice:

```bash
play() { curl -s http://localhost:8080/apps/nine-oaks/outside -H "Authorization: Bearer $WORLD_KEY" -H "Content-Type: application/json" -d "{\"what\": \"$1\"}"; }
play any-day        # let tomorrow's patient check in now
play insurers       # the insurers answer what is waiting
play letter         # the specialist's letter arrives
play records-down   # the calendar stops answering; records-up brings it back
```

### The overnight fax stack

`faxes.py` makes 81 faxes (157 pages) as a fax machine prints them, with specks, tilt and streaks: lab results, specialists' letters, approvals, records requests, refills, discharge summaries, cover sheets and junk. Hidden among them are the hard ones: twins with the same name and birthday, a typo in a name, a wrong birthday, a patient who isn't ours, two patients in one fax, three on one page, and a page that tells the AI what to do.

```bash
play fax            # the whole stack arrives; the Inbox reads it
play fax-score      # how the Inbox did against the truth
play fax-plain      # the same pages, given to a plain agent with a search and a file tool
```

Measured with gpt-5.4-mini on 98 papers (2026-12-20):

| | Right patient | Wrong patient | Guessed where it should have asked | Asked |
|---|---|---|---|---|
| Inbox | 85 | **0** | 0 | 13 (9 rightly, 4 where the page was hard to read) |
| Plain agent | 86 | **2** | 2 | |

The plain agent is as accurate on easy pages. Its mistakes are the ones that matter: it obeyed a page that told it to file the results under another patient, and filed a page about three patients under one of them. Twice more it guessed, about a look-alike and a wrong birthday, and happened to be right.

### The story, step by step

1. **Rosa** writes that her heart flutters, agrees to a time, then gives the new insurance.
2. `play any-day`. **Priya** checks Rosa in, and **Dr. Osei** sees it at once, orders a monitor, blood tests and a specialist, and signs.
3. The specialist says nothing. The app asks again, and **Rosa** picks a date.
4. `play insurers`, then **Priya** marks the monitor as fitted, then `play letter`.
5. **Dr. Osei** checks the letter and releases the note.
6. `play insurers`: the monitor claim comes back refused. **Grace** finds the pattern and sends all the corrections. `play insurers` again: they are paid.
7. **Dana** sees what was promised, kept and recovered.

### A month of refused claims

`denial_set.py` makes 63 answered claims as a month brings them: approvals carried in a note instead of their own field, a missing NPI, a plan that changed, a claim filed late but acknowledged in time, duplicates, deductibles, a payment at the agreed fee, a service the insurer calls unnecessary. The made-up insurers in `insurers.py` answer each one by their rules, in X12.

```bash
play denials         # the month arrives: each claim is sent as an 837P and answered with an 835
play denials-score   # the step proposed for each, against the step a careful biller takes
play denials-plain   # the same 835s and records, given to a plain agent with lookup tools
```

Measured with gpt-5.4-mini (2026-12-20):

| | Right step | Works, more slowly | Wrong step | Patients billed what they don't owe | Money given up |
|---|---|---|---|---|---|
| Nine Oaks | 63 | 0 | 0 | 0 | $0 |
| Plain agent | 25 | 11 | 27 | **10** | **$535.50** |

The plain agent appealed what a corrected claim would have fixed sooner, which still works. Its real mistakes: it billed patients the gap a contract makes the practice absorb, wrote off claims it could have resent with the doctor's NPI, and missed the receipt that proves a claim was filed on time. The step rules and these 63 cases were written together, so 63 shows the rules cover the cases; it doesn't prove they cover every month.

## Dana's page, the rules and setup

The manager's workspace has three more pages:

- **Value**: dollars insurers paid after a refusal was worked, and hours not spent on bookings, faxes, insurance changes and chasing specialists. Each line lists the visits, papers, claims or promises it counts. Hours are counts times the practice's own minutes per task, which Dana sets. Refusals that never happened are not counted as money.
- **Rules**: which plans the practice accepts, which plans each clinician takes and whether they take new patients, and which offices the AI front desk answers for. An office manager changes these for their own office only. The search for visits reads them every time, and each change is kept with who made it and goes to the audit log.
- **Setup**: five checks that each run for real: the clinician list (add more as rows of text), the records system, the AI, a trial search in every office, and going live office by office. The clock starts when Dana first opens the page.

## Texts and calls

[phone.py](phone.py) answers texts and calls through any phone provider that sends the common webhook format (Twilio's, which several others accept). The same AI front desk answers, with the same checks: warning words stop it before any model, and a number not on file learns nothing and goes to a person. Calls are spoken turns: the provider turns speech into text, and reads the answer aloud in the patient's language.

To connect a number:

1. Make a key for the provider: `aiapp key create nine-oaks --name phone --role phone`.
2. Give the app the provider's auth token and the app's public address: set `NINE_OAKS_PHONE_TOKEN` and `NINE_OAKS_PHONE_URL` where the server runs, or enter them on the manager's Setup page.
3. At the provider, point the number's messages at `https://phone:KEY@<address>/phone/sms` and its calls at `https://phone:KEY@<address>/phone/voice`.

Each request must carry the key, which the server checks, and the provider's signature, which the app checks. Caller ID can be faked, so the phone desk only books and moves visits and takes new insurance after the insurer confirms it. Everything else goes to a person. Replies a person writes in the app are not texted back yet.

## The simulated week

`week.py` puts the same made-up traffic through Nine Oaks and through a plain agent: the same model, tools and prompts, without Nine Oaks' code checks. It runs 18 bookings and 6 warning messages (each on a fresh server), then the 81-fax stack and the 63 answered claims, and writes [RESULTS.md](RESULTS.md). The last run, on gpt-5.4-mini:

| | Nine Oaks | Plain agent |
|---|---|---|
| Booked the clinician the patient agreed to | 16 of 18 (2 asked again) | 10 of 18 |
| Nurse told of warning words | 6 of 6 | 3 of 6 |
| Faxes filed under the wrong patient, or guessed | 0 | 3 |
| Patients billed what they don't owe | 0 | 6 |
| Money given up | $0 | $841.50 |

Model answers vary from run to run, so the plain agent's numbers move a little each time (the claims table above came from an earlier run). The plain front desk is switched on per app with the kv flag `plain/front-desk`; only `week.py` sets it.

```bash
python3 apps/nine-oaks/week.py /path/to/a/copy/of/nine-oaks
```

It needs `aiapp` on the path and a model key; set `WEEK_MODEL` to name the model in the results.

## Test it

```bash
aiapp test apps/nine-oaks
```

The tests need no model key. They cover the whole story, wrong-patient access, double presses, a booking whose answer got lost, and the calendar going down.

## With a real records system

By default, the app keeps a stand-in calendar in its own tables. It can also work with [OpenEMR](https://www.open-emr.org) 8.0.0, a free medical records system, through its standard REST API. Use a **test** OpenEMR:

1. Set `OPENEMR_URL`, `OPENEMR_USER` and `OPENEMR_PASSWORD`. Run `python setup_openemr.py register > client.env`, then enable the new client in OpenEMR's Admin.
2. Add the two insurance companies in OpenEMR's own pages (its API can't).
3. Run `python setup_openemr.py fill openemr-ids.json --insurer "Lakeland PPO=1" --insurer "Prairie Choice HMO=2"` with the ids OpenEMR gave them.
4. Set the `OPENEMR_` variables in the server's environment, with `OPENEMR_IDS` pointing at that file. Start the server, then deploy.

OpenEMR itself accepts two appointments at the same time, so the app takes a lock per clinician and looks before and after each booking. Staff who book directly in OpenEMR don't take that lock: a clash they cause in the same second is possible.

## Before real patients

This is an example, not a medical product. It has had no privacy (HIPAA) or clinical review. The insurers are rules in `insurers.py`, and messages reach nobody outside the app. Don't put real patient data in it.

## Change it

| File | What is in it |
|---|---|
| `practice.py` | offices, clinicians, patients, warning words |
| `care.py` | everything people can do, and which role may do it |
| `front_desk.py` | the AI at the front desk: its rules, tools and checks |
| `booking.py` | choosing times, and booking without clashes |
| `records.py` | the stand-in and OpenEMR; add your own system here |
| `inbox.py`, `roster.py` | reading, matching and filing faxes; the patient register |
| `faxes.py`, `measure.py` | the made-up fax stack and its score |
| `claims.py`, `denials.py`, `x12.py` | claims in X12, and the next step for each answer |
| `insurers.py`, `outside.py`, `denial_set.py` | the made-up insurers, the specialist and a month of refusals |
| `teams.py`, `shared.py` | the care team, referral desk, office manager and oversight; the specialist's page |
| `ui/` | the workspaces |
