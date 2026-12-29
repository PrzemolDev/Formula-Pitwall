export interface Problem {
  readonly path: string;
  readonly why: string;
  readonly what: string;
}
export interface PrivateRules {
  readonly words: readonly string[];
  readonly files: ReadonlyMap<string, string>;
}
export function privateRules(folder?: string): PrivateRules;
export function check(path: string, data: Buffer, own?: PrivateRules, built?: boolean): Problem[];
