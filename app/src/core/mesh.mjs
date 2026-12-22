// Who passes on what is said. Not everybody has a line to everybody: some routers let nobody through, and some people are only connected to
// a machine at home. So each says, together with being here, which machines they are connected to and to whom they have a line of their own.
// From that every copy knows, without asking, which two do not hear each other, and who of those between them passes their words on.

const strings = (x) => new Set(Array.isArray(x) ? x.filter((s) => typeof s === 'string' && s.length < 60).slice(0, 200) : []);
/** What somebody said about themselves: `at` machines, `to` people. `of`: in the extension a hidden page holds the lines for all its tabs. */
export const reachOf = (d) => ({ at: strings(d?.at), to: strings(d?.to), of: typeof d?.of === 'string' ? d.of : null, waits: d?.waits === true });
const some = (a, b) => { for (const x of a) if (b.has(x)) return true; return false; };

/** `all`: everybody by name, as { sid, at, to, of, bridge }. A bridge passes on whatever it hears, always. */
export class Mesh {
  constructor(me, all) { this.me = me; this.all = new Map([...all, [me.sid, me]]); }
  whole(s) { return (s.of && this.all.get(s.of)) || s; }
  /** Whether two hear each other without anybody's help. */
  near(a, b) { const x = this.whole(a), y = this.whole(b); return x === y || x.to.has(y.sid) || y.to.has(x.sid) || some(x.at, y.at); }
  /** Who passes on to `b` what `a` says: a machine if there is one, or else the one whose name sorts first. */
  between(a, b) {
    let best = null; const x = this.whole(a), y = this.whole(b);
    for (const c of this.all.values()) if (!c.of && c !== x && c !== y && this.near(c, x) && this.near(c, y) && (!best || (c.bridge ? !best.bridge || c.sid < best.sid : !best.bridge && c.sid < best.sid))) best = c;
    return best;
  }
  /** Whether that is this copy. Where nobody is near both, everyone who hears it passes it on: it has come a longer way already. */
  mine(a, b) { if (this.near(a, b)) return false; const c = this.between(a, b); return !c || c === this.whole(this.me); }
}
