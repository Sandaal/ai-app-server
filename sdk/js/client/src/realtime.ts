// A realtime connection to an app (ADR 0117): one WebSocket, or a WebRTC
// data channel, that carries many calls at once. Each call runs the app's
// route as an HTTP request would: same sign-in, limits and guardrails.
// When the network drops the connection resumes on its own and no output
// is lost or repeated; calls keep running on the server meanwhile.

import { VoiceSession } from "./voice.js";
import type { VoiceInfo, VoiceLink, VoiceOptions } from "./voice.js";
import { VideoSession } from "./video.js";
import type { VideoInfo, VideoOptions } from "./video.js";
import { AIAppError } from "./client.js";
import type { StreamEvent } from "./client.js";

export type RealtimeState = "connecting" | "open" | "reconnecting" | "closed";

export interface RealtimeOptions {
  /** websocket (default) or webrtc (the app needs realtime.webrtc and the server --realtime-udp). */
  transport?: "websocket" | "webrtc";
  /** Reconnect and resume after a dropped connection (default true). */
  resume?: boolean;
  /** Called when the connection's state changes. */
  onState?: (state: RealtimeState, detail?: { code?: number; reason?: string }) => void;
  /** WebSocket class to use (default: globalThis.WebSocket; Node 22 has one). */
  WebSocket?: typeof WebSocket;
  /** RTCPeerConnection class to use for webrtc (default: globalThis.RTCPeerConnection). */
  RTCPeerConnection?: typeof RTCPeerConnection;
}

export interface RealtimeCallOptions {
  method?: string;
  query?: Record<string, string | number | boolean>;
  headers?: Record<string, string>;
  /** Aborting it cancels the call on the server (barge-in). */
  signal?: AbortSignal;
}

/** What AIAppClient passes in. */
export interface RealtimeSetup {
  url: string; // http(s)://host/apps/APP/_realtime
  auth: () => Promise<string | undefined>; // "Bearer ..."
  fetch: typeof fetch;
}

interface Frame {
  type: string;
  seq?: number;
  id?: string;
  [k: string]: unknown;
}

interface Link {
  send(text: string): void;
  close(): void;
}

// Close codes after which the session is over (no resume).
const FINAL = new Set([1000, 4001, 4003, 4004]);

class Call {
  status = 0;
  headers: Record<string, string> = {};
  queue: Frame[] = [];
  wake?: () => void;
  failed?: AIAppError;
  done = false;
  push(f: Frame) { this.queue.push(f); this.wake?.(); }
  fail(e: AIAppError) { this.failed = e; this.done = true; this.wake?.(); }
  async *frames(): AsyncGenerator<Frame> {
    for (;;) {
      while (this.queue.length) {
        const f = this.queue.shift()!;
        if (f.type === "error") throw new AIAppError(0, String(f.error || "error"), String(f.message || ""));
        if (f.type === "done" && f.cancelled) throw new AIAppError(0, "cancelled", "the call was cancelled");
        yield f;
        if (f.type === "done") return;
      }
      if (this.failed) throw this.failed;
      if (this.done) return;
      await new Promise<void>((r) => { this.wake = r; });
      this.wake = undefined;
    }
  }
}

export class RealtimeConnection {
  /** The server's session id (it stays the same across a resume). */
  session = "";
  /** The app's live voice, when it has voice: show voice.notice before opening a session. */
  voice?: VoiceInfo;
  /** The app's live video, when it has video: show video.notice before sharing a camera or screen. */
  video?: VideoInfo;
  state: RealtimeState = "connecting";
  private link?: Link;
  private calls = new Map<string, Call>();
  private outbox: string[] = [];
  private lastSeq = 0;
  private acked = 0;
  private ackTimer?: ReturnType<typeof setTimeout>;
  private nextId = 0;
  private resumeFor = 45;
  private closing = false;
  private opened?: { resolve: () => void; reject: (e: Error) => void };

  constructor(private setup: RealtimeSetup, private opts: RealtimeOptions = {}) {}

  /** Opens the connection; resolves once the server has said hello. */
  async open(): Promise<this> {
    await new Promise<void>((resolve, reject) => {
      this.opened = { resolve, reject };
      this.connect(false).catch(reject);
    });
    return this;
  }

  /** Calls a route and resolves with its answer (JSON when the route answers JSON). */
  async call<T = unknown>(route: string, body?: unknown, opts: RealtimeCallOptions = {}): Promise<T> {
    const c = this.start(route, body, opts);
    let text = "";
    for await (const f of c.frames()) {
      if (f.type === "data") text += typeof f.text === "string" ? f.text : atob(String(f.b64 || ""));
      if (f.type === "event" && f.event === "replace") text = String(f.data ?? "");
      if (f.type === "event" && f.event === "error") throw streamError(f, c);
    }
    if (c.status >= 400) throw callError(c.status, text, c.headers);
    if ((c.headers["content-type"] || "").includes("json") || /^[[{]/.test(text.trim())) {
      try { return JSON.parse(text) as T; } catch { /* not JSON */ }
    }
    return text as T;
  }

  /** Calls a streaming route and yields its events, as AIAppClient.stream does. */
  async *stream(route: string, body?: unknown, opts: RealtimeCallOptions = {}): AsyncGenerator<StreamEvent, void, undefined> {
    const c = this.start(route, body, opts);
    let errText = "";
    for await (const f of c.frames()) {
      if (c.status >= 400) {
        if (f.type === "data") errText += String(f.text ?? "");
        continue;
      }
      if (f.type === "data") yield { type: "text", text: String(f.text ?? "") };
      else if (f.type === "event" && f.event === "replace") yield { type: "replace", text: String(f.data ?? "") };
      else if (f.type === "event" && f.event === "end") {
        const m = f.data && typeof f.data === "object" ? (f.data as Record<string, unknown>) : {};
        yield { type: "end", metadata: m };
      } else if (f.type === "event" && f.event === "error") throw streamError(f, c);
    }
    if (c.status >= 400) throw callError(c.status, errText, c.headers);
  }

  /** Opens a live voice session (the app needs voice: and realtime:). Pass consent: true once the person agreed to voice.notice (and video: true once they agreed to video.notice too). */
  async talk(opts: VoiceOptions): Promise<VoiceSession> {
    if (!this.voice) throw new AIAppError(404, "voice_off", "this app has no voice: in ai-app.yaml");
    if (opts.video && !this.video) throw new AIAppError(404, "video_off", "this app has no video: in ai-app.yaml");
    const s = new VoiceSession(this.sessionLink(this.voice.route), opts);
    await s.ready();
    return s;
  }

  /** Opens a live video session (the app needs video.model): send pictures with frame() or startCamera, ask with ask(). Pass consent: true once the person agreed to video.notice. */
  async watch(opts: VideoOptions): Promise<VideoSession> {
    if (!this.video?.route) throw new AIAppError(404, "video_off", "this app has no video session: video.model in ai-app.yaml");
    const s = new VideoSession(this.sessionLink(this.video.route), opts);
    await s.ready();
    return s;
  }

  private sessionLink(route: string): VoiceLink {
    return {
      voiceStart: (body, onFrame) => {
        const c = this.start(route, body, {});
        const done = (async () => {
          let text = "";
          try {
            for await (const f of c.frames()) {
              if (f.type === "data") text += typeof f.text === "string" ? f.text : "";
              else onFrame(f);
            }
          } catch (e) {
            if (!(e instanceof AIAppError && e.code === "cancelled")) throw e;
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
  close(): void {
    this.closing = true;
    this.sendNow({ type: "bye" });
    this.link?.close();
    this.finish(new AIAppError(0, "closed", "the realtime connection was closed"));
  }

  private start(route: string, body: unknown, opts: RealtimeCallOptions): Call {
    if (this.state === "closed") throw new AIAppError(0, "closed", "the realtime connection is closed");
    const id = "c" + (++this.nextId);
    const c = new Call();
    this.calls.set(id, c);
    const m: Record<string, unknown> = { type: "call", id, route: route.startsWith("/") ? route : "/" + route,
      method: opts.method || "POST", headers: opts.headers };
    if (opts.query) {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(opts.query)) q.set(k, String(v));
      m.query = q.toString();
    }
    if (typeof body === "string") m.body_text = body;
    else if (body !== undefined) m.body = body;
    if (opts.signal) {
      if (opts.signal.aborted) throw new AIAppError(0, "cancelled", "the call was cancelled");
      opts.signal.addEventListener("abort", () => this.send({ type: "cancel", id }), { once: true });
    }
    this.send(m);
    return c;
  }

  private send(m: Record<string, unknown>) {
    const text = JSON.stringify(m);
    if (this.state === "open" && this.link) this.link.send(text);
    else this.outbox.push(text); // sent once the connection is back
  }

  private sendNow(m: Record<string, unknown>) {
    try { this.link?.send(JSON.stringify(m)); } catch { /* the connection is gone */ }
  }

  private setState(s: RealtimeState, detail?: { code?: number; reason?: string }) {
    if (this.state === s) return;
    this.state = s;
    this.opts.onState?.(s, detail);
  }

  private async connect(resuming: boolean): Promise<void> {
    const auth = await this.setup.auth();
    const onMessage = (text: string) => this.receive(text);
    const onClose = (code: number, reason: string) => this.dropped(code, reason);
    if ((this.opts.transport || "websocket") === "webrtc") this.link = await this.rtc(auth, resuming, onMessage, onClose);
    else this.link = this.ws(auth, resuming, onMessage, onClose);
  }

  private ws(auth: string | undefined, resuming: boolean, onMessage: (t: string) => void,
    onClose: (code: number, reason: string) => void): Link {
    const WS = this.opts.WebSocket || (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
    if (!WS) throw new Error("no WebSocket available; pass one in RealtimeOptions.WebSocket");
    let url = this.setup.url.replace(/^http/, "ws");
    if (resuming) url += `?resume=${encodeURIComponent(this.session)}&last_seq=${this.lastSeq}`;
    const protocols = ["aiapp.v1"];
    if (auth) protocols.push("aiapp.bearer." + b64url(auth.replace(/^Bearer /, "")));
    const ws = new WS(url, protocols);
    let closed = false, wasOpen = false;
    const end = (code: number, reason: string) => { if (!closed) { closed = true; onClose(code, reason); } };
    ws.onopen = () => { wasOpen = true; };
    ws.onmessage = (ev: MessageEvent) => onMessage(String(ev.data));
    ws.onclose = (ev: CloseEvent) => end(ev.code, ev.reason);
    // Browsers follow a failed handshake with close; Node's WebSocket only reports the error.
    ws.onerror = () => { if (!wasOpen) end(1006, "could not connect"); };
    return { send: (t) => ws.send(t), close: () => ws.close(1000) };
  }

  private async rtc(auth: string | undefined, resuming: boolean, onMessage: (t: string) => void,
    onClose: (code: number, reason: string) => void): Promise<Link> {
    const PC = this.opts.RTCPeerConnection || (globalThis as { RTCPeerConnection?: typeof RTCPeerConnection }).RTCPeerConnection;
    if (!PC) throw new Error("no RTCPeerConnection available; pass one in RealtimeOptions.RTCPeerConnection");
    const pc = new PC();
    const dc = pc.createDataChannel("aiapp");
    let closed = false;
    const end = (code: number, reason: string) => { if (!closed) { closed = true; pc.close(); onClose(code, reason); } };
    dc.onmessage = (ev: MessageEvent) => onMessage(String(ev.data));
    dc.onclose = () => end(1006, "data channel closed");
    pc.onconnectionstatechange = () => { if (pc.connectionState === "failed") end(1006, "connection failed"); };
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise<void>((r) => {
      if (pc.iceGatheringState === "complete") return r();
      const t = setTimeout(r, 3000);
      pc.addEventListener("icegatheringstatechange", () => { if (pc.iceGatheringState === "complete") { clearTimeout(t); r(); } });
    });
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (auth) headers.Authorization = auth;
    const offer: Record<string, unknown> = { type: "offer", sdp: pc.localDescription?.sdp };
    if (resuming) { offer.resume = this.session; offer.last_seq = this.lastSeq; }
    const resp = await this.setup.fetch(this.setup.url + "/rtc", { method: "POST", headers, body: JSON.stringify(offer) });
    if (!resp.ok) {
      pc.close();
      let b: { error?: string; message?: string } = {};
      try { b = await resp.json(); } catch { /* not JSON */ }
      throw new AIAppError(resp.status, b.error || "http_" + resp.status, b.message || "WebRTC was refused");
    }
    const answer = await resp.json() as { type: RTCSdpType; sdp: string };
    await pc.setRemoteDescription(answer);
    return { send: (t) => dc.send(t), close: () => end(1000, "closed") };
  }

  private receive(text: string) {
    let f: Frame;
    try { f = JSON.parse(text); } catch { return; }
    if (f.type === "hello") {
      if (f.resume_failed) this.failAll(new AIAppError(0, "connection_lost", "the connection dropped and the server could not resume it"));
      if (!f.resumed) this.lastSeq = this.acked = Number(f.seq || 0);
      this.session = String(f.session);
      if (f.voice) this.voice = f.voice as VoiceInfo;
      if (f.video) this.video = f.video as VideoInfo;
      this.resumeFor = Number(f.resume_seconds ?? 45);
      this.setState("open");
      for (const t of this.outbox.splice(0)) this.link?.send(t);
      this.opened?.resolve();
      this.opened = undefined;
      return;
    }
    if (typeof f.seq === "number") {
      if (f.seq <= this.lastSeq) return; // already seen (sent again on a resume)
      this.lastSeq = f.seq;
      this.scheduleAck();
    }
    if (f.type === "bye") {
      this.closing = !!f.code && FINAL.has(Number(f.code));
      this.finish(new AIAppError(0, codeName(Number(f.code)), String(f.reason || "the server ended the connection")));
      return;
    }
    const c = f.id ? this.calls.get(f.id) : undefined;
    if (!c) return;
    if (f.type === "start") {
      c.status = Number(f.status);
      c.headers = (f.headers as Record<string, string>) || {};
    }
    c.push(f);
    if (f.type === "error" || f.type === "done") {
      c.done = true;
      this.calls.delete(f.id!);
    }
  }

  private scheduleAck() {
    if (this.lastSeq - this.acked >= 32) { this.ack(); return; }
    if (!this.ackTimer) this.ackTimer = setTimeout(() => this.ack(), 500);
  }

  private ack() {
    if (this.ackTimer) clearTimeout(this.ackTimer);
    this.ackTimer = undefined;
    if (this.state === "open" && this.lastSeq > this.acked) {
      this.acked = this.lastSeq;
      this.sendNow({ type: "ack", seq: this.acked });
    }
  }

  private dropped(code: number, reason: string) {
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

  private async reconnect(until: number, wait: number) {
    if (this.closing) return;
    if (Date.now() > until) {
      this.finish(new AIAppError(0, "connection_lost", "the connection dropped and did not come back in time"));
      return;
    }
    await new Promise((r) => setTimeout(r, wait));
    try {
      await this.connect(true);
    } catch {
      void this.reconnect(until, Math.min(wait * 2, 4000));
    }
  }

  private finish(err: AIAppError, detail?: { code?: number; reason?: string }) {
    if (this.ackTimer) clearTimeout(this.ackTimer);
    this.failAll(err);
    this.setState("closed", detail);
  }

  private failAll(err: AIAppError) {
    for (const c of this.calls.values()) c.fail(err);
    this.calls.clear();
  }
}

function b64url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function codeName(code: number): string {
  switch (code) {
    case 4001: return "signed_out";
    case 4003: return "closed_by_admin";
    case 4004: return "not_resumed";
    case 1000: return "closed";
    case 1001: return "server_stopping";
  }
  return "connection_lost";
}

function callError(status: number, text: string, headers: Record<string, string>): AIAppError {
  let code = "http_" + status, message = "", guardrail: string | undefined;
  try {
    const b = JSON.parse(text);
    code = b.error || code; message = b.message || ""; guardrail = b.guardrail;
  } catch { /* not JSON */ }
  const ra = Number(headers["retry-after"]);
  return new AIAppError(status, code, message || code, headers["x-invocation-id"] || "", guardrail, ra > 0 ? ra : undefined);
}

function streamError(f: Frame, c: Call): AIAppError {
  const d = f.data as { error?: string } | string | undefined;
  const code = (d && typeof d === "object" && d.error) || "stream_error";
  return new AIAppError(502, code, "the answer was cut off (" + code + ")", c.headers["x-invocation-id"] || "");
}
