import { describe, expect, it } from "vitest";
import {
  enrollmentFromField,
  enrollmentPresence,
  formatSecret,
} from "../src/lib/guac/enrollment";
import { GuacApiError } from "../src/lib/guac/errors";

describe("enrollmentFromField", () => {
  it("defaults for a bare field", () => {
    const info = enrollmentFromField(
      { name: "guac-totp", type: "GUAC_TOTP_CODE" },
      "alice",
    );
    expect(info).toMatchObject({
      issuer: "Apache Guacamole",
      username: "alice",
      digits: 6,
      period: 30,
      mode: "SHA1",
      hasSecret: false,
      hasQrCode: false,
      hasKeyUri: false,
    });
  });

  it("preserves full enrollment material", () => {
    const info = enrollmentFromField({
      name: "guac-totp",
      type: "GUAC_TOTP_CODE",
      secret: "JBSWY3DPEHPK3PXP",
      qrCode: "data:image/png;base64,AAA",
      keyUri: "otpauth://totp/Issuer:alice?secret=JBSWY3DPEHPK3PXP",
      issuer: "My Guac",
      username: "alice",
      digits: 8,
      period: 60,
      mode: "sha256",
    });
    expect(info).toMatchObject({
      secret: "JBSWY3DPEHPK3PXP",
      issuer: "My Guac",
      username: "alice",
      digits: 8,
      period: 60,
      mode: "SHA256",
      hasSecret: true,
      hasQrCode: true,
      hasKeyUri: true,
    });
  });

  it("falls back on invalid digits/period and missing field", () => {
    expect(
      enrollmentFromField({ name: "guac-totp", type: "GUAC_TOTP_CODE", digits: 99, period: -5 }).digits,
    ).toBe(6);
    expect(
      enrollmentFromField({ name: "guac-totp", type: "GUAC_TOTP_CODE", period: -5 }).period,
    ).toBe(30);
    expect(enrollmentFromField(undefined).issuer).toBe("Apache Guacamole");
  });
});

describe("formatSecret", () => {
  it("groups in fours and uppercases", () => {
    expect(formatSecret("JBSWY3DPEHPK3PXP")).toBe("JBSW Y3DP EHPK 3PXP");
    expect(formatSecret("jbsw y3dp")).toBe("JBSW Y3DP");
    expect(formatSecret("")).toBe("");
  });
});

describe("enrollmentPresence (log-safe)", () => {
  it("never contains the secret or setup URI", () => {
    const info = enrollmentFromField({
      name: "guac-totp",
      type: "GUAC_TOTP_CODE",
      secret: "SECRETVALUE123456",
      keyUri: "otpauth://totp/X?secret=SECRETVALUE123456",
      qrCode: "data:image/png;base64,SECRETVALUE123456",
      issuer: "My Guac",
      digits: 6,
      period: 30,
      mode: "SHA1",
    });
    const line = enrollmentPresence(info);
    expect(line).toContain("secret=yes");
    expect(line).not.toContain("SECRETVALUE123456");
  });

  it("error classification still detects enrollment fields", () => {
    const err = new GuacApiError(401, {
      type: "INSUFFICIENT_CREDENTIALS",
      message: "TOTP enrollment must be completed before authentication can continue",
      expected: [
        {
          name: "guac-totp",
          type: "GUAC_TOTP_CODE",
          secret: "JBSWY3DPEHPK3PXP",
        },
      ],
    });
    expect(err.isTotpEnrollment()).toBe(true);
  });
});
