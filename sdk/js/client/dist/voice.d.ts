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
    onReady?(info: {
        check: "before" | "during";
        rate: number;
        max_minutes: number;
        tools: number;
    }): void;
    /** Answer audio: play it in order. */
    onAudio?(pcm: Int16Array, item: string): void;
    onTranscript?(t: VoiceTranscript): void;
    /** Stop playing at once: the person interrupted, or a guardrail blocked the answer. */
    onStop?(reason: "interrupted" | "blocked", item: string): void;
    onBlocked?(b: {
        role: "caller" | "assistant";
        guard: string;
        message: string;
    }): void;
    onDelay?(ms: number): void;
    onTool?(name: string): void;
    /** The person's words couldn't be made out. */
    onUnheard?(): void;
    onError?(e: {
        error: string;
        message: string;
    }): void;
}
export interface VoiceOptions extends VoiceHandlers {
    /** The person has seen the notice and agreed. Required. */
    consent: boolean;
    /** The person also agreed to the video notice (connection.video.notice): frame() may send pictures, and the newest goes with each turn. */
    video?: boolean;
}
/** The parts of a realtime connection a voice session uses. */
export interface VoiceLink {
    voiceStart(body: unknown, onFrame: (f: Record<string, unknown>) => void): {
        id: string;
        done: Promise<{
            status: number;
            text: string;
        }>;
    };
    voiceSend(m: Record<string, unknown>): void;
}
/** One voice session. End it with end(); ended resolves with its summary. */
export declare class VoiceSession {
    private link;
    readonly id: string;
    /** Resolves when the session ends, with what it did and cost. */
    readonly ended: Promise<VoiceSummary>;
    private readyWait;
    constructor(link: VoiceLink, opts: VoiceOptions);
    /** Resolves once the speech model is ready to listen. */
    ready(): Promise<void>;
    /** Sends the person's audio: 16-bit mono PCM at 24 kHz. */
    send(pcm: Int16Array | ArrayBuffer): void;
    /** A typed turn instead of speech. It is checked before the model answers. */
    say(text: string): void;
    /** Tells the server how much of an answer was played, so an interruption cuts the model's copy there. */
    played(item: string, ms: number): void;
    /** Sends a picture from the camera or screen (JPEG, PNG or WebP): the newest goes with the next turn. Needs video: true. */
    frame(picture: Uint8Array | ArrayBuffer): void;
    /** Ends the session. */
    end(): void;
}
export declare function toBase64(b: Uint8Array): string;
/** Sends the microphone to a voice session (in a browser). Call stop() to release it. */
export declare function startMicrophone(session: VoiceSession, rate?: number): Promise<{
    stop(): void;
}>;
/** Plays a voice session's answers (in a browser), stops at once when told to, and reports what was heard. */
export declare class VoicePlayer {
    private rate;
    private ctx;
    private next;
    private sources;
    private items;
    constructor(rate?: number);
    play(pcm: Int16Array, item: string): void;
    /** Stops playing; returns how many ms of item were heard. */
    stop(item: string): number;
    close(): void;
}
