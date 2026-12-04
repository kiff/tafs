/**
 * The longest run of the characters a link, a host, an address or a token is made of (`[A-Za-z0-9._%+-]`) that the
 * patterns reading them take as it comes. Those patterns (defang's link pattern, hostsIn's, whyOf's scrubbing) start a
 * try at each word inside a run and scan on to the run's end, so their cost grows with the square of a run's length:
 * 100 KB of "a." took seconds. Text with no longer run reads exactly as before; text with one takes each caller's own
 * linear, cautious way. No real host (253 characters at most), address or link scheme is that long.
 */
export const LINK_RUN_MAX = 255;

const LONG_RUN = new RegExp(`[A-Za-z0-9._%+-]{${LINK_RUN_MAX + 1}}`);

/** Whether text holds a run longer than LINK_RUN_MAX. Linear: each try reads at most LINK_RUN_MAX + 1 characters. */
export function hasLongLinkRun(text: string): boolean {
  return LONG_RUN.test(text);
}

/** Every run longer than LINK_RUN_MAX, for a caller that replaces each one whole. */
export const LONG_LINK_RUNS = new RegExp(`[A-Za-z0-9._%+-]{${LINK_RUN_MAX + 1},}`, "g");
