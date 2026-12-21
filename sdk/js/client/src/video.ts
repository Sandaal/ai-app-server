// Live video (ADR 0126): pictures from a camera or screen, read by one of the
// app's models. In a video session, questions about them are answered and,
// with the app's watch:, the model speaks up when it sees what it watches
// for. In a voice session opened with video: true, the newest picture goes
// with each turn.
import { AIAppError } from "./client.js";
import { toBase64 } from "./voice.js";
import type { VoiceLink } from "./voice.js";

export interface VideoInfo {
  /** Show this to the person; share only once they agree. */
  notice: string;
  /** The largest picture the server takes. */
  max_frame_kb: number;
  /** Pictures can also go with a voice session (talk({ video: true })). */
  with_voice: boolean;
  /** Set when the app offers video sessions (video.model): watch(). */
  route?: string;
  watch?: boolean;
  every?: number;
  max_minutes?: number;
}

export interface VideoSummary {
  seconds: number;
  frames: number;
  questions: number;
  answers: number;
  looks: number;
  alerts: number;
  blocked: number;
  /** Median time from a question to its answer. */
  delay_ms: number;
  delays_ms: number[];
  /** Median time from a picture arriving to the alert it raised. */
  alert_delay_ms: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  reason: string;
  kept?: string[];
}

export interface VideoHandlers {
  onReady?(info: { watch: boolean; every: number; max_minutes: number; max_frame_kb: number }): void;
  onAnswer?(text: string, delayMs: number): void;
  /** The model saw what the app watches for. */
  onAlert?(text: string, delayMs: number): void;
  onBlocked?(b: { role: "caller" | "assistant" | "alert"; guard: string; message: string }): void;
  onError?(e: { error: string; message: string }): void;
}

export interface VideoOptions extends VideoHandlers {
  /** The person has seen the notice and agreed. Required. */
  consent: boolean;
}

/** One video session. End it with end(); ended resolves with its summary. */
export class VideoSession {
  readonly id: string;
  readonly ended: Promise<VideoSummary>;
  private readyWait: Promise<void>;

  constructor(private link: VoiceLink, opts: VideoOptions) {
    if (!opts.consent) throw new AIAppError(428, "consent_required", "show the person the notice (connection.video.notice) and pass consent: true once they agree");
    let ready!: () => void;
    let failed!: (e: Error) => void;
    this.readyWait = new Promise<void>((res, rej) => { ready = res; failed = rej; });
    let summary: VideoSummary | undefined;
    const started = link.voiceStart({ consent: true }, (f) => {
      switch (f.type) {
        case "video.ready": opts.onReady?.(f as never); ready(); break;
        case "video.answer": opts.onAnswer?.(String(f.text), Number(f.delay_ms)); break;
        case "video.alert": opts.onAlert?.(String(f.text), Number(f.delay_ms)); break;
        case "video.blocked": opts.onBlocked?.(f as never); break;
        case "video.error": opts.onError?.({ error: String(f.error), message: String(f.message) }); break;
        case "video.end": summary = f as unknown as VideoSummary; break;
      }
    });
    this.id = started.id;
    this.ended = started.done.then(({ status, text }) => {
      if (status >= 400) {
        let e: { error?: string; message?: string } = {};
        try { e = JSON.parse(text); } catch { /* not JSON */ }
        const err = new AIAppError(status, e.error || "video_failed", e.message || text);
        failed(err);
        throw err;
      }
      if (!summary) { try { summary = JSON.parse(text); } catch { /* no summary */ } }
      return summary as VideoSummary;
    });
    this.ended.catch(() => { /* reported through ended and ready */ });
  }

  /** Resolves once the session is open. */
  ready(): Promise<void> { return this.readyWait; }

  /** Sends a picture (JPEG, PNG or WebP). The server keeps the newest. */
  frame(picture: Uint8Array | ArrayBuffer): void { this.link.voiceSend({ type: "video.frame", id: this.id, image: toBase64(picture instanceof Uint8Array ? picture : new Uint8Array(picture)) }); }

  /** Asks about what the camera or screen shows now. The answer comes to onAnswer. */
  ask(text: string): void { this.link.voiceSend({ type: "video.ask", id: this.id, text }); }

  /** Ends the session. */
  end(): void { this.link.voiceSend({ type: "cancel", id: this.id }); }
}

export interface CameraOptions {
  /** Share the screen instead of the camera. */
  screen?: boolean;
  /** Time between pictures, in ms (default 1000). */
  every?: number;
  /** The longest side of a picture, in pixels (default 768). */
  maxSide?: number;
  /** JPEG quality, 0 to 1 (default 0.7). */
  quality?: number;
}

/** Sends pictures from the camera or screen to a video or voice session (in a browser). Call stop() to release it. */
export async function startCamera(session: { frame(p: Uint8Array): void }, o: CameraOptions = {}): Promise<{ stop(): void; stream: MediaStream }> {
  const stream = o.screen
    ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
    : await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 } }, audio: false });
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  await video.play();
  const canvas = document.createElement("canvas");
  const max = o.maxSide || 768;
  let busy = false;
  const timer = setInterval(() => {
    if (busy || !video.videoWidth) return;
    const scale = Math.min(1, max / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
    busy = true;
    canvas.toBlob(async (b) => {
      try { if (b) session.frame(new Uint8Array(await b.arrayBuffer())); } finally { busy = false; }
    }, "image/jpeg", o.quality ?? 0.7);
  }, o.every || 1000);
  return { stream, stop() { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); video.srcObject = null; } };
}
