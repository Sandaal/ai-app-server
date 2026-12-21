# Referrals that can't be forgotten

> **Needs AI App Server 4.5.0** or later.

A doctor sends a patient to a specialist. Then nobody calls, the visit isn't booked, or the specialist's letter never comes back, and no one notices. In this app each referral is a **loop**: a promise with an owner, a deadline and the proof that closes it.

- **Nobody can mark it done.** It closes when the visit and the letter are both there. Staff may confirm the visit; only the app files a letter.
- **One that nobody moves is chased.** After 5 days without a move, the patient gets a message, then every 3 days, up to 3 times. Then a person is asked to call.
- **Everyone sees who has it.** Staff hand it over and ask each other questions on the referral itself. The patient sees a short version: what happens next, and who has it.
- **It outlasts restarts.** The promises are in the server's store, not in a process.

The people are made up, the messages go to an outbox you can read, and the app needs no model or key.

| | |
|---|---|
| `ai-app.yaml` | the promise: who owns it, how long it may take, what proves it, when to chase |
| `handlers.py` | opens a referral, plans the visit, files the letter, and chases |
| `ui/index.html` | one page for staff and patient: the server decides what each of them sees |
| `tests/` | tests: `aiapp test` |

Guide: [Loops](https://sandaal.github.io/ai-app-server/build/loops/).

## Run it

```bash
aiapp deploy .
aiapp key create nothing-dropped --name luis --role referrals
aiapp key create nothing-dropped --name osei --role doctor

curl -X POST -H "Authorization: Bearer KEY" -H "Content-Type: application/json" \
  -d '{"order": "R-16", "name": "Rosa Alvarez", "specialty": "cardiology"}' \
  http://127.0.0.1:8080/apps/nothing-dropped/order
```

*New after v4.5.0, in the next release:* on the server's own machine the page needs no key: choose Luis or Dr. Osei under **Try as**, bottom right. See [Try as](https://sandaal.github.io/ai-app-server/operate/keys/#try-as).

Open `http://127.0.0.1:8080/apps/nothing-dropped/` in two windows, as Luis and as Osei, and paste each one's key. What one does appears on the other's page.

To watch it being chased without waiting five days, set `due: 90s` and `chase: {after: 9s, every: 9s, max: 2}` in `ai-app.yaml` and deploy again. A promise that is already open keeps its deadline, and is chased by the new rule. Then:

```bash
aiapp loops nothing-dropped                  # who has each, by when, and what it waits for
aiapp loops show nothing-dropped ID          # its whole history
```

## Test it

```bash
aiapp test
```
