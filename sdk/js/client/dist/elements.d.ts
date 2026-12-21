import { AIAppClient, type Approval, type ChatResult, type Citation, type Page } from "./client.js";
/** Shared attributes: app, base-url, api-key; property tokenProvider for sign-in tokens. */
declare abstract class AIAppElement extends HTMLElement {
    static get observedAttributes(): string[];
    protected root: ShadowRoot;
    private _client?;
    /** Returns a sign-in access token (e.g. from MSAL); used instead of api-key. */
    tokenProvider?: () => string | undefined | Promise<string | undefined>;
    /** fetch to use (tests, proxies). */
    fetchImpl?: typeof fetch;
    constructor();
    attributeChangedCallback(): void;
    get client(): AIAppClient;
    protected emit(name: string, detail: unknown): void;
    protected errorText(e: unknown): string;
}
export declare function escapeHTML(s: string): string;
/** Escapes text, keeps line breaks, bold and inline code, and links [n] to citations. */
export declare function renderAnswer(text: string, citations?: Citation[]): string;
/**
 * How many of the answer's statements its sources back, from the end metadata's
 * claims (claims: {check: true}); the ones they don't, in a list. Nothing when the
 * server gave no confidence: a score is only shown where it is reliable.
 */
export declare function renderClaims(metadata: Record<string, unknown>): string;
/**
 * <aiapp-chat app="hr-bot" heading="HR assistant" placeholder="Ask about leave..." route="/chat">
 * Streams answers with citations. Attribute memory="none" sends no session id;
 * the default keeps one conversation per app in sessionStorage. When the app
 * checks claims, the answer says how many its sources back; claims="hide" leaves that out. With the corrections attribute
 * (apps with corrections:), each answer has "Correct this answer", which sends what is right for approval.
 * Events: aiapp-answer (ChatResult), aiapp-correction ({text, invocationId}), aiapp-error ({error}), aiapp-auth-required.
 */
export declare class AIAppChat extends AIAppElement {
    private log;
    private input;
    private send;
    private busy;
    connectedCallback(): void;
    private session;
    /** Starts a new conversation. */
    reset(): void;
    private bubble;
    /** Sends a message as if typed (also usable from page code). */
    ask(message: string): Promise<ChatResult | undefined>;
    /** "Correct this answer": sends what is right, with the question and the answer, for approval. */
    private correctionForm;
    private submit;
}
/**
 * <aiapp-upload app="invoices" route="/extract" accept=".pdf,.png" wait="60" label="Drop an invoice">
 * Sends a file and shows the result. Events: aiapp-result ({result, file}), aiapp-error.
 */
export declare class AIAppUpload extends AIAppElement {
    private out;
    private fileInput;
    connectedCallback(): void;
    /** Uploads a file (also usable from page code). */
    send(file: Blob, filename?: string): Promise<unknown>;
}
/**
 * <aiapp-approvals app="support" refresh="15">
 * Lists workflow steps waiting for a person, with approve and reject. The
 * caller needs the approver role (an API key with --role approver, or a
 * sign-in token whose roles map to approver). Events: aiapp-decided ({approval}).
 */
export declare class AIAppApprovals extends AIAppElement {
    private list;
    private timer?;
    connectedCallback(): void;
    disconnectedCallback(): void;
    /** Reloads the pending list. */
    refresh(): Promise<Approval[]>;
    private render;
}
/**
 * <aiapp-view app="sales" route="/report"></aiapp-view> shows the generated page a route
 * returns (GET, or POST of the body property). <aiapp-view app="sales" page="ID" live>
 * shows a saved page and follows its changes; add editable to let people who may change
 * it edit it block by block, together (ADR 0132): each block gets Edit, Up, Down, Remove
 * and Add below, and people see who else is on the page and which block they are changing.
 * Set the page property to show one you have. Forms, buttons and calculators in the page
 * call the app's routes and show what they answer.
 * Events: aiapp-page ({page}), aiapp-edit ({result}), aiapp-error ({error}), aiapp-auth-required.
 */
export declare class AIAppView extends AIAppElement {
    static get observedAttributes(): string[];
    /** A body to POST to the route (default: GET). */
    body?: unknown;
    private _page?;
    private _saved?;
    private stop?;
    private out;
    private bar;
    private mayEdit;
    private you;
    private people;
    /** The block being changed: its editor survives other people's changes to the page. */
    private open?;
    private beat?;
    constructor();
    get page(): Page | undefined;
    set page(p: Page | undefined);
    connectedCallback(): void;
    disconnectedCallback(): void;
    attributeChangedCallback(): void;
    /** Loads again from the route or the saved page. */
    load(): Promise<void>;
    private editing;
    /** Says this person is on the page now, and again every 15 seconds while they are. */
    private greet;
    private quiet;
    private saved;
    private show;
    private showBar;
    private button;
    private wrapBlock;
    private startEdit;
    private startNew;
    private editorFor;
    private placeNew;
    private focusEditor;
    private close;
    /** Sends changes from the version the edit started at (or the page's now, for moves). */
    private send;
    private flash;
    private message;
}
/** Registers the elements (done automatically when this module loads). */
export declare function defineElements(registry?: CustomElementRegistry): void;
export {};
