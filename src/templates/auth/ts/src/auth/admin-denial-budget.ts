import { performance } from "node:perf_hooks";
import { z } from "zod";

const positiveInteger = (max: number) =>
  z
    .string()
    .regex(/^[1-9][0-9]*$/)
    .transform(Number)
    .pipe(z.int().min(1).max(max));

const config = z.object({
  AUTH_ADMIN_DENIAL_LIMIT: positiveInteger(1000).default(20),
  AUTH_ADMIN_DENIAL_WINDOW_MINUTES: positiveInteger(1440).default(15),
});

export class AdminDenialRateLimitedError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super("ADMIN_DENIAL_RATE_LIMITED");
  }
}

type Window = {
  expiresAt: number;
  pending: number;
  confirmed: number;
  audit: Promise<void>;
};

export function createAdminDenialBudget(
  env: NodeJS.ProcessEnv,
  clock = () => performance.now(),
  maxUsers = 1024,
) {
  const parsed = config.safeParse(env);
  if (!parsed.success)
    throw new Error("ADMIN_DENIAL_INVALID_CONFIG: " + String(parsed.error.issues[0].path[0]));

  const limit = parsed.data.AUTH_ADMIN_DENIAL_LIMIT;
  const duration = parsed.data.AUTH_ADMIN_DENIAL_WINDOW_MINUTES * 60_000;
  const windows = new Map<string, Window>();
  let nextSweep = 0;

  function retryAfter(userId: string): number | undefined {
    const now = clock();
    if (now >= nextSweep) {
      for (const [id, window] of windows)
        if (window.pending === 0 && window.expiresAt <= now) windows.delete(id);
      nextSweep = now + 1000;
    }
    const window = windows.get(userId);
    if (window) {
      if (window.expiresAt <= now) {
        // Finish outstanding audits before admitting a new window for this user.
        if (window.pending > 0) return 1;
        windows.delete(userId);
      } else if (window.confirmed + window.pending >= limit) {
        return Math.max(1, Math.ceil((window.expiresAt - now) / 1000));
      } else {
        return undefined;
      }
    }
    if (windows.size >= maxUsers) return 1;
  }

  function reserve(userId: string) {
    const wait = retryAfter(userId);
    if (wait !== undefined) throw new AdminDenialRateLimitedError(wait);
    let window = windows.get(userId);
    if (!window) {
      window = {
        expiresAt: clock() + duration,
        confirmed: 0,
        pending: 0,
        audit: Promise.resolve(),
      };
      windows.set(userId, window);
    }
    const entry = window;
    entry.pending++;
    let pending = true;
    return {
      release() {
        if (!pending) return;
        pending = false;
        entry.pending--;
        if (entry.pending === 0 && entry.confirmed === 0) windows.delete(userId);
      },
      confirm(write: (exhausted: boolean) => Promise<void>) {
        // Serialize commits for this user so only the final confirmed denial adds the event.
        const audit = entry.audit.then(async () => {
          await write(entry.confirmed + 1 === limit);
          entry.confirmed++;
          entry.pending--;
          pending = false;
        });
        entry.audit = audit.catch(() => {});
        return audit;
      },
    };
  }

  return { retryAfter, reserve };
}
