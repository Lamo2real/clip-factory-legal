// A few calls at a time: a long list (50 videos picked, a draft's photos) never sends every request at once, which
// API Gateway and Lambda would throttle.

/** Runs `fn` on every item, at most `limit` at a time; each result in the item's place, as Promise.allSettled gives. */
export async function settleAtMost<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = { status: "fulfilled", value: await fn(items[i]!) };
      } catch (reason) {
        out[i] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}
