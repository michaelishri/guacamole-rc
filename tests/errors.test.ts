import { describe, expect, it } from "vitest";
import { GuacApiError, scrubSecrets } from "../src/lib/guac/errors";

const insufficientTotp = (extra: Record<string, unknown> = {}) =>
  new GuacApiError(401, {
    type: "INSUFFICIENT_CREDENTIALS",
    message: "Please enter your authentication code to verify your identity.",
    expected: [{ name: "guac-totp", type: "GUAC_TOTP_CODE", ...extra }],
  });

describe("GuacApiError classification", () => {
  it("detects a TOTP requirement", () => {
    const err = insufficientTotp();
    expect(err.isInsufficientCredentials).toBe(true);
    expect(err.totpField()?.name).toBe("guac-totp");
    expect(err.isTotpEnrollment()).toBe(false);
  });

  it("detects TOTP enrollment when the field carries a secret", () => {
    expect(insufficientTotp({ secret: "JBSWY3DPEHPK3PXP" }).isTotpEnrollment()).toBe(true);
    expect(insufficientTotp({ qrCode: "data:image/png;base64,AAA" }).isTotpEnrollment()).toBe(true);
  });

  it("detects Duo/SSO redirect fields and their URL", () => {
    const err = new GuacApiError(401, {
      type: "INSUFFICIENT_CREDENTIALS",
      message: "Verification using Duo is required before authentication can continue.",
      expected: [{ name: "duo_code", type: "REDIRECT", redirectUrl: "https://api-xxx.duosecurity.com/oauth/v2/authorize?x=1" }],
    });
    expect(err.redirectField()?.redirectUrl).toContain("duosecurity.com");
  });

  it("classifies invalid credentials by type and status", () => {
    expect(new GuacApiError(403, { type: "PERMISSION_DENIED", message: "no" }).isInvalidCredentials).toBe(true);
    expect(new GuacApiError(401, { type: "INVALID_CREDENTIALS", message: "bad" }).isInvalidCredentials).toBe(true);
  });

  it("scrubs secrets from messages", () => {
    expect(scrubSecrets("POST /api/tokens?guac-totp=123456&password=hunter2 failed")).not.toContain("123456");
    expect(scrubSecrets("token abcdef0123456789abcdef0123456789 rejected")).not.toContain("abcdef0123456789abcdef0123456789");
  });
});
