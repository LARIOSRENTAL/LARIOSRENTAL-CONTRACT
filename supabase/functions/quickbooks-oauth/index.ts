import * as postgresModule from "npm:postgres@3.4.7";
import type { Options, Sql, TransactionSql } from "npm:postgres@3.4.7";
import {
  consentUrl, digest, type IntuitSettings, loadKey, OAuthError, randomToken,
  requestTokens, revoke, seal, type Tokens, unseal, verifyCompany,
} from "./intuit.ts";

const env = (key: string) => {
  const value = Deno.env.get(key)?.trim();
  if (!value) throw new OAuthError("CONFIGURATION_REQUIRED", 503);
  return value;
};
const oauthSessionSeconds = 600;
const opaque = /^[A-Za-z0-9_-]{43}$/;
const uuid = /^[a-f0-9-]{36}$/i;
const realmId = /^\d{1,32}$/;
const cookieName = "__Secure-larios-qb";
// The ESM entry point has a default export, while its declarations use CommonJS.
const postgres = (postgresModule as unknown as { default: (url: string, options: Options<{}>) => Sql }).default;
let pool: Sql | undefined;

function settings() {
  const environment = env("QB_ENVIRONMENT");
  if (environment !== "sandbox" && environment !== "production") throw new OAuthError("INVALID_ENVIRONMENT", 503);
  const expectedRealm = Deno.env.get("QB_EXPECTED_REALM")?.trim();
  if ((expectedRealm && !realmId.test(expectedRealm)) || (environment === "production" && !expectedRealm)) {
    throw new OAuthError("INVALID_EXPECTED_REALM", 503);
  }
  const redirect = new URL(env("QB_REDIRECT_URI"));
  const app = new URL(env("QB_APP_URL"));
  if ([redirect, app].some((url) => url.protocol !== "https:" || url.username || url.password || url.search || url.hash) ||
    !redirect.pathname.endsWith("/quickbooks-oauth/callback")) {
    throw new OAuthError("INVALID_URL_CONFIGURATION", 503);
  }
  const intuit: IntuitSettings = {
    environment, clientId: env("QB_CLIENT_ID"), clientSecret: env("QB_CLIENT_SECRET"), redirectUri: redirect.href,
  };
  return { intuit, redirect, app, expectedRealm };
}
type Settings = ReturnType<typeof settings>;

type Transaction = TransactionSql;

async function withDatabase<T>(config: Settings, operation: (tx: Transaction) => Promise<T>): Promise<T> {
  const sandbox = config.intuit.environment === "sandbox";
  const connection = pool ??= postgres(env(sandbox ? "SUPABASE_DB_URL" : "QB_DATABASE_URL"), {
    ssl: "verify-full", prepare: false, max: 1, connect_timeout: 5, idle_timeout: 20,
  });
  return await connection.begin(async (tx) => {
    if (sandbox) await tx`set local role larios_quickbooks_sandbox`;
    return await operation(tx);
  }) as T;
}

async function tokenKey(config: Settings, tx: Transaction) {
  if (config.intuit.environment !== "sandbox") return await loadKey(env("QB_TOKEN_KEY"));
  const [row] = await tx`select finance_internal.quickbooks_sandbox_key() as token_key`;
  if (!row?.token_key) throw new OAuthError("CONFIGURATION_REQUIRED", 503);
  return await loadKey(row.token_key);
}

const privateHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

function browserHeaders(origin: string) {
  return {
    ...privateHeaders,
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function redirectTo(url: string, cookie: string) {
  return new Response(null, { status: 303, headers: { ...privateHeaders, Location: url, "Set-Cookie": cookie } });
}

function browserCookie(config: Settings, value: string, maxAge: number) {
  return `${cookieName}=${value}; Path=${config.redirect.pathname}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

async function requireFinanceAdmin(req: Request) {
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) throw new OAuthError("SIGN_IN_REQUIRED", 401);
  const response = await fetch(new URL("/auth/v1/user", env("SUPABASE_URL")), {
    headers: { Authorization: auth, apikey: env("SUPABASE_ANON_KEY") },
    signal: AbortSignal.timeout(5000), redirect: "error",
  });
  if (response.status >= 500) throw new OAuthError("AUTH_UNAVAILABLE", 503);
  if (!response.ok) throw new OAuthError("SIGN_IN_REQUIRED", 401);
  const user = await response.json();
  const allowed = env("QB_ADMIN_USER_IDS").split(",").map((id) => id.trim().toLowerCase());
  if (!uuid.test(user.id) || user.app_metadata?.role !== "admin" || !allowed.includes(user.id.toLowerCase())) {
    throw new OAuthError("FINANCE_PERMISSION_REQUIRED", 403);
  }
  return user.id as string;
}

async function audit(tx: Transaction, event: string, actor: string | null, realm: string | null, detail: string) {
  await tx`
    insert into finance_internal.quickbooks_audit(event, actor_id, realm_id, detail)
    values (${event}, ${actor}, ${realm}, ${detail})
  `;
}

async function createTicket(config: Settings, actor: string) {
  const ticket = randomToken();
  await withDatabase(config, async (tx) => { await tx`
    insert into finance_internal.oauth_sessions(state_hash, initiated_by, expires_at, environment)
    values (${await digest("ticket:" + ticket)}, ${actor}, now() + interval '2 minutes', ${config.intuit.environment})
  `; });
  return { ticket };
}

async function launch(req: Request, config: Settings) {
  if (req.headers.get("Origin") !== config.app.origin) throw new OAuthError("ORIGIN_REJECTED", 403);
  const contentType = req.headers.get("Content-Type");
  const contentLength = Number(req.headers.get("Content-Length"));
  if (contentType !== "application/x-www-form-urlencoded" || contentLength > 256) {
    throw new OAuthError("INVALID_LAUNCH_REQUEST");
  }
  const ticket = new URLSearchParams(await req.text()).get("ticket");
  if (!ticket || !opaque.test(ticket)) throw new OAuthError("INVALID_TICKET", 403);
  const state = randomToken();
  const binding = randomToken();
  const ticketHash = await digest("ticket:" + ticket);
  const stateHash = await digest(`state:${state}:${binding}`);
  const rows = await withDatabase(config, async (tx) => await tx`
    with valid_ticket as (
      update finance_internal.oauth_sessions set consumed_at = now()
      where state_hash = ${ticketHash} and environment = ${config.intuit.environment}
        and expires_at > now() and consumed_at is null
      returning initiated_by
    )
    insert into finance_internal.oauth_sessions(state_hash, initiated_by, expires_at, environment)
    select ${stateHash}, initiated_by, now() + ${oauthSessionSeconds} * interval '1 second', ${config.intuit.environment}
    from valid_ticket returning initiated_by
  `);
  if (!rows.length) throw new OAuthError("INVALID_OR_EXPIRED_TICKET", 403);
  return redirectTo(consentUrl(config.intuit, state), browserCookie(config, binding, oauthSessionSeconds));
}

async function takeState(req: Request, config: Settings, params: URLSearchParams) {
  const state = params.get("state");
  const cookie = (req.headers.get("Cookie") ?? "").split(/;\s*/).find((item) => item.startsWith(cookieName + "="));
  const binding = cookie?.slice(cookieName.length + 1);
  if (!state || !opaque.test(state) || !binding || !opaque.test(binding)) {
    throw new OAuthError("INVALID_STATE", 403);
  }
  const [session] = await withDatabase(config, async (tx) => await tx`
    update finance_internal.oauth_sessions set consumed_at = now()
    where state_hash = ${await digest(`state:${state}:${binding}`)} and environment = ${config.intuit.environment}
      and expires_at > now() and consumed_at is null returning initiated_by
  `);
  if (!session) throw new OAuthError("INVALID_STATE", 403);
  return session.initiated_by as string;
}

async function storeTokens(tx: Transaction, config: Settings, key: CryptoKey, realm: string, tokens: Tokens) {
  const context = config.intuit.environment + ":" + realm;
  const [access, refresh] = await Promise.all([
    seal(key, tokens.access_token, context + ":access"),
    seal(key, tokens.refresh_token, context + ":refresh"),
  ]);
  const [saved] = await tx`
    insert into finance_internal.quickbooks_connections(
      realm_id, environment, access_token_ciphertext, refresh_token_ciphertext, access_expires_at, refresh_expires_at, status
    ) values (
      ${realm}, ${config.intuit.environment}, ${access}, ${refresh},
      now() + ${tokens.expires_in} * interval '1 second',
      now() + ${tokens.x_refresh_token_expires_in} * interval '1 second', 'connected'
    )
    on conflict (realm_id) do update set
      access_token_ciphertext = excluded.access_token_ciphertext,
      refresh_token_ciphertext = excluded.refresh_token_ciphertext,
      access_expires_at = excluded.access_expires_at,
      refresh_expires_at = excluded.refresh_expires_at, status = 'connected', updated_at = now()
    where quickbooks_connections.environment = excluded.environment
    returning realm_id
  `;
  if (!saved) throw new OAuthError("REALM_ALREADY_LINKED_TO_OTHER_ENVIRONMENT", 409);
}

async function lockFinanceConnection(tx: Transaction, config: Settings) {
  const [row] = await tx`
    select pg_try_advisory_xact_lock(hashtextextended(${"finance_internal.quickbooks:" + config.intuit.environment}, 0)) as locked
  `;
  if (!row?.locked) throw new OAuthError("CONNECTION_BUSY", 409);
}

async function callback(req: Request, config: Settings, params: URLSearchParams) {
  let actor: string | null = null;
  let result = "error";
  try {
    actor = await takeState(req, config, params);
    if (params.get("error")) {
      await withDatabase(config, (tx) => audit(tx, "consent_denied", actor, null, config.intuit.environment));
      result = "denied";
    } else {
      const realm = params.get("realmId");
      const code = params.get("code");
      if (!realm || !code || !realmId.test(realm) || code.length > 4096 ||
        (config.expectedRealm && config.expectedRealm !== realm)) throw new OAuthError("UNEXPECTED_COMPANY");
      await withDatabase(config, async (tx) => {
        const key = await tokenKey(config, tx);
        await lockFinanceConnection(tx, config);
        const [existing] = await tx`
          select realm_id from finance_internal.quickbooks_connections
          where environment = ${config.intuit.environment} and realm_id <> ${realm} and status <> 'revoked'
        `;
        if (existing) throw new OAuthError("DISCONNECT_CURRENT_COMPANY_FIRST", 409);
        const tokens = await requestTokens(config.intuit, {
          grant_type: "authorization_code", code, redirect_uri: config.intuit.redirectUri,
        });
        await verifyCompany(config.intuit, realm, tokens.access_token);
        await storeTokens(tx, config, key, realm, tokens);
        await audit(tx, "connected_and_verified", actor, realm, config.intuit.environment);
      });
      result = "connected";
    }
  } catch (error) {
    const reason = error instanceof OAuthError ? error.code : "INTERNAL_ERROR";
    console.warn("quickbooks_callback", reason);
    if (actor) await withDatabase(config, (tx) => audit(tx, "callback_failed", actor, null, reason)).catch(() => {});
  }
  const landing = new URL(config.app);
  landing.searchParams.set("qb", result);
  return redirectTo(landing.href, browserCookie(config, "", 0));
}

async function connectionAction(config: Settings, actor: string, action: "test" | "disconnect") {
  const result = await withDatabase(config, async (tx) => {
    const key = await tokenKey(config, tx);
    await lockFinanceConnection(tx, config);
    const [row] = await tx`
      select realm_id, status, access_token_ciphertext, refresh_token_ciphertext,
        access_expires_at <= now() + interval '2 minutes' as access_expiring,
        refresh_expires_at <= now() as refresh_expired
      from finance_internal.quickbooks_connections
      where environment = ${config.intuit.environment} and status <> 'revoked'
      limit 1 for update
    `;
    if (!row) return { state: "disconnected" };
    const realm = String(row.realm_id);
    const context = config.intuit.environment + ":" + realm;
    if (action === "disconnect") {
      const refresh = await unseal(key, row.refresh_token_ciphertext, context + ":refresh");
      await revoke(config.intuit, refresh);
      await tx`
        update finance_internal.quickbooks_connections
        set status = 'revoked', access_token_ciphertext = '', refresh_token_ciphertext = '',
          access_expires_at = now(), refresh_expires_at = now(), updated_at = now()
        where realm_id = ${realm} and environment = ${config.intuit.environment}
      `;
      await audit(tx, "revoked", actor, realm, config.intuit.environment);
      return { state: "disconnected" };
    }
    if (row.status !== "connected") return { state: "reauthorization_required" };
    let access: string | undefined;
    if (!row.access_expiring) {
      access = await unseal(key, row.access_token_ciphertext, context + ":access");
      try {
        await verifyCompany(config.intuit, realm, access);
        await audit(tx, "company_read_verified", actor, realm, config.intuit.environment);
        return { state: "connected" };
      } catch (error) {
        if (!(error instanceof OAuthError) || error.code !== "INTUIT_ACCESS_REJECTED") throw error;
      }
    }
    if (!row.refresh_expired) {
      try {
        const refresh = await unseal(key, row.refresh_token_ciphertext, context + ":refresh");
        const tokens = await requestTokens(config.intuit, { grant_type: "refresh_token", refresh_token: refresh });
        await storeTokens(tx, config, key, realm, tokens);
        await audit(tx, "token_renewed", actor, realm, config.intuit.environment);
        return { state: "connected", renewed: { realm, access: tokens.access_token } };
      } catch (error) {
        if (!(error instanceof OAuthError) || error.code !== "INVALID_GRANT") throw error;
      }
    }
    await tx`
      update finance_internal.quickbooks_connections set status = 'reauthorization_required', updated_at = now()
      where realm_id = ${realm} and environment = ${config.intuit.environment}
    `;
    await audit(tx, "reauthorization_required", actor, realm, config.intuit.environment);
    return { state: "reauthorization_required" };
  });
  if (result.renewed) {
    await verifyCompany(config.intuit, result.renewed.realm, result.renewed.access);
    await withDatabase(config, (tx) => audit(tx, "company_read_verified", actor, result.renewed.realm, config.intuit.environment));
  }
  return { state: result.state };
}

Deno.serve(async (req) => {
  let headers = privateHeaders;
  let actor: string | null = null;
  try {
    const config = settings();
    const url = new URL(req.url);
    const route = url.pathname.split("/").at(-1);
    if (req.headers.get("Origin") === config.app.origin) headers = browserHeaders(config.app.origin);
    if (req.method === "OPTIONS") {
      return new Response(null, { status: headers === privateHeaders ? 403 : 204, headers });
    }
    if (route === "callback" && req.method === "GET") return await callback(req, config, url.searchParams);
    if (route === "launch" && req.method === "POST") return await launch(req, config);
    if (req.method !== "POST" || !["start", "test", "disconnect"].includes(route ?? "")) {
      throw new OAuthError("ROUTE_NOT_FOUND", 404);
    }
    if (headers === privateHeaders) throw new OAuthError("ORIGIN_REJECTED", 403);
    actor = await requireFinanceAdmin(req);
    const payload = route === "test" || route === "disconnect"
      ? await connectionAction(config, actor, route)
      : await createTicket(config, actor);
    return Response.json(payload, { headers });
  } catch (error) {
    const code = error instanceof OAuthError ? error.code : "INTERNAL_ERROR";
    if (actor) await withDatabase(settings(), (tx) => audit(tx, "operation_failed", actor, null, code)).catch(() => {});
    console.warn("quickbooks_oauth", code);
    return Response.json({ error: code }, { status: error instanceof OAuthError ? error.status : 500, headers });
  }
});
