// A realtime connection to an app (ADR 0117): one WebSocket, or a WebRTC
// data channel, that carries many calls at once. Each call runs the app's
// route as an HTTP request would: same sign-in, limits and guardrails.
// When the network drops the connection resumes on its own and no output
// is lost or repeated; calls keep running on the server meanwhile.
import { VoiceSession } from "./voice.js";
import { VideoSession } from "./video.js";
import { AIAppError } from "./client.js";
// Close codes after which the session is over (no resume).
const FINAL = new Set([1000, 4001, 4003, 4004]);
class Call {
    constructor() {
        this.status = 0;
        this.headers = {};
        this.queue = [];
        this.done = false;
    }
    push(f) { this.queue.push(f); this.wake?.(); }
    fail(e) { this.failed = e; this.done = true; this.wake?.(); }
    async *frames() {
        for (;;) {
            while (this.queue.length) {
                const f = this.queue.shift();
                if (f.type === "error")
                    throw new AIAppError(0, String(f.error || "error"), String(f.message || ""));
                if (f.type === "done" && f.cancelled)
                    throw new AIAppError(0, "cancelled", "the call was cancelled");
                yield f;
                if (f.type === "done")
                    return;
            }
            if (this.failed)
                throw this.failed;
            if (this.done)
                return;
            await new Promise((r) => { this.wake = r; });
            this.wake = undefined;
        }
    }
}
export class RealtimeConnection {
    constructor(setup, opts = {}) {
        this.setup = setup;
        this.opts = opts;
        /** The server's session id (it stays the same across a resume). */
        this.session = "";
        this.state = "connecting";
        this.calls = new Map();
        this.outbox = [];
        this.lastSeq = 0;
        this.acked = 0;
        this.nextId = 0;
        this.resumeFor = 45;
        this.closing = false;
    }
    /** Opens the connection; resolves once the server has said hello. */
    async open() {
        await new Promise((resolve, reject) => {
            this.opened = { resolve, reject };
            this.connect(false).catch(reject);
        });
        return this;
    }
    /** Calls a route and resolves with its answer (JSON when the route answers JSON). */
    async call(route, body, opts = {}) {
        const c = this.start(route, body, opts);
        let text = "";
        for await (const f of c.frames()) {
            if (f.type === "data")
                text += typeof f.text === "string" ? f.text : atob(String(f.b64 || ""));
            if (f.type === "event" && f.event === "replace")
                text = String(f.data ?? "");
            if (f.type === "event" && f.event === "error")
                throw streamError(f, c);
        }
        if (c.status >= 400)
            throw callError(c.status, text, c.headers);
        if ((c.headers["content-type"] || "").includes("json") || /^[[{]/.test(text.trim())) {
            try {
                return JSON.parse(text);
            }
            catch { /* not JSON */ }
        }
        return text;
    }
    /** Calls a streaming route and yields its events, as AIAppClient.stream does. */
    async *stream(route, body, opts = {}) {
        const c = this.start(route, body, opts);
        let errText = "";
        for await (const f of c.frames()) {
            if (c.status >= 400) {
                if (f.type === "data")
                    errText += String(f.text ?? "");
                continue;
            }
            if (f.type === "data")
                yield { type: "text", text: String(f.text ?? "") };
            else if (f.type === "event" && f.event === "replace")
                yield { type: "replace", text: String(f.data ?? "") };
            else if (f.type === "event" && f.event === "end") {
                const m = f.data && typeof f.data === "object" ? f.data : {};
                yield { type: "end", metadata: m };
            }
            else if (f.type === "event" && f.event === "error")
                throw streamError(f, c);
        }
        if (c.status >= 400)
            throw callError(c.status, errText, c.headers);
    }
    /** Opens a live voice session (the app needs voice: and realtime:). Pass consent: true once the person agreed to voice.notice (and video: true once they agreed to video.notice too). */
    async talk(opts) {
        if (!this.voice)
            throw new AIAppError(404, "voice_off", "this app has no voice: in ai-app.yaml");
        if (opts.video && !this.video)
            throw new AIAppError(404, "video_off", "this app has no video: in ai-app.yaml");
        const s = new VoiceSession(this.sessionLink(this.voice.route), opts);
        await s.ready();
        return s;
    }
    /** Opens a live video session (the app needs video.model): send pictures with frame() or startCamera, ask with ask(). Pass consent: true once the person agreed to video.notice. */
    async watch(opts) {
        if (!this.video?.route)
            throw new AIAppError(404, "video_off", "this app has no video session: video.model in ai-app.yaml");
        const s = new VideoSession(this.sessionLink(this.video.route), opts);
        await s.ready();
        return s;
    }
    sessionLink(route) {
        return {
            voiceStart: (body, onFrame) => {
                const c = this.start(route, body, {});
                const done = (async () => {
                    let text = "";
                    try {
                        for await (const f of c.frames()) {
                            if (f.type === "data")
                                text += typeof f.text === "string" ? f.text : "";
                            else
                                onFrame(f);
                        }
                    }
                    catch (e) {
                        if (!(e instanceof AIAppError && e.code === "cancelled"))
                            throw e;
                        return { status: 200, text: "" }; // ended by end(): the summary came as voice.end or video.end
                    }
                    return { status: c.status, text };
                })();
                return { id: "c" + this.nextId, done };
            },
            voiceSend: (m) => this.send(m),
        };
    }
    /** Ends the session: the server stops its calls. */
    close() {
        this.closing = true;
        this.sendNow({ type: "bye" });
        this.link?.close();
        this.finish(new AIAppError(0, "closed", "the realtime connection was closed"));
    }
    start(route, body, opts) {
        if (this.state === "closed")
            throw new AIAppError(0, "closed", "the realtime connection is closed");
        const id = "c" + (++this.nextId);
        const c = new Call();
        this.calls.set(id, c);
        const m = { type: "call", id, route: route.startsWith("/") ? route : "/" + route,
            method: opts.method || "POST", headers: opts.headers };
        if (opts.query) {
            const q = new URLSearchParams();
            for (const [k, v] of Object.entries(opts.query))
                q.set(k, String(v));
            m.query = q.toString();
        }
        if (typeof body === "string")
            m.body_text = body;
        else if (body !== undefined)
            m.body = body;
        if (opts.signal) {
            if (opts.signal.aborted)
                throw new AIAppError(0, "cancelled", "the call was cancelled");
            opts.signal.addEventListener("abort", () => this.send({ type: "cancel", id }), { once: true });
        }
        this.send(m);
        return c;
    }
    send(m) {
        const text = JSON.stringify(m);
        if (this.state === "open" && this.link)
            this.link.send(text);
        else
            this.outbox.push(text); // sent once the connection is back
    }
    sendNow(m) {
        try {
            this.link?.send(JSON.stringify(m));
        }
        catch { /* the connection is gone */ }
    }
    setState(s, detail) {
        if (this.state === s)
            return;
        this.state = s;
        this.opts.onState?.(s, detail);
    }
    async connect(resuming) {
        const auth = await this.setup.auth();
        const onMessage = (text) => this.receive(text);
        const onClose = (code, reason) => this.dropped(code, reason);
        if ((this.opts.transport || "websocket") === "webrtc")
            this.link = await this.rtc(auth, resuming, onMessage, onClose);
        else
            this.link = this.ws(auth, resuming, onMessage, onClose);
    }
    ws(auth, resuming, onMessage, onClose) {
        const WS = this.opts.WebSocket || globalThis.WebSocket;
        if (!WS)
            throw new Error("no WebSocket available; pass one in RealtimeOptions.WebSocket");
        let url = this.setup.url.replace(/^http/, "ws");
        if (resuming)
            url += `?resume=${encodeURIComponent(this.session)}&last_seq=${this.lastSeq}`;
        const protocols = ["aiapp.v1"];
        if (auth)
            protocols.push("aiapp.bearer." + b64url(auth.replace(/^Bearer /, "")));
        const ws = new WS(url, protocols);
        let closed = false, wasOpen = false;
        const end = (code, reason) => { if (!closed) {
            closed = true;
            onClose(code, reason);
        } };
        ws.onopen = () => { wasOpen = true; };
        ws.onmessage = (ev) => onMessage(String(ev.data));
        ws.onclose = (ev) => end(ev.code, ev.reason);
        // Browsers follow a failed handshake with close; Node's WebSocket only reports the error.
        ws.onerror = () => { if (!wasOpen)
            end(1006, "could not connect"); };
        return { send: (t) => ws.send(t), close: () => ws.close(1000) };
    }
    async rtc(auth, resuming, onMessage, onClose) {
        const PC = this.opts.RTCPeerConnection || globalThis.RTCPeerConnection;
        if (!PC)
            throw new Error("no RTCPeerConnection available; pass one in RealtimeOptions.RTCPeerConnection");
        const pc = new PC();
        const dc = pc.createDataChannel("aiapp");
        let closed = false;
        const end = (code, reason) => { if (!closed) {
            closed = true;
            pc.close();
            onClose(code, reason);
        } };
        dc.onmessage = (ev) => onMessage(String(ev.data));
        dc.onclose = () => end(1006, "data channel closed");
        pc.onconnectionstatechange = () => { if (pc.connectionState === "failed")
            end(1006, "connection failed"); };
        await pc.setLocalDescription(await pc.createOffer());
        await new Promise((r) => {
            if (pc.iceGatheringState === "complete")
                return r();
            const t = setTimeout(r, 3000);
            pc.addEventListener("icegatheringstatechange", () => { if (pc.iceGatheringState === "complete") {
                clearTimeout(t);
                r();
            } });
        });
        const headers = { "Content-Type": "application/json" };
        if (auth)
            headers.Authorization = auth;
        const offer = { type: "offer", sdp: pc.localDescription?.sdp };
        if (resuming) {
            offer.resume = this.session;
            offer.last_seq = this.lastSeq;
        }
        const resp = await this.setup.fetch(this.setup.url + "/rtc", { method: "POST", headers, body: JSON.stringify(offer) });
        if (!resp.ok) {
            pc.close();
            let b = {};
            try {
                b = await resp.json();
            }
            catch { /* not JSON */ }
            throw new AIAppError(resp.status, b.error || "http_" + resp.status, b.message || "WebRTC was refused");
        }
        const answer = await resp.json();
        await pc.setRemoteDescription(answer);
        return { send: (t) => dc.send(t), close: () => end(1000, "closed") };
    }
    receive(text) {
        let f;
        try {
            f = JSON.parse(text);
        }
        catch {
            return;
        }
        if (f.type === "hello") {
            if (f.resume_failed)
                this.failAll(new AIAppError(0, "connection_lost", "the connection dropped and the server could not resume it"));
            if (!f.resumed)
                this.lastSeq = this.acked = Number(f.seq || 0);
            this.session = String(f.session);
            if (f.voice)
                this.voice = f.voice;
            if (f.video)
                this.video = f.video;
            this.resumeFor = Number(f.resume_seconds ?? 45);
            this.setState("open");
            for (const t of this.outbox.splice(0))
                this.link?.send(t);
            this.opened?.resolve();
            this.opened = undefined;
            return;
        }
        if (typeof f.seq === "number") {
            if (f.seq <= this.lastSeq)
                return; // already seen (sent again on a resume)
            this.lastSeq = f.seq;
            this.scheduleAck();
        }
        if (f.type === "bye") {
            this.closing = !!f.code && FINAL.has(Number(f.code));
            this.finish(new AIAppError(0, codeName(Number(f.code)), String(f.reason || "the server ended the connection")));
            return;
        }
        const c = f.id ? this.calls.get(f.id) : undefined;
        if (!c)
            return;
        if (f.type === "start") {
            c.status = Number(f.status);
            c.headers = f.headers || {};
        }
        c.push(f);
        if (f.type === "error" || f.type === "done") {
            c.done = true;
            this.calls.delete(f.id);
        }
    }
    scheduleAck() {
        if (this.lastSeq - this.acked >= 32) {
            this.ack();
            return;
        }
        if (!this.ackTimer)
            this.ackTimer = setTimeout(() => this.ack(), 500);
    }
    ack() {
        if (this.ackTimer)
            clearTimeout(this.ackTimer);
        this.ackTimer = undefined;
        if (this.state === "open" && this.lastSeq > this.acked) {
            this.acked = this.lastSeq;
            this.sendNow({ type: "ack", seq: this.acked });
        }
    }
    dropped(code, reason) {
        this.link = undefined;
        if (this.opened) { // never opened
            this.setState("closed", { code, reason });
            this.opened.reject(new AIAppError(code === 1006 ? 0 : code, "connect_failed", reason || "could not open the realtime connection (check the key, and that the app has realtime:)"));
            this.opened = undefined;
            return;
        }
        if (this.closing || FINAL.has(code) || this.opts.resume === false || !this.session) {
            this.finish(new AIAppError(0, codeName(code), reason || "the realtime connection closed"), { code, reason });
            return;
        }
        this.setState("reconnecting", { code, reason });
        void this.reconnect(Date.now() + this.resumeFor * 1000, 250);
    }
    async reconnect(until, wait) {
        if (this.closing)
            return;
        if (Date.now() > until) {
            this.finish(new AIAppError(0, "connection_lost", "the connection dropped and did not come back in time"));
            return;
        }
        await new Promise((r) => setTimeout(r, wait));
        try {
            await this.connect(true);
        }
        catch {
            void this.reconnect(until, Math.min(wait * 2, 4000));
        }
    }
    finish(err, detail) {
        if (this.ackTimer)
            clearTimeout(this.ackTimer);
        this.failAll(err);
        this.setState("closed", detail);
    }
    failAll(err) {
        for (const c of this.calls.values())
            c.fail(err);
        this.calls.clear();
    }
}
function b64url(s) {
    const bytes = new TextEncoder().encode(s);
    let bin = "";
    for (const b of bytes)
        bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function codeName(code) {
    switch (code) {
        case 4001: return "signed_out";
        case 4003: return "closed_by_admin";
        case 4004: return "not_resumed";
        case 1000: return "closed";
        case 1001: return "server_stopping";
    }
    return "connection_lost";
}
function callError(status, text, headers) {
    let code = "http_" + status, message = "", guardrail;
    try {
        const b = JSON.parse(text);
        code = b.error || code;
        message = b.message || "";
        guardrail = b.guardrail;
    }
    catch { /* not JSON */ }
    const ra = Number(headers["retry-after"]);
    return new AIAppError(status, code, message || code, headers["x-invocation-id"] || "", guardrail, ra > 0 ? ra : undefined);
}
function streamError(f, c) {
    const d = f.data;
    const code = (d && typeof d === "object" && d.error) || "stream_error";
    return new AIAppError(502, code, "the answer was cut off (" + code + ")", c.headers["x-invocation-id"] || "");
}
