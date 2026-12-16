import { readSandboxInvoices } from "./invoices.ts";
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

async function connectionAction(
  config: Settings, actor: string | null, action: "test" | "disconnect",
  read = verifyCompany,
) {
  const readEvent = read === verifyCompany ? "company_read_verified" : "sandbox_invoice_read_verified";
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
        await read(config.intuit, realm, access);
        await audit(tx, readEvent, actor, realm, config.intuit.environment);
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
    await read(config.intuit, result.renewed.realm, result.renewed.access);
    await withDatabase(config, (tx) => audit(tx, readEvent, actor, result.renewed.realm, config.intuit.environment));
  }
  return { state: result.state };
}

async function importSandboxInvoices(req: Request, config: Settings) {
  if (config.intuit.environment !== "sandbox") throw new OAuthError("ROUTE_NOT_FOUND", 404);
  const ticket = req.headers.get("X-QB-Import-Ticket");
  if (!ticket || !/^[a-f0-9]{64}$/.test(ticket)) throw new OAuthError("INVALID_IMPORT_TICKET", 403);
  const ticketHash = await digest("sandbox-invoices:" + ticket);
  const [run] = await withDatabase(config, (tx) => tx`
    update finance_internal.quickbooks_sandbox_invoice_runs
    set status = 'running', started_at = now()
    where ticket_hash = ${ticketHash} and status = 'pending' and expires_at > now()
    returning id
  `);
  if (!run) throw new OAuthError("INVALID_IMPORT_TICKET", 403);

  try {
    let batch: { realm: string; invoices: Awaited<ReturnType<typeof readSandboxInvoices>> } | undefined;
    const connection = await connectionAction(config, null, "test", async (_intuit, realm, access) => {
      batch = { realm, invoices: await readSandboxInvoices(realm, access) };
    });
    if (connection.state !== "connected" || !batch) throw new OAuthError("SANDBOX_CONNECTION_REQUIRED", 409);
    const { realm, invoices } = batch;
    await withDatabase(config, async (tx) => {
      await lockFinanceConnection(tx, config);
      const [current] = await tx`
        select 1 from finance_internal.quickbooks_connections
        where environment = 'sandbox' and status = 'connected' and realm_id = ${realm}
      `;
      if (!current) throw new OAuthError("SANDBOX_CONNECTION_REQUIRED", 409);
      const [changes] = await tx`
        with incoming as (
          select * from jsonb_to_recordset(${tx.json(invoices)}::jsonb) as invoice(
            invoice_id text, document_number text, transaction_date date, currency text,
            total_amount numeric, open_balance numeric
          )
        ), existing as (
          select count(*)::int as count
          from incoming join finance_internal.quickbooks_sandbox_invoices stored
            on stored.realm_id = ${realm} and stored.invoice_id = incoming.invoice_id
        ), saved as (
          insert into finance_internal.quickbooks_sandbox_invoices as stored
            (realm_id, invoice_id, document_number, transaction_date, currency, total_amount, open_balance)
          select ${realm}, invoice_id, document_number, transaction_date, currency, total_amount, open_balance from incoming
          on conflict (realm_id, invoice_id) do update set document_number = excluded.document_number,
            transaction_date = excluded.transaction_date, currency = excluded.currency,
            total_amount = excluded.total_amount, open_balance = excluded.open_balance
          where (stored.document_number, stored.transaction_date, stored.currency, stored.total_amount, stored.open_balance)
            is distinct from (excluded.document_number, excluded.transaction_date, excluded.currency, excluded.total_amount, excluded.open_balance)
          returning invoice_id
        )
        select (select count from existing) as existing_count, (select count(*)::int from saved) as changed_count
      `;
      const [check] = await tx`
        with comparison as (
          select source.currency, source.total_amount, source.open_balance,
            stored.total_amount as saved_total, stored.open_balance as saved_balance,
            (source.currency, source.total_amount, source.open_balance) is distinct from
              (stored.currency, stored.total_amount, stored.open_balance) as mismatch
          from jsonb_to_recordset(${tx.json(invoices)}::jsonb) as source(
            invoice_id text, currency text, total_amount numeric, open_balance numeric
          )
          left join finance_internal.quickbooks_sandbox_invoices stored
            on stored.realm_id = ${realm} and stored.invoice_id = source.invoice_id
        ), totals as (
          select currency, count(*)::int as records, count(*) filter (where mismatch)::int as mismatches,
            sum(total_amount)::text as quickbooks_total, sum(saved_total)::text as supabase_total,
            sum(open_balance)::text as quickbooks_open, sum(saved_balance)::text as supabase_open
          from comparison group by currency
        )
        select coalesce((select sum(mismatches) from totals), 0)::int as mismatches,
          (select jsonb_agg(to_jsonb(totals) order by currency) from totals) as totals,
          (select count(*)::int from finance_internal.quickbooks_sandbox_invoices where realm_id = ${realm}) as stored_count
      `;
      if (check.mismatches !== 0) throw new OAuthError("SANDBOX_INVOICE_AMOUNT_MISMATCH", 502);
      const inserted = invoices.length - changes.existing_count;
      await tx`
        update finance_internal.quickbooks_sandbox_invoice_runs
        set status = 'completed', completed_at = now(), result = ${tx.json({
          fetched: invoices.length, inserted, updated: changes.changed_count - inserted,
          stored: check.stored_count, mismatches: check.mismatches, totals: check.totals,
        })}
        where id = ${run.id}
      `;
    });
    return { state: "completed" };
  } catch (error) {
    const code = error instanceof OAuthError ? error.code : "INTERNAL_ERROR";
    if (!(error instanceof OAuthError)) {
      const sqlstate = (error as { code?: string })?.code;
      if (sqlstate && /^[0-9A-Z]{5}$/.test(sqlstate)) console.warn("quickbooks_invoice_import_sqlstate", sqlstate);
    }
    await withDatabase(config, (tx) => tx`
      update finance_internal.quickbooks_sandbox_invoice_runs
      set status = 'failed', completed_at = now(), error_code = ${code}
      where id = ${run.id}
    `);
    throw error;
  }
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
    if (route === "import-sandbox-invoices" && req.method === "POST") {
      return Response.json(await importSandboxInvoices(req, config), { headers });
    }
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
