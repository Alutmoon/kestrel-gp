// Seeded random numbers (mulberry32) so a screenshot scene replays exactly the same way
// every time it is staged, while a live race still gets a fresh seed from the clock.

export function makeRandom(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seed from the current time, for live races. */
export function timeSeed() {
  return (Date.now() % 2147483647) | 0;
}
