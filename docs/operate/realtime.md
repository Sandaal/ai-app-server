# Realtime connections

An app with `realtime:` in its `ai-app.yaml` takes a **realtime connection**: one WebSocket, or one WebRTC data channel, that carries many calls at once. A voice assistant or a live dashboard keeps it open, and sends calls and cancels them as people talk and click. With [`voice:`](../build/voice.md), people talk with a speech model on the same connection, and with [`video:`](../build/video.md) they share a camera or screen.

```yaml
realtime:
  max_calls: 7        # calls one connection may run at once (default 7)
  resume_for: 45s     # how long a dropped connection's calls keep going (default 45s, up to 18m)
  idle: 9m            # close a connection that sends nothing and runs nothing (default 9m)
  max_sessions: 900   # connections the app takes at once (default 900)
  webrtc: true        # also offer WebRTC (the server needs --realtime-udp)
```

The connection is off unless the manifest has `realtime:`. `realtime: {}` turns it on with the defaults.

## The same rules as HTTP

Each call on a connection runs the app's route as an HTTP request would. Nothing is looser because the connection is already open:

- **Sign-in.** The connection opens with the app's API key or sign-in token. Every call is checked again, so a key revoked during a session stops the next call, and the server then closes the session with code 4001.
- **Limits.** Every call counts against the app's `rate_limit:`, its concurrent requests and its budgets. A call over a limit gets the same 429 it would over HTTP.
- **Roles, step-up, guardrails, data policies.** As on the route.
- **Audit and traces.** Opening, resuming and closing a session are audit records (`realtime_open`, `realtime_resume`, `realtime_close`). Each call has its own invocation id and trace.

A browser page signed in with a cookie may connect only from the app's own pages. A page with no sign-in may connect from another origin only when `cors:` lists that origin.

## From a browser or Node

```ts
import { AIAppClient } from "@sandaal/ai-app-server-client";

const client = new AIAppClient({ app: "voice-desk", token: getToken });
const rt = await client.realtime({ onState: (s) => console.log(s) });   // connecting, open, reconnecting, closed

for await (const ev of rt.stream("/chat", { message: "Where is my order?" })) {
  if (ev.type === "text") show(ev.text);
}

const stop = new AbortController();
const answer = rt.call("/answer", { text }, { signal: stop.signal });
stop.abort();          // the person spoke again: the server stops that call (barge-in)

rt.close();
```

`call()` and `stream()` work as they do on `AIAppClient`, and throw the same `AIAppError` with its status, code and retry time. Several calls can run at once.

For WebRTC, pass `{ transport: "webrtc" }`. The page sends its offer to the app, signed in as any call is, and the data channel opens without a WebSocket.

## When the network drops

The client reconnects by itself and **resumes** the session. Meanwhile the calls keep running on the server, and their output is kept for `resume_for`. On the new connection the server sends everything the client had not received, and the client skips anything it already had, so no output is lost or shown twice.

If the client doesn't come back in time, the server stops the calls and ends the session. A resume must come from the same caller: another key or user gets a new session instead.

## In a handler

A handler doesn't change. `req.transport` says how a call came: `http`, `websocket` or `webrtc`.

```python
async def answer(req):
    short = req.transport != "http"   # spoken replies: keep them short
    ...
```

In JavaScript it is `req.transport` too.

## WebRTC on the server

WebRTC uses one UDP port for every connection. Start the server with it, and open it in the firewall:

```bash
aiapp serve --realtime-udp 3600
aiapp serve --realtime-udp 3600 --realtime-ip 203.0.113.9   # behind NAT: the address browsers reach
```

Both are also in **Admin → Address and home page**. Without `--realtime-udp`, apps still take WebSocket connections.

## Watch and close sessions

**Admin → Realtime connections** lists the apps that take realtime connections and the sessions open now, with who opened them, over what, and how many calls they run. An operator can close a session: its calls stop and the client is told why.

```bash
aiapp realtime            # apps, limits and counts, and the sessions open now
aiapp realtime close ID   # close one
```

Prometheus has `aiapp_realtime_sessions`, `aiapp_realtime_sessions_opened_total`, `aiapp_realtime_resumed_total`, `aiapp_realtime_calls_total` and `aiapp_realtime_calls_refused_total`, by app.

## Other clients

Any WebSocket client can connect to `wss://SERVER/apps/APP/_realtime`. Send the key in the `Authorization` header, or offer it as the subprotocol `aiapp.bearer.` followed by the key in base64url, next to `aiapp.v1`. Browsers can't set headers on a WebSocket, so the subprotocol is how pages sign in.

Messages are JSON. The server's first message is `hello`, with the session id. Then:

| You send | It means |
|---|---|
| `{"type":"call","id":"c1","route":"/chat","body":{...}}` | Run a route. `method` (default POST), `query`, `headers`, and `body_text` or `body_b64` instead of `body` are optional. |
| `{"type":"cancel","id":"c1"}` | Stop that call. |
| `{"type":"ack","seq":27}` | You have every message up to 27. Optional: it lets the server forget them sooner. |
| `{"type":"bye"}` | End the session. |

| You get | It means |
|---|---|
| `start` | The call's status and headers. |
| `data` | Output: `text`, or `b64` for bytes. |
| `event` | A named event of a streamed answer: `end` with its metadata, `replace`, or `error`. |
| `done` | The call finished; `cancelled` if it was stopped. |
| `error` | The call was refused before it ran, such as `too_many_calls`. |
| `bye` | The session ended, with a `code` and `reason`. |

Every message from the server has a `seq`. To resume, reconnect with `?resume=SESSION&last_seq=N`, where N is the last `seq` you received.
