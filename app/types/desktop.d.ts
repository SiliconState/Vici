// The localhost /desktop contract. Only the directory and identity survive a new browser profile.
interface Key { seed: string; pub: string }
export interface Identity extends Key { name: string; color: string }
export interface DirectoryEntry {
  address: string; name: string; at: number; link: string; older: string[];
  me?: Key; copy?: Key;
}
export interface Session { version: 1; me: Identity | null; spaces: DirectoryEntry[] }
export interface Held {
  address: string; name: string; at: number; changes: number;
  ready: boolean; known: boolean; allowed: boolean;
}
export interface SaveOptions { remove?: string; field?: 'name' | 'copy'; rename?: boolean }
export interface Requests {
  read: { held?: true };
  open: { address: string; pub: string; join: boolean; me?: Identity };
  save: SaveOptions & { me: Identity; spaces: DirectoryEntry[] };
  import: { pub: string; spaces: DirectoryEntry[]; field?: never; remove?: never; rename?: never };
}
export type RequestArgs = { [K in keyof Requests]: [action: K, data: Requests[K]] }[keyof Requests];
export interface Listing { held: Held[] }
export interface Opened { link: string }
export interface Saved { ok: true }
export interface DesktopCall {
  (action: 'read'): Promise<Session & Listing>;
  (action: 'read', data: { held: true }): Promise<Listing>;
  (action: 'open', data: Requests['open']): Promise<Opened>;
  (action: 'save', data: Requests['save']): Promise<Saved>;
  (action: 'import', data: Requests['import']): Promise<Saved>;
}
