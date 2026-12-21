export interface Formula {
    /** The names it reads. */
    names: string[];
    /** Works it out; missing names are 0. NaN when undefined (division by zero). */
    eval(vars: Record<string, number>): number;
}
/** Functions and their argument counts (-1: one or more; -2: one or two). */
export declare const FORMULA_FUNCS: Record<string, number>;
/** Parses a formula; known, when given, says which names it may read. Throws on a bad one. */
export declare function compileFormula(src: string, known?: (name: string) => boolean): Formula;
