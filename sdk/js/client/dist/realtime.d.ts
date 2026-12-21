import { VoiceSession } from "./voice.js";
import type { VoiceInfo, VoiceOptions } from "./voice.js";
import { VideoSession } from "./video.js";
import type { VideoInfo, VideoOptions } from "./video.js";
import type { StreamEvent } from "./client.js";
export type RealtimeState = "connecting" | "open" | "reconnecting" | "closed";
export interface RealtimeOptions {
    /** websocket (default) or webrtc (the app needs realtime.webrtc and the server --realtime-udp). */
    transport?: "websocket" | "webrtc";
    /** Reconnect and resume after a dropped connection (default true). */
    resume?: boolean;
    /** Called when the connection's state changes. */
    onState?: (state: RealtimeState, detail?: {
        code?: number;
        reason?: string;
    }) => void;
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
    url: string;
    auth: () => Promise<string | undefined>;
    fetch: typeof fetch;
}
export declare class RealtimeConnection {
    private setup;
    private opts;
    /** The server's session id (it stays the same across a resume). */
    session: string;
    /** The app's live voice, when it has voice: show voice.notice before opening a session. */
    voice?: VoiceInfo;
    /** The app's live video, when it has video: show video.notice before sharing a camera or screen. */
    video?: VideoInfo;
    state: RealtimeState;
    private link?;
    private calls;
    private outbox;
    private lastSeq;
    private acked;
    private ackTimer?;
    private nextId;
    private resumeFor;
    private closing;
    private opened?;
    constructor(setup: RealtimeSetup, opts?: RealtimeOptions);
    /** Opens the connection; resolves once the server has said hello. */
    open(): Promise<this>;
    /** Calls a route and resolves with its answer (JSON when the route answers JSON). */
    call<T = unknown>(route: string, body?: unknown, opts?: RealtimeCallOptions): Promise<T>;
    /** Calls a streaming route and yields its events, as AIAppClient.stream does. */
    stream(route: string, body?: unknown, opts?: RealtimeCallOptions): AsyncGenerator<StreamEvent, void, undefined>;
    /** Opens a live voice session (the app needs voice: and realtime:). Pass consent: true once the person agreed to voice.notice (and video: true once they agreed to video.notice too). */
    talk(opts: VoiceOptions): Promise<VoiceSession>;
    /** Opens a live video session (the app needs video.model): send pictures with frame() or startCamera, ask with ask(). Pass consent: true once the person agreed to video.notice. */
    watch(opts: VideoOptions): Promise<VideoSession>;
    private sessionLink;
    /** Ends the session: the server stops its calls. */
    close(): void;
    private start;
    private send;
    private sendNow;
    private setState;
    private connect;
    private ws;
    private rtc;
    private receive;
    private scheduleAck;
    private ack;
    private dropped;
    private reconnect;
    private finish;
    private failAll;
}
