# One app, sent to every store

> **Needs AI App Server 4.4.0**, which isn't released yet.

A head office writes the store handbook and runs this assistant on its own server, the fleet's **hub**. The hub sends the app to every store's server. Each store deploys it, indexes the handbook on its own machine, uses its own model key, and keeps answering when the link to head office is down. A new version of the handbook reaches every store at its next sync.

| | |
|---|---|
| `ai-app.yaml` | the app: the `knowledge-chat` blueprint over `handbook/`, with citations required |
| `handbook/` | returns, opening the store, safety |
| `tests/` | tests: `aiapp test`, the same on the hub and on every store |

Guide: [Many sites, one view → Send apps](https://sandaal.github.io/ai-app-server/operate/fleet/#send-apps) (on the docs site from 4.4.0).

## Run it

You need a server for head office and one for each store ([install](https://sandaal.github.io/ai-app-server/install/)). To try it on one machine, give each server its own data folder and port (`aiapp serve --data-dir DIR --addr 127.0.0.1:PORT`).

**On the hub**, deploy the app and register the stores:

```bash
aiapp secret set OPENAI_API_KEY        # head office's own key
aiapp deploy
aiapp fleet site add store-16          # prints store-16's join token, once
aiapp fleet site add store-25
aiapp fleet app add fleet-handbook     # send it to every store; --sites store-16 for some
aiapp fleet publish --note "handbook 1.0"
# Published revision 1: no governance (sites keep their own), 0 model(s) and 1 app(s). Sites pick it up at their next sync.
```

**On each store**, set its own key and join:

```bash
aiapp secret set OPENAI_API_KEY        # the store's own key: the hub never sends secrets
aiapp fleet join TOKEN --hub https://hq.example.com
aiapp fleet apps
# APP                      VERSION    STATE
# fleet-handbook           1.0        running
```

**Back on the hub**, one view of every store:

```bash
aiapp fleet apps
# APP                      VERSION    CHECKSUM       TO                   RUN BY
# fleet-handbook           1.0        a1980338a181   every site           store-16,store-25
aiapp fleet
# SITE                 STATE       REVISION  LAST SEEN            SERVERS
# store-16             in step     1         2026-12-19 20:19:24  535b98b101c4 dev
# store-25             in step     1         2026-12-19 20:19:24  535b98b101c4 dev
```

Admin shows the same under **Server → Sites**, where you can send an app and stop sending it.

## What the stores answered

From a live run with two stores (gpt-5.4-mini and text-embedding-3-small on Azure OpenAI), each store asking its own server:

```bash
curl -X POST -d '{"message":"Can a customer return opened headphones?"}' http://STORE-16/apps/fleet-handbook/chat
```

| Store | Question | Answer | Cited |
|---|---|---|---|
| store-16 | Can a customer return opened headphones? | Opened electronics can be returned within 16 days, in the original box [1]. Headphones are electronics, so an opened pair can be returned if it meets those conditions [1]. | returns.md |
| store-25 | How much is the till float? | The till float starts each day at 160 [1]. | opening.md |

Then head office changed the returns window from 34 to 43 days, set `version: "1.1"`, and ran `aiapp deploy` and `aiapp fleet publish --note "returns: 43 days"` on the hub. Within one sync both stores ran 1.1:

| Store | Question | Answer |
|---|---|---|
| store-16 | How many days does a customer have to return an item with a receipt? | Customers may return an item within 43 days of purchase with the receipt. [1] |

Then the hub was stopped. `aiapp fleet sync` on store-25 said `hub out of reach`, and the store kept answering from its own copy:

| Store | Question | Answer |
|---|---|---|
| store-25 | What do we do when the fire alarm sounds? | If the fire alarm sounds, stop serving, send customers out by the nearest exit, and meet at the assembly point in the car park [1]. Nobody goes back inside until the fire service says so [1]. |

## What travels, and what stays

- **Travels:** the files of the version the hub runs, packed and checked against a SHA-256 the hub signs. A store deploys it as `aiapp deploy` would, under the fleet's model rules, with a new entry in its version history.
- **Stays with each store:** `.env` files and other secrets, the documents index (each store builds its own), conversations, logs and data. A store that already has its own app called `fleet-handbook` keeps it, and the hub shows why it isn't in step.
- `aiapp fleet app rm fleet-handbook` on the hub stops sending it. Stores keep the version they run.

## Change it

- **The handbook:** edit `handbook/`, raise `version:`, then `aiapp deploy` and `aiapp fleet publish` on the hub.
- **Only some stores:** `aiapp fleet app add fleet-handbook --sites store-16,store-25`.
- **Stores with no link:** `aiapp fleet export DIR` on the hub writes the bundle and the app; `aiapp fleet import DIR` on the store deploys it.
- **Local models at the stores:** put the models in the hub's model store and they travel with the bundle too. See [local models](https://sandaal.github.io/ai-app-server/install/local-models/).
