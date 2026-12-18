import type { ApiErrorBody, ExpectedField } from "../../types";

/** Parameter name the TOTP extension reads the code from (AuthenticationCodeField.PARAMETER_NAME). */
export const TOTP_PARAMETER_NAME = "guac-totp";
export const TOTP_FIELD_TYPE = "GUAC_TOTP_CODE";
export const REDIRECT_FIELD_TYPE = "REDIRECT";

/**
 * A failed Guacamole REST call. Mirrors org.apache.guacamole.rest.APIError:
 * `type` is INVALID_CREDENTIALS / INSUFFICIENT_CREDENTIALS / PERMISSION_DENIED /
 * NOT_FOUND / BAD_REQUEST / INTERNAL_ERROR, and `expected` lists the
 * credential fields the server still needs (TOTP code, SSO redirect, ...).
 */
export class GuacApiError extends Error {
  readonly status: number;
  readonly type: string;
  readonly expected: ExpectedField[];
  readonly body: ApiErrorBody | undefined;

  constructor(
    status: number,
    body: ApiErrorBody | undefined,
    fallbackMessage?: string,
  ) {
    const message =
      body?.message?.trim() ||
      fallbackMessage ||
      `Guacamole request failed (HTTP ${status})`;
    super(message);
    this.name = "GuacApiError";
    this.status = status;
    this.type = body?.type ?? "";
    this.expected = Array.isArray(body?.expected) ? body.expected : [];
    this.body = body;
  }

  get isInvalidCredentials(): boolean {
    return (
      this.type === "INVALID_CREDENTIALS" ||
      this.status === 401 ||
      this.status === 403
    );
  }

  get isInsufficientCredentials(): boolean {
    return this.type === "INSUFFICIENT_CREDENTIALS";
  }

  /** The field asking for a TOTP code, if any. */
  totpField(): ExpectedField | undefined {
    return this.expected.find(
      (f) => f.type === TOTP_FIELD_TYPE || f.name === TOTP_PARAMETER_NAME,
    );
  }

  /**
   * True when the TOTP field carries enrollment material (secret/QR):
   * the account has no confirmed TOTP key yet. Completing enrollment
   * is supported in-extension: show the material, then retry the
   * login with a code from the newly added authenticator entry —
   * the server confirms the key on that same attempt.
   */
  isTotpEnrollment(): boolean {
    const field = this.totpField();
    return Boolean(field && (field.secret || field.qrCode || field.keyUri));
  }

  /** The Duo/SSO redirect field, if the server demands a browser redirect. */
  redirectField(): ExpectedField | undefined {
    return this.expected.find(
      (f) =>
        f.type === REDIRECT_FIELD_TYPE &&
        typeof f.redirectUrl === "string" &&
        f.redirectUrl.length > 0,
    );
  }
}

export function parseApiErrorBody(text: string): ApiErrorBody | undefined {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === "object") return parsed as ApiErrorBody;
  } catch {
    // Non-JSON error page (proxy errors, Tomcat HTML, ...) — caller falls back.
  }
  return undefined;
}

/** Strip anything that looks like a secret before an error reaches a toast/log. */
export function scrubSecrets(message: string): string {
  return message
    .replace(/(guac-totp|password|token)=[^&\s]*/gi, "$1=…")
    .replace(/\b[0-9a-f]{32,}\b/gi, "…");
}
