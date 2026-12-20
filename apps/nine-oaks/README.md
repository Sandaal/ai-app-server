# Nine Oaks: a family practice on one platform

> **Needs AI App Server 4.5.0** or later (not released yet).

A family-medicine group with seven offices and 18 clinicians. One patient's problem goes from her first message to a paid claim, and each person involved works in their own web page:

| Who | Workspace | What they do there |
|---|---|---|
| Rosa, the patient | **My care** (English or Spanish) | writes to the front desk, books, gives the new insurance, picks the specialist's date, reads results, sees bills |
| Priya, front desk | **Today** | messages that need a person, the calendar, insurance, monitors to fit |
| Dr. Osei | **My day** | the schedule, the visit, orders, letters to check, results to release |
| Grace, billing | **Claims** | refused claims, the proof, the letter, and the pattern behind many refusals |
| Dana, manager | **The practice** | promises kept and open, money recovered, what the AI weighed and why |

Nurses and the referral desk have pages too. The practice, its people, the insurers and the specialist are made up.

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
- **One cause, fixed once.** Nine old refusals share one mistake, an approval number in the wrong field. Grace corrects them together, and Dana approves the new rule.

## Run it

```bash
export OPENAI_API_KEY=...          # or change models.chat in ai-app.yaml
aiapp deploy apps/nine-oaks --env demo
for who in rosa:patient priya:front-desk osei:doctor grace:biller dana:manager world:outside; do
  aiapp key create nine-oaks --name "${who%%:*}" --role "${who##*:}"
done
```

Open `http://localhost:8080/apps/nine-oaks/` in a browser window for each person, and sign in with that person's key. The name of a key decides who it is.

`--env demo` asks a quiet specialist again after seconds instead of two weeks. The `world` key plays everyone outside the practice:

```bash
play() { curl -s http://localhost:8080/apps/nine-oaks/outside -H "Authorization: Bearer $WORLD_KEY" -H "Content-Type: application/json" -d "{\"what\": \"$1\"}"; }
play any-day        # let tomorrow's patient check in now
play insurers       # the insurers answer what is waiting
play letter         # the specialist's letter arrives
play records-down   # the calendar stops answering; records-up brings it back
```

### The story, step by step

1. **Rosa** writes that her heart flutters, agrees to a time, then gives the new insurance.
2. `play any-day`. **Priya** checks Rosa in, and **Dr. Osei** sees it at once, orders a monitor, blood tests and a specialist, and signs.
3. The specialist says nothing. The app asks again, and **Rosa** picks a date.
4. `play insurers`, then **Priya** marks the monitor as fitted, then `play letter`.
5. **Dr. Osei** checks the letter and releases the note.
6. `play insurers`: the monitor claim comes back refused. **Grace** finds the pattern and sends all the corrections. `play insurers` again: they are paid.
7. **Dana** sees what was promised, kept and recovered.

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
| `insurers.py`, `outside.py` | the made-up insurers and specialist |
| `ui/` | the workspaces |
