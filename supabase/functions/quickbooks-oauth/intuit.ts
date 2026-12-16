const authEndpoint = "https://appcenter.intuit.com/connect/oauth2";
const tokenEndpoint = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const revokeEndpoint = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
export const accountingScope = "com.intuit.quickbooks.accounting";

export class OAuthError extends Error {
  constructor(public readonly code: string, public readonly status = 400) {
    super(code);
  }
}

export function randomToken() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function digest(value: string) {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function unbase64url(encoded: string) {
  return Uint8Array.from(atob(encoded.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
}

export async function loadKey(encoded: string) {
  const bytes = unbase64url(encoded);
  if (bytes.length !== 32) throw new OAuthError("INVALID_ENCRYPTION_KEY", 503);
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(key: CryptoKey, value: string, context: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encode = new TextEncoder();
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encode.encode(context) }, key, encode.encode(value),
  );
  return `v1.${base64url(iv)}.${base64url(new Uint8Array(cipher))}`;
}

export async function unseal(key: CryptoKey, envelope: string, context: string) {
  const [version, iv, cipher, extra] = envelope.split(".");
  if (version !== "v1" || !iv || !cipher || extra !== undefined) throw new OAuthError("INVALID_CIPHERTEXT", 503);
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unbase64url(iv), additionalData: new TextEncoder().encode(context) },
    key,
    unbase64url(cipher),
  );
  return new TextDecoder().decode(bytes);
}

export type IntuitSettings = {
  environment: "sandbox" | "production";
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

export function consentUrl(config: IntuitSettings, state: string) {
  const url = new URL(authEndpoint);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: accountingScope,
    state,
  }).toString();
  return url.href;
}

export type Tokens = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  x_refresh_token_expires_in: number;
};

const basic = (config: IntuitSettings) => "Basic " + btoa(config.clientId + ":" + config.clientSecret);

export async function requestTokens(config: IntuitSettings, params: Record<string, string>): Promise<Tokens> {
  const response = await fetch(tokenEndpoint, {
    method: "POST",
    headers: {
      "Authorization": basic(config),
      "Content-Type": "application/x-www-form-urlencoded",
      "Accept": "application/json",
    },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(6000),
    redirect: "error",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 400 && result?.error === "invalid_grant") throw new OAuthError("INVALID_GRANT", 409);
    throw new OAuthError("INTUIT_TOKEN_REQUEST_FAILED", 502);
  }
  if (![result?.access_token, result?.refresh_token].every((v) => typeof v === "string" && v.length) ||
    ![result?.expires_in, result?.x_refresh_token_expires_in].every((v) => Number.isSafeInteger(v) && v > 0)) {
    throw new OAuthError("INTUIT_INVALID_TOKEN_RESPONSE", 502);
  }
  return result;
}

export async function verifyCompany(config: IntuitSettings, realm: string, accessToken: string) {
  const host = config.environment === "sandbox" ? "sandbox-quickbooks.api.intuit.com" : "quickbooks.api.intuit.com";
  const response = await fetch(`https://${host}/v3/company/${realm}/companyinfo/${realm}`, {
    headers: { "Authorization": "Bearer " + accessToken, "Accept": "application/json" },
    signal: AbortSignal.timeout(6000),
    redirect: "error",
  });
  const result = await response.json().catch(() => null);
  const company = result?.CompanyInfo;
  // The sandbox endpoint scopes the read to the realm in the URL. CompanyInfo.Id
  // identifies the returned object and Intuit's sample response uses "1".
  const verified = config.environment === "sandbox"
    ? typeof company?.Id === "string" && company.Id.length > 0 &&
      typeof company.CompanyName === "string" && company.CompanyName.trim().length > 0
    : Boolean(company && String(company.Id) === realm);
  if (!response.ok || !verified) {
    console.warn("quickbooks_company_read_failed", response.status, Boolean(company));
    throw new OAuthError(response.status === 401 ? "INTUIT_ACCESS_REJECTED" : "INTUIT_COMPANY_CHECK_FAILED", 502);
  }
}

export async function revoke(config: IntuitSettings, refreshToken: string) {
  const response = await fetch(revokeEndpoint, {
    method: "POST",
    headers: {
      "Authorization": basic(config),
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: JSON.stringify({ token: refreshToken }),
    signal: AbortSignal.timeout(6000),
    redirect: "error",
  });
  if (!response.ok) throw new OAuthError("INTUIT_REVOCATION_FAILED", 502);
}
