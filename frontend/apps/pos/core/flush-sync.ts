import { flushSync } from 'react-dom';

let flushingDepth = 0;

/**
 * Runs a state mutation inside React's flushSync when safe, falling back to a normal
 * invocation if already inside a flush or React lifecycle commit.
 */
export function flushSyncSafe(fn: () => void): void {
  if (flushingDepth > 0) {
    fn();
    return;
  }
  flushingDepth += 1;
  let ran = false;
  try {
    flushSync(() => {
      ran = true;
      fn();
    });
  } catch {
    if (!ran) fn();
  } finally {
    flushingDepth -= 1;
  }
}
