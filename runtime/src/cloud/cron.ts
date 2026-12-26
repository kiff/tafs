/** A cron's five fields as sets, as kiff/agents parses them (schedule/cron.go): "*", lists, ranges and steps. */
export interface Cron { minute: Set<number>; hour: Set<number>; dom: Set<number>; month: Set<number>; dow: Set<number> }

const FIELDS: Array<[keyof Cron, number, number]> = [["minute", 0, 59], ["hour", 0, 23], ["dom", 1, 31], ["month", 1, 12], ["dow", 0, 7]];

function field(s: string, min: number, max: number): Set<number> | undefined {
  const out = new Set<number>();
  for (const part of s.split(",")) {
    const m = /^(\*|\d{1,2}(?:-\d{1,2})?)(?:\/(\d{1,2}))?$/.exec(part);
    if (!m) return undefined;
    let lo = min, hi = max;
    if (m[1] !== "*") {
      const [a, b] = m[1]!.split("-").map(Number) as [number, number | undefined];
      lo = a; hi = b ?? (m[2] ? max : a);
    }
    const step = m[2] ? Number(m[2]) : 1;
    if (lo < min || hi > max || lo > hi || step < 1) return undefined;
    for (let v = lo; v <= hi; v += step) out.add(v);
  }
  return out;
}

/** When one field of a cron fires, in order; undefined for one that isn't understood. */
export function firesAt(s: string, name: "minute" | "hour"): number[] | undefined {
  const [, min, max] = FIELDS.find(([f]) => f === name)!;
  const at = field(s, min, max);
  return at && [...at].sort((a, b) => a - b);
}

/** The cron parsed, or undefined for one kiff/agents wouldn't keep. */
export function parseCron(expr: string): Cron | undefined {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return undefined;
  const sets = FIELDS.map(([, min, max], i) => field(parts[i]!, min, max));
  if (sets.some((s) => !s)) return undefined;
  const c = { minute: sets[0]!, hour: sets[1]!, dom: sets[2]!, month: sets[3]!, dow: sets[4]! };
  if (c.dow.has(7)) { c.dow.delete(7); c.dow.add(0); }
  return c;
}

/** Whether two crons fire at the same times, however each is written: "1-5" is "1,2,3,4,5", and "9-17" is "9-17/1". */
export function sameCron(a: string, b: string): boolean {
  const x = parseCron(a), y = parseCron(b);
  return !!x && !!y && FIELDS.every(([f]) => x[f].size === y[f].size && [...x[f]].every((v) => y[f].has(v)));
}
