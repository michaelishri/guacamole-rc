import { describe, expect, it } from "vitest";
import { GuacApiError } from "../src/lib/guac/errors";
import { formatForLog } from "../src/lib/log";

describe("formatForLog", () => {
  it("renders GuacApiError with status/type/expected but no secrets", () => {
    const err = new GuacApiError(401, {
      type: "INSUFFICIENT_CREDENTIALS",
      message: "A TOTP authentication code is required before login can continue",
      expected: [{ name: "guac-totp", type: "GUAC_TOTP_CODE" }],
    });
    const line = formatForLog(err);
    expect(line).toContain("status=401");
    expect(line).toContain("INSUFFICIENT_CREDENTIALS");
    expect(line).toContain("guac-totp:GUAC_TOTP_CODE");
  });

  it("scrubs secret-looking values from strings", () => {
    const line = formatForLog("POST guac-totp=123456&password=hunter2 token=abcdef0123456789abcdef0123456789");
    expect(line).not.toContain("123456");
    expect(line).not.toContain("hunter2");
    expect(line).not.toContain("abcdef0123456789abcdef0123456789");
  });
});
