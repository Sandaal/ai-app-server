// Live video (ADR 0126): pictures from a camera or screen, read by one of the
// app's models. In a video session, questions about them are answered and,
// with the app's watch:, the model speaks up when it sees what it watches
// for. In a voice session opened with video: true, the newest picture goes
// with each turn.
import { AIAppError } from "./client.js";
import { toBase64 } from "./voice.js";
/** One video session. End it with end(); ended resolves with its summary. */
export class VideoSession {
    constructor(link, opts) {
        this.link = link;
        if (!opts.consent)
            throw new AIAppError(428, "consent_required", "show the person the notice (connection.video.notice) and pass consent: true once they agree");
        let ready;
        let failed;
        this.readyWait = new Promise((res, rej) => { ready = res; failed = rej; });
        let summary;
        const started = link.voiceStart({ consent: true }, (f) => {
            switch (f.type) {
                case "video.ready":
                    opts.onReady?.(f);
                    ready();
                    break;
                case "video.answer":
                    opts.onAnswer?.(String(f.text), Number(f.delay_ms));
                    break;
                case "video.alert":
                    opts.onAlert?.(String(f.text), Number(f.delay_ms));
                    break;
                case "video.blocked":
                    opts.onBlocked?.(f);
                    break;
                case "video.error":
                    opts.onError?.({ error: String(f.error), message: String(f.message) });
                    break;
                case "video.end":
                    summary = f;
                    break;
            }
        });
        this.id = started.id;
        this.ended = started.done.then(({ status, text }) => {
            if (status >= 400) {
                let e = {};
                try {
                    e = JSON.parse(text);
                }
                catch { /* not JSON */ }
                const err = new AIAppError(status, e.error || "video_failed", e.message || text);
                failed(err);
                throw err;
            }
            if (!summary) {
                try {
                    summary = JSON.parse(text);
                }
                catch { /* no summary */ }
            }
            return summary;
        });
        this.ended.catch(() => { });
    }
    /** Resolves once the session is open. */
    ready() { return this.readyWait; }
    /** Sends a picture (JPEG, PNG or WebP). The server keeps the newest. */
    frame(picture) { this.link.voiceSend({ type: "video.frame", id: this.id, image: toBase64(picture instanceof Uint8Array ? picture : new Uint8Array(picture)) }); }
    /** Asks about what the camera or screen shows now. The answer comes to onAnswer. */
    ask(text) { this.link.voiceSend({ type: "video.ask", id: this.id, text }); }
    /** Ends the session. */
    end() { this.link.voiceSend({ type: "cancel", id: this.id }); }
}
/** Sends pictures from the camera or screen to a video or voice session (in a browser). Call stop() to release it. */
export async function startCamera(session, o = {}) {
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
        if (busy || !video.videoWidth)
            return;
        const scale = Math.min(1, max / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
        busy = true;
        canvas.toBlob(async (b) => {
            try {
                if (b)
                    session.frame(new Uint8Array(await b.arrayBuffer()));
            }
            finally {
                busy = false;
            }
        }, "image/jpeg", o.quality ?? 0.7);
    }, o.every || 1000);
    return { stream, stop() { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); video.srcObject = null; } };
}
