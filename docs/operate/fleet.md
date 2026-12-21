# Many sites, one view

Run servers and clusters in many places (plants, branches, ships, regions) as one fleet. One server is the **hub**. The others are **sites**. The hub signs what it sends out:

- **Shared model rules:** the `governance:` block of its `gateway.yaml`. That covers approved models, zero data retention, pinned versions, the eval gate and AI system records.
- **A model registry:** the models in its model store, each with its SHA-256. The hub can [pull them from a cloud bucket](../install/local-models.md#buckets).
- **Apps**, if you choose: apps the hub runs, sent to every site or to some. See [Send apps](#send-apps). Needs AI App Server 4.5.0.

Each site checks the hub's signature and applies the rules. Deploys that break them are refused there, just as on the hub. The site also fetches the models it doesn't have yet. It reports back how it is, and the hub shows every site in one view.

A site that is cut off keeps working with the last bundle it checked, across restarts too, and catches up when the hub is back. A site that is never connected takes the same bundle from a folder.

## Set it up

On the hub:

```bash
aiapp fleet site add plant-9
# Site plant-9 added. Its join token (shown once; keep it secret):
#
#   aiappf1.plant-9.…
aiapp fleet publish --note "first rules"
# Published revision 1: the governance rules and 2 model(s). Sites pick it up at their next sync.
```

On the site:

```bash
aiapp fleet join aiappf1.plant-9.… --hub https://hub.example.com
aiapp fleet
# Site plant-9 of hub key 889e659726e1: https://hub.example.com, connected
# Applies revision 1, 2 model(s), rules: true
```

The token carries the site's secret and the hub's public key. The site only accepts bundles signed with that key, so nobody else can answer in the hub's place. The hub serves sites on its public address, under `/_fleet/v1/`, and each call carries the site's secret. Put the hub behind HTTPS.

The first server you add a site on becomes the hub. A hub can't join another fleet, and a site can't be a hub.

## Change the rules

Edit the hub's `gateway.yaml`, or add or remove models on it (`aiapp model pull`, `aiapp model import`), then publish again:

```bash
aiapp fleet publish --note "mistral approved"
```

Each publish is the next revision. Sites ask every 30 seconds (`--fleet-interval`), apply a newer revision and fetch the models they lack. Each model is checked against its SHA-256 before it is used. A site never goes back to an older revision.

On a site, the hub's rules replace the site's own `governance:` block. The rest of its `gateway.yaml` (deployments, models, prices, local engines) stays the site's own. `aiapp fleet leave` gives the site its own rules back. Models it fetched stay.

## One view

```bash
aiapp fleet          # on the hub
# Hub (key 889e659726e1), revision 2 published 2026-12-19 06:37:56, 2 model(s), rules: true
#
# SITE                 STATE       REVISION  LAST SEEN            SERVERS
# plant-9              in step     2         2026-12-19 06:38:24  node-a 4.5.0
# ship-7               cut off     1         2026-12-18 22:10:09  ship 4.5.0
```

| State | Means |
|---|---|
| in step | It applies the latest revision and has every model. |
| behind | It is in touch, but applies an older revision or is still fetching models. |
| cut off | Not heard from for three sync periods plus 15 seconds. It keeps working with what it has. |
| never seen | It hasn't joined yet. |

Every server of a site reports on its own, so a cluster shows each node, its version, its apps and any missing models. In Admin, **Server → Sites** shows the same view. On a hub you can add and remove sites and publish there. On a site it shows the hub, the link, the revision and the models.

## Send apps { #send-apps }

!!! note "Needs AI App Server 4.5.0"

Deploy an app on the hub as usual, then tell the hub to send it:

```bash
aiapp fleet app add fleet-handbook                     # to every site
aiapp fleet app add billing --sites store-16,store-25  # or only to these
aiapp fleet publish --note "handbook 1.0"
# Published revision 1: no governance (sites keep their own), 0 model(s) and 1 app(s). Sites pick it up at their next sync.
```

Each publish packs the files of the version the hub runs and puts the archive's SHA-256 in the signed bundle. A site fetches the archive, checks it against that checksum and deploys it as `aiapp deploy` would: the same checks, under the fleet's rules, with a new entry in the app's version history. Deploy a new version on the hub and publish again, and the sites take it at their next sync. An unchanged app keeps its archive, so the sites don't deploy it again.

```bash
aiapp fleet apps     # on the hub
# APP                      VERSION    CHECKSUM       TO                   RUN BY
# fleet-handbook           1.0        a1980338a181   every site           store-16,store-25

aiapp fleet apps     # on a site
# APP                      VERSION    STATE
# fleet-handbook           1.0        running
```

The [fleet-handbook example](https://github.com/Sandaal/ai-app-server/tree/main/apps/examples/fleet-handbook) is a store handbook that a head office sends to its stores this way.

A site counts as **behind** until each of its servers runs every app meant for it. A problem (a failed deploy, a refused model) shows on the hub in that site's report, and the site tries again at its next sync.

**What stays with each site:**

- **Secrets.** `.env` files are left out of the archive, and so are virtual environments, `node_modules` and caches. Set the app's [secrets](secrets.md) on each site (`aiapp secret set`); its `${secret:…}` references resolve there.
- **Its own apps.** If a site already has an app by that name that it deployed itself, the hub's app isn't deployed over it. The hub shows the problem; rename one of them.
- **Data.** Each site keeps its own memory, documents index, KV data and logs. Files in the app's folder (such as `data/`) travel with the app.

`aiapp fleet app rm faq` stops sending the app from the next publish. Sites keep the version they run, as their own. So does a site that leaves the fleet. An archive is at most 64 MB packed: keep models and large data out of the app's folder and send models through the model registry.

## Sites with no link

For a site that is never connected, export a folder on the hub and carry it over:

```bash
aiapp fleet export /media/usb/fleet --models     # on the hub: bundle.json, apps/ and models/
aiapp fleet join aiappf1.ship-7.…                # on the site, once: no --hub
aiapp fleet import /media/usb/fleet              # each time
# Applied revision 2.
```

Apps always travel in the folder. Without `--models`, only the rules and the list of models travel. The site then shows which models it still lacks. A bundle that was changed after it was signed is refused, and so is a bundle from another hub. Importing the same revision again changes nothing.

A connected site can import a folder too, for example to carry large models by hand. From 4.5.0, models that are folders (vLLM) also reach connected sites from the hub, sent as one stream and checked against the folder's checksum. Adapters and version labels travel with their models ([versions and adapters](../install/local-models.md#adapters)).

## API

| Call | Does |
|---|---|
| `GET /admin/fleet` | This server's part: `role` (`hub`, `site`, `none`), and the hub's sites or the site's hub |
| `POST /admin/fleet/sites {name}` | Hub: adds a site and returns its join token, once |
| `DELETE /admin/fleet/sites/NAME` | Hub: removes a site; its token stops working |
| `POST /admin/fleet/publish {note}` | Hub: signs the next revision |
| `GET /admin/fleet/bundle` | Hub: the signed bundle |
| `POST /admin/fleet/export {path, models}` | Hub: writes a folder on the server |
| `POST /admin/fleet/join {token, hub}` | Site: joins; without `hub`, by file only |
| `POST /admin/fleet/sync` | Site: asks the hub now |
| `POST /admin/fleet/import` | Site: a signed bundle as the body, or `{path}` of a folder or bundle.json on the server |
| `POST /admin/fleet/leave` | Site: leaves |
| `POST /admin/fleet/apps {app, sites}` | Hub: sends an app it runs from the next publish; no `sites` means every site |
| `DELETE /admin/fleet/apps/NAME` | Hub: stops sending the app; sites keep it |

In hosted Admin, Viewers see the fleet and Operators can sync. Adding sites, sending apps, publishing, joining, importing and leaving work in Admin on the server machine. The browser client has `fleet()`, `addFleetSite()`, `removeFleetSite()`, `sendFleetApp()`, `stopFleetApp()`, `publishFleet()`, `fleetBundle()`, `joinFleet()`, `syncFleet()`, `importFleet()` and `leaveFleet()`.

`GET /admin/fleet` on a hub lists `apps` (in the published bundle: name, version, `sha256`, size, sites) and `sending` (what the next publish sends). Each site's report carries `fleet_apps`, the hub's apps it runs. On a site, `site.apps` lists the apps meant for it and `site.deployed` those it runs.

The audit log records `fleet_site_added`, `fleet_site_removed`, `fleet_published`, `fleet_joined`, `fleet_applied` (with the revision and whether it came from the hub or a file), `fleet_left`, `fleet_app_send` and `fleet_app_stop` on the hub, and `fleet_app_deployed` on a site.

## Limits

- The hub key lives in the hub's encrypted store, and its backups carry it. If you lose the hub with no backup, make a new hub and join the sites again.
- An app is sent whole, as the hub runs it. Settings that differ per site belong in secrets and in each site's `gateway.yaml`.
- Sites deploy an app at their next sync, each on its own: there is no staged rollout across sites yet. Use [rollouts](rollouts.md) on each site for that.
- A site's servers fetch models on their own, from the hub.
