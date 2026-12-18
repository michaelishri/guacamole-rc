import type { ExpectedField } from "../../types";

/**
 * Normalized TOTP enrollment material from a GUAC_TOTP_CODE expected
 * field (AuthenticationCodeField getters serialized by Jackson).
 *
 * The secret/QR/keyUri are credentials-equivalent while enrollment is
 * unconfirmed: keep them in memory only, never persist, never log
 * (see enrollmentPresence — presence booleans only).
 */
export interface EnrollmentInfo {
  secret?: string;
  qrCode?: string;
  keyUri?: string;
  issuer: string;
  username?: string;
  digits: number;
  period: number;
  mode: string;
  hasSecret: boolean;
  hasQrCode: boolean;
  hasKeyUri: boolean;
}

const DEFAULT_ISSUER = "Apache Guacamole";
const DEFAULT_DIGITS = 6;
const DEFAULT_PERIOD = 30;
const DEFAULT_MODE = "SHA1";

function validDigits(value: unknown): number {
  return value === 6 || value === 7 || value === 8 ? value : DEFAULT_DIGITS;
}

function validPeriod(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : DEFAULT_PERIOD;
}

export function enrollmentFromField(
  field: ExpectedField | undefined,
  fallbackUsername?: string,
): EnrollmentInfo {
  const secret =
    typeof field?.secret === "string" && field.secret
      ? field.secret
      : undefined;
  const qrCode =
    typeof field?.qrCode === "string" && field.qrCode
      ? field.qrCode
      : undefined;
  const keyUri =
    typeof field?.keyUri === "string" && field.keyUri
      ? field.keyUri
      : undefined;
  return {
    secret,
    qrCode,
    keyUri,
    issuer:
      typeof field?.issuer === "string" && field.issuer
        ? field.issuer
        : DEFAULT_ISSUER,
    username:
      (typeof field?.username === "string" && field.username
        ? field.username
        : undefined) ?? fallbackUsername,
    digits: validDigits(field?.digits),
    period: validPeriod(field?.period),
    mode:
      typeof field?.mode === "string" && field.mode
        ? field.mode.toUpperCase()
        : DEFAULT_MODE,
    hasSecret: Boolean(secret),
    hasQrCode: Boolean(qrCode),
    hasKeyUri: Boolean(keyUri),
  };
}

/** Group a base32 secret in 4s for manual entry: "JBSW Y3DP EHPK 3PXP". */
export function formatSecret(secret: string): string {
  const clean = secret.replace(/[^A-Z2-7]/gi, "").toUpperCase();
  return (clean.match(/.{1,4}/g) ?? []).join(" ");
}

/**
 * One-line, secret-free summary safe for logs/toasts:
 * "secret=yes qr=yes keyUri=no issuer=Apache Guacamole digits=6 period=30 mode=SHA1"
 */
export function enrollmentPresence(info: EnrollmentInfo): string {
  return (
    `secret=${info.hasSecret ? "yes" : "no"} qr=${info.hasQrCode ? "yes" : "no"} ` +
    `keyUri=${info.hasKeyUri ? "yes" : "no"} issuer=${info.issuer} ` +
    `digits=${info.digits} period=${info.period} mode=${info.mode}`
  );
}
