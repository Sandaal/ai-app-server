// Live voice (ADR 0125): a person talks with the app's speech model over the
// realtime connection. The server signs every turn in, checks guardrails on
// the transcript as it is spoken, and cuts the answer when the person talks
// over it. Audio is 16-bit mono PCM at 24 kHz both ways.

import { AIAppError } from "./client.js";

/** What the server says about the app's voice, before a session opens. */
export interface VoiceInfo {
  route: string;
  /** Show this to the person; open the session only once they agree. */
  notice: string;
  rate: number;
  format: "pcm16";
  translate?: string;
  max_minutes: number;
}

export interface VoiceTranscript {
  role: "caller" | "assistant";
  /** The whole line (caller lines), or */
  text?: string;
  /** a piece of the answer as it is spoken. */
  delta?: string;
  item?: string;
  final?: boolean;
}

export interface VoiceSummary {
  seconds: number;
  turns: number;
  blocked: number;
  tools: number;
  /** Median delay from the end of the person's turn to the first audio of the answer. */
  delay_ms: number;
  delays_ms: number[];
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  reason: string;
  kept?: string[];
  /** Pictures sent, and how many the model was given (live video). */
  frames?: number;
  frames_seen?: number;
}

export interface VoiceHandlers {
  onReady?(info: { check: "before" | "during"; rate: number; max_minutes: number; tools: number }): void;
  /** Answer audio: play it in order. */
  onAudio?(pcm: Int16Array, item: string): void;
  onTranscript?(t: VoiceTranscript): void;
  /** Stop playing at once: the person interrupted, or a guardrail blocked the answer. */
  onStop?(reason: "interrupted" | "blocked", item: string): void;
  onBlocked?(b: { role: "caller" | "assistant"; guard: string; message: string }): void;
  onDelay?(ms: number): void;
  onTool?(name: string): void;
  /** The person's words couldn't be made out. */
  onUnheard?(): void;
  onError?(e: { error: string; message: string }): void;
}

export interface VoiceOptions extends VoiceHandlers {
  /** The person has seen the notice and agreed. Required. */
  consent: boolean;
  /** The person also agreed to the video notice (connection.video.notice): frame() may send pictures, and the newest goes with each turn. */
  video?: boolean;
}

/** The parts of a realtime connection a voice session uses. */
export interface VoiceLink {
  voiceStart(body: unknown, onFrame: (f: Record<string, unknown>) => void): { id: string; done: Promise<{ status: number; text: string }> };
  voiceSend(m: Record<string, unknown>): void;
}

/** One voice session. End it with end(); ended resolves with its summary. */
export class VoiceSession {
  readonly id: string;
  /** Resolves when the session ends, with what it did and cost. */
  readonly ended: Promise<VoiceSummary>;
  private readyWait: Promise<void>;

  constructor(private link: VoiceLink, opts: VoiceOptions) {
    if (!opts.consent) throw new AIAppError(428, "consent_required", "show the person the notice (connection.voice.notice) and pass consent: true once they agree");
    let ready!: () => void;
    let failed!: (e: Error) => void;
    this.readyWait = new Promise<void>((res, rej) => { ready = res; failed = rej; });
    let summary: VoiceSummary | undefined;
    const started = link.voiceStart(opts.video ? { consent: true, video: true } : { consent: true }, (f) => {
      switch (f.type) {
        case "voice.ready": opts.onReady?.(f as never); ready(); break;
        case "voice.audio": opts.onAudio?.(fromBase64(String(f.audio)), String(f.item || "")); break;
        case "voice.transcript": opts.onTranscript?.(f as unknown as VoiceTranscript); break;
        case "voice.stop": opts.onStop?.(f.reason as "interrupted" | "blocked", String(f.item || "")); break;
        case "voice.blocked": opts.onBlocked?.(f as never); break;
        case "voice.delay": opts.onDelay?.(Number(f.ms)); break;
        case "voice.tool": opts.onTool?.(String(f.name)); break;
        case "voice.unheard": opts.onUnheard?.(); break;
        case "voice.error": opts.onError?.({ error: String(f.error), message: String(f.message) }); break;
        case "voice.end": summary = f as unknown as VoiceSummary; break;
      }
    });
    this.id = started.id;
    this.ended = started.done.then(({ status, text }) => {
      if (status >= 400) {
        let e: { error?: string; message?: string } = {};
        try { e = JSON.parse(text); } catch { /* not JSON */ }
        const err = new AIAppError(status, e.error || "voice_failed", e.message || text);
        failed(err);
        throw err;
      }
      if (!summary) { try { summary = JSON.parse(text); } catch { /* no summary */ } }
      return summary as VoiceSummary;
    });
    this.ended.catch(() => { /* reported through ended and ready */ });
  }

  /** Resolves once the speech model is ready to listen. */
  ready(): Promise<void> { return this.readyWait; }

  /** Sends the person's audio: 16-bit mono PCM at 24 kHz. */
  send(pcm: Int16Array | ArrayBuffer): void {
    const bytes = pcm instanceof Int16Array ? new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength) : new Uint8Array(pcm);
    for (let i = 0; i < bytes.length; i += 96000) { // at most 2 s a message
      this.link.voiceSend({ type: "voice.audio", id: this.id, audio: toBase64(bytes.subarray(i, i + 96000)) });
    }
  }

  /** A typed turn instead of speech. It is checked before the model answers. */
  say(text: string): void { this.link.voiceSend({ type: "voice.text", id: this.id, text }); }

  /** Tells the server how much of an answer was played, so an interruption cuts the model's copy there. */
  played(item: string, ms: number): void { this.link.voiceSend({ type: "voice.played", id: this.id, item, ms: Math.max(0, Math.round(ms)) }); }

  /** Sends a picture from the camera or screen (JPEG, PNG or WebP): the newest goes with the next turn. Needs video: true. */
  frame(picture: Uint8Array | ArrayBuffer): void { this.link.voiceSend({ type: "video.frame", id: this.id, image: toBase64(picture instanceof Uint8Array ? picture : new Uint8Array(picture)) }); }

  /** Ends the session. */
  end(): void { this.link.voiceSend({ type: "cancel", id: this.id }); }
}

export function toBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(s: string): Int16Array {
  const bin = atob(s);
  const b = new Uint8Array(bin.length - (bin.length % 2));
  for (let i = 0; i < b.length; i++) b[i] = bin.charCodeAt(i);
  return new Int16Array(b.buffer);
}

// ---- In a browser: microphone and speaker ----

const WORKLET = `class P extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c){const o=new Int16Array(c.length);for(let k=0;k<c.length;k++){const v=Math.max(-1,Math.min(1,c[k]));o[k]=v<0?v*32768:v*32767}this.port.postMessage(o,[o.buffer])}return true}}registerProcessor("aiapp-mic",P)`;

/** Sends the microphone to a voice session (in a browser). Call stop() to release it. */
export async function startMicrophone(session: VoiceSession, rate = 24000): Promise<{ stop(): void }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  const ctx = new AudioContext({ sampleRate: rate }); // the browser resamples the microphone
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
  await ctx.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const node = new AudioWorkletNode(ctx, "aiapp-mic");
  let pending: Int16Array[] = [];
  let n = 0;
  node.port.onmessage = (e: MessageEvent<Int16Array>) => { // about 100 ms a message
    pending.push(e.data); n += e.data.length;
    if (n >= rate / 10) {
      const out = new Int16Array(n);
      let o = 0;
      for (const p of pending) { out.set(p, o); o += p.length; }
      pending = []; n = 0;
      session.send(out);
    }
  };
  ctx.createMediaStreamSource(stream).connect(node);
  return { stop() { stream.getTracks().forEach((t) => t.stop()); void ctx.close(); } };
}

/** Plays a voice session's answers (in a browser), stops at once when told to, and reports what was heard. */
export class VoicePlayer {
  private ctx: AudioContext;
  private next = 0;
  private sources: AudioBufferSourceNode[] = [];
  private items = new Map<string, number>(); // item -> when its audio started playing

  constructor(private rate = 24000) { this.ctx = new AudioContext({ sampleRate: rate }); }

  play(pcm: Int16Array, item: string): void {
    const buf = this.ctx.createBuffer(1, pcm.length, this.rate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.ctx.destination);
    const at = Math.max(this.ctx.currentTime, this.next);
    if (!this.items.has(item)) this.items.set(item, at);
    src.start(at);
    this.next = at + buf.duration;
    this.sources.push(src);
    src.onended = () => { this.sources = this.sources.filter((s) => s !== src); };
  }

  /** Stops playing; returns how many ms of item were heard. */
  stop(item: string): number {
    for (const s of this.sources) { try { s.stop(); } catch { /* already stopped */ } }
    this.sources = [];
    const began = this.items.get(item);
    this.next = this.ctx.currentTime;
    return began === undefined ? 0 : Math.max(0, (this.ctx.currentTime - began) * 1000);
  }

  close(): void { void this.ctx.close(); }
}
