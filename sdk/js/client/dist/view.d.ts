export interface PageBlock {
    type: string;
    [k: string]: unknown;
}
export interface Page {
    title?: string;
    blocks: PageBlock[];
}
export interface RenderOptions {
    /** Calls one of the app's routes for a form or button; resolves with its answer. */
    call?: (route: string, body: unknown) => Promise<unknown>;
    /** The document to build in (default: globalThis.document). */
    document?: Document;
    /** Wraps each top-level block's node, e.g. with editing controls (<aiapp-view editable>). */
    wrap?: (block: PageBlock, node: HTMLElement) => HTMLElement;
}
export declare const UI_CONTENT_TYPE = "application/vnd.aiapp.ui+json";
export declare const VIEW_STYLE = "\n.page { display: grid; gap: 14px; }\n.page h2, .page h3, .page h4 { margin: 6px 0 0; line-height: 1.25; }\n.page p { margin: 0; white-space: pre-wrap; }\n.page table { border-collapse: collapse; width: 100%; }\n.page th, .page td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--bd, #e3e3e8); }\n.page caption { text-align: left; font-weight: 600; padding-bottom: 6px; }\n.page .callout { padding: 10px 12px; border-radius: 8px; border-left: 4px solid var(--a, #2f6feb); background: rgba(47,111,235,.08); }\n.page .callout.warning { border-color: #b26a00; background: rgba(178,106,0,.1); } .page .callout.error { border-color: #c62828; background: rgba(198,40,40,.08); }\n.page .callout.success { border-color: #2e7d32; background: rgba(46,125,50,.08); }\n.page .stat { border: 1px solid var(--bd, #e3e3e8); border-radius: 8px; padding: 10px 12px; }\n.page .stat .v { font-size: 1.6em; font-weight: 650; }\n.page .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; }\n.page form { display: grid; gap: 8px; border: 1px solid var(--bd, #e3e3e8); border-radius: 8px; padding: 12px; }\n.page label { display: grid; gap: 4px; font-weight: 500; }\n.page input:not([type=checkbox]), .page select, .page textarea { font: inherit; padding: 6px 8px; border: 1px solid var(--bd, #c9c9d1); border-radius: 6px; }\n.page label.check { display: flex; gap: 8px; align-items: center; }\n.page :focus-visible { outline: 3px solid var(--a, #2f6feb); outline-offset: 2px; }\n.page figure { margin: 0; } .page figcaption { font-weight: 600; }\n.page svg { width: 100%; height: auto; max-height: 320px; }\n.page .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }\n.page .result:empty { display: none; }\n.page .calc { display: grid; gap: 10px; border: 1px solid var(--bd, #e3e3e8); border-radius: 8px; padding: 12px; }\n.page .calc h3 { margin: 0; }\n.page .calc .in { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }\n.page .calc dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; margin: 0; }\n.page .calc dl div { border-left: 3px solid var(--a, #2f6feb); padding-left: 8px; }\n.page .calc dt { font-size: .9em; } .page .calc dd { margin: 0; font-size: 1.35em; font-weight: 650; }\n.page .calc .row { display: flex; gap: 8px; align-items: center; } .page .calc input[type=range] { flex: 1; }\n";
/** Links a page may show: https, mailto, or a path on this server. */
export declare function safeHref(h: unknown): string | null;
/** Routes a form or button may call: a path in the same app, not a built-in one. */
export declare function safeRoute(r: unknown): string | null;
/** Shows a calculator's number: money with 2 digits, percent with a %, "—" when undefined. */
export declare function formatResult(x: number, o?: {
    format?: unknown;
    digits?: unknown;
    unit?: unknown;
}): string;
/** Builds a page as DOM nodes. */
export declare function renderPage(page: Page, opts?: RenderOptions): HTMLElement;
