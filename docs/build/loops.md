# Loops

!!! note "New in 4.5"

A loop is a promise that can't be forgotten: send the referral, call back, refund the customer. Each one has an owner, a deadline and the **proof** that closes it.

- **It closes when its proof arrives.** Nobody can mark one done, not even a manager.
- **Someone always has it.** A role owns it, and people hand it over, take it and ask each other questions on the promise itself.
- **If nobody moves it, it is chased.** Your handler texts, calls or checks. When chasing doesn't help, or the deadline passes, people are told.
- **It lasts.** Loops are kept in the server's store, so they go on for weeks, across restarts and new versions of your app.

## Set it up

```yaml
loops:
  managers: [manager]              # see every loop; may cancel one or give it more time
  kinds:
    referral:
      title: See a specialist
      owner: referrals             # the role that gets a new one
      team: [doctor, front-desk]   # who also sees it, and may be handed it
      due: 45d
      proof: [visit, letter]       # all of them are needed
      by_hand: {visit: [referrals]}
      chase: {after: 5d, every: 3d, max: 3}
      handler: handlers:on_loop
```

| Key | | Default |
|---|---|---|
| `managers` | Roles that see every loop, and may cancel one, give it more time, or take back a wrong proof. An admin always may | |
| `max` | Loops open at once | 9000 |
| `keep` | How long finished loops are kept, such as `900d` | forever |
| `kinds.NAME.title` | What a loop is called unless opening it says | the kind's name |
| `kinds.NAME.owner` | The role that gets a new loop | (required) |
| `kinds.NAME.team` | Other roles that see it, talk about it and may be handed it | |
| `kinds.NAME.due` | How long the promise may take: `2h`, `45d` | (required) |
| `kinds.NAME.proof` | The names of what closes it. All are needed | (required) |
| `kinds.NAME.by_hand` | Which roles may supply a proof themselves, by proof name. Without it, only your app can | |
| `kinds.NAME.chase` | `after`: how long without a move before the first chase. `every`: how often then (as `after`). `max`: how many times (3) | no chasing |
| `kinds.NAME.handler` | Runs when a loop needs something. Required with `chase` | |

Changing a kind applies to open loops too, except their deadline and the proofs they need: those stay as promised.

## In a handler

```python
from aiapp import app

async def order(req):
    o = req.json()
    loop = await app.loops.open("referral", key=o["order"], for_=o["patient"],
                                about="Cardiology", tell="We're finding you an appointment.")
    return {"referral": loop["id"]}

async def letter_arrived(req):
    f = req.json()
    await app.loops.prove(("referral", f["order"]), "letter", ref=f["file"])   # the last proof closes it
```

In JavaScript the calls are the same: `app.loops.open("referral", {key, for: patient, about})` and `app.loops.prove(["referral", order], "letter", file)`.

| Call | |
|---|---|
| `open(kind, key, title, about, for_, data, to, next, at, due, tell)` | Makes a promise. With a `key`, opening it again returns the one that is open, so the same request by phone and by email is one promise. `new` says which |
| `next(loop, text, at, tell)` | What happens next. It isn't chased before `at`; then the handler hears `next` |
| `prove(loop, proof, ref, note)` | A proof arrived. `ref` says what it is: a file, a message id. The same one twice counts once |
| `note(loop, text)` | Writes down what your app did. It isn't a move, so chasing goes on |
| `say(loop, text, to, re)`, `hand(loop, to, text)` | Ask a role, answer a message, give it to another role |
| `extend(loop, due, why)`, `cancel(loop, why)`, `retract(loop, proof, why)` | More time, an end without proof, a proof taken back. Each keeps the reason |
| `get(loop)`, `list(status, kind, owner, for_)` | Read them |

Give a loop, its id, or its kind and key. A time is a date, a duration from now (`"5d"`) or a datetime.

### What the handler hears

The kind's handler gets `{"event", "loop", "kind"}`, where `loop` is the id:

| Event | When |
|---|---|
| `chase` | Nobody has moved the loop for `chase.after`, then `chase.every` |
| `next` | The time of its next step came |
| `stuck` | It was chased `max` times and still hasn't moved |
| `late` | The deadline passed |
| `closed` | The last proof arrived |

```python
async def on_loop(req):
    e = req.json()
    loop = await app.loops.get(e["loop"])
    if e["event"] == "chase":
        await text_the_patient(loop)
        await app.loops.note(loop, "Texted the patient to ask for a day")
    elif e["event"] in ("late", "stuck"):
        await app.loops.say(loop, "Please call the patient.", to=loop["owner"]["role"])
    return {}
```

A move is a hand-over, someone taking it, a next step, a proof or more time. It starts the chasing over. Talking about a loop isn't a move.

The handler runs as a [job](jobs-events.md), with retries. An event isn't lost when the server stops, but after a crash one can come twice, so make what the handler does safe to repeat. After a long stop, a loop is chased once, not once for each time that was missed. A frozen app's loops wait.

## For people

People with a key or sign-in work on loops at `/apps/APP/_loops`. The browser client has them as `client.loops`:

```js
await client.loops.watch(({ loops, counts }) => show(loops, counts), { status: "mine" });
await client.loops.say(id, "Is a stress test needed first?", { to: "doctor" });
await client.loops.hand(id, "front-desk", "Rosa asked for a morning");
```

| Who | Sees | May |
|---|---|---|
| The team of the kind | All of it: history, questions, proofs | Ask, answer, plan, hand over, take (if their role has it), supply a proof where `by_hand` says |
| Managers | Every loop | Also cancel, give more time, take back a proof |
| The person it was promised to (`for`) | What it is, who has it, when it is due, and what `tell` says | Nothing |
| Anyone else | Nothing: it doesn't exist for them | |

Each loop comes with `can`, the things the signed-in person may do, so a page shows only those. The server checks every call anyway.

List with `status`: `open`, `late`, `stuck`, `mine` (your role has it), `asked` (a question waits for your role), `closed`, `cancelled` or `all`. `watch` calls back whenever something changes.

| Request | |
|---|---|
| `GET /_loops?status=&kind=&owner=&limit=` | `{loops, counts, rev}`. With `since=REV&wait=25`, it answers when something changes |
| `POST /_loops` | Open one: `{kind, key, title, about, for, tell}` |
| `GET /_loops/ID` | One loop |
| `POST /_loops/ID/VERB` | `say`, `next`, `hand`, `take`, `prove`, `extend`, `cancel` or `retract` |

## For whoever runs the server

Admin's **Promises (loops)** page shows how many are open, late and stuck, who has each, and what it waits for. It doesn't show what a promise is about, who it is for or what people said: that stays with its team. On the server, the command line shows all of it:

```bash
aiapp loops clinic --status late
aiapp loops show clinic ID
aiapp loops cancel clinic ID --why "the patient moved away"
aiapp loops retract clinic ID --proof letter --why "another patient's letter"
```

The [audit log](../operate/audit.md) has who opened, moved, proved and ended each loop, and why, but not the conversation. Erasing a person removes the loops promised to them. In an app that [keeps organizations apart](../operate/sign-in.md), each organization's loops are its own.

## Good to know

- **A proof is as good as what records it.** The server makes sure there is one, and says who or what supplied it. It can't tell whether a fax is really the right letter. A proof recorded by work that read untrusted input, such as a fax, is marked `untrusted` with the reason, and a wrong one can be taken back.
- **Don't let a model call `prove` by itself.** Match the letter in code, and ask a person when unsure.
- **Cancelled isn't done.** Cancelled loops are counted and listed apart from closed ones.
- **Extending a deadline doesn't hide it.** `first_due` keeps the first one.
- Keep large data in a [table](storage.md) or a file: a loop's `data` holds up to 36 KB, and its history the latest 450 entries.

A complete app: [nothing-dropped](https://github.com/Sandaal/ai-app-server/tree/main/apps/examples/nothing-dropped).
