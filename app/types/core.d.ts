// A change once opened. Only its sealed string (s) goes on the wire.
export interface Entry<Wire extends string | null = string> {
  id: string; by: string; t: number; at: number; after: string[];
  kid: string; s: Wire; do: string; v: Record<string, unknown>; why: string;
  bare: boolean; i?: number; void?: boolean;
}

export type Person = {
  pub: string; since: number; name: string; color: string | null; box: string;
  machine: boolean; device: boolean | 'copy'; owner: string | null;
  in: boolean; role?: typeof import('../src/core/who.mjs').ROLES[number];
  // A name said on joining may be inherited, not the last one chosen.
  named: Entry | null; said: string; called?: string; speaks?: string;
} & ({ agent: false; by: string | null } | { agent: true | string; by: string });
