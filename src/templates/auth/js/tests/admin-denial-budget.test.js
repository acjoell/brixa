import { expect, it } from "vitest";
import { createAdminDenialBudget } from "../src/auth/admin-denial-budget.js";

it("acota usuarios, aísla sus cuotas y deja expirar las ventanas", async () => {
  let now = 0;
  const budget = createAdminDenialBudget(
    { AUTH_ADMIN_DENIAL_LIMIT: "1", AUTH_ADMIN_DENIAL_WINDOW_MINUTES: "1" },
    () => now,
    2,
  );
  const first = budget.reserve("first");
  expect(() => budget.reserve("first")).toThrow("ADMIN_DENIAL_RATE_LIMITED");
  const second = budget.reserve("second");
  expect(() => budget.reserve("third")).toThrow("ADMIN_DENIAL_RATE_LIMITED");
  await first.confirm(async (exhausted) => expect(exhausted).toBe(true));
  now = 59_000;
  expect(budget.retryAfter("first")).toBe(1);
  now = 60_000;
  expect(budget.retryAfter("first")).toBeUndefined();
  expect(budget.retryAfter("second")).toBe(1);
  second.release();
  budget.reserve("third").release();
  expect(budget.retryAfter("second")).toBeUndefined();
});

it.each(["0", "1001", "1.5", "", "-1"])("rechaza cuota inválida %j", (limit) => {
  expect(() => createAdminDenialBudget({ AUTH_ADMIN_DENIAL_LIMIT: limit })).toThrow(
    "AUTH_ADMIN_DENIAL_LIMIT",
  );
});
