/**
 * Starts each read once fewer than `most` of them are under way, in the order they're given, and answers what the read
 * answers, its error too. For one request's many small reads: an account with fifty tafs asks for each of them, and all
 * at once they'd start a copy of the server they ask for nearly each one. A read that asks for a place itself while it
 * keeps one can wait for good, so none does.
 */
export function atMost(most: number): <T>(read: () => Promise<T>) => Promise<T> {
  let underWay = 0;
  const waiting: Array<() => void> = [];
  return async (read) => {
    // A place that's given back goes to the next in line, which counts as under way already.
    if (underWay >= most) await new Promise<void>((go) => waiting.push(go));
    else underWay++;
    try {
      return await read();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else underWay--;
    }
  };
}
