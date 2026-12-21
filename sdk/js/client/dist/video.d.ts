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
    onReady?(info: {
        watch: boolean;
        every: number;
        max_minutes: number;
        max_frame_kb: number;
    }): void;
    onAnswer?(text: string, delayMs: number): void;
    /** The model saw what the app watches for. */
    onAlert?(text: string, delayMs: number): void;
    onBlocked?(b: {
        role: "caller" | "assistant" | "alert";
        guard: string;
        message: string;
    }): void;
    onError?(e: {
        error: string;
        message: string;
    }): void;
}
export interface VideoOptions extends VideoHandlers {
    /** The person has seen the notice and agreed. Required. */
    consent: boolean;
}
/** One video session. End it with end(); ended resolves with its summary. */
export declare class VideoSession {
    private link;
    readonly id: string;
    readonly ended: Promise<VideoSummary>;
    private readyWait;
    constructor(link: VoiceLink, opts: VideoOptions);
    /** Resolves once the session is open. */
    ready(): Promise<void>;
    /** Sends a picture (JPEG, PNG or WebP). The server keeps the newest. */
    frame(picture: Uint8Array | ArrayBuffer): void;
    /** Asks about what the camera or screen shows now. The answer comes to onAnswer. */
    ask(text: string): void;
    /** Ends the session. */
    end(): void;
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
export declare function startCamera(session: {
    frame(p: Uint8Array): void;
}, o?: CameraOptions): Promise<{
    stop(): void;
    stream: MediaStream;
}>;
