import { OAuthError } from "./intuit.ts";

export async function readSandboxInvoices(realm: string, accessToken: string) {
  if (!/^\d{1,32}$/.test(realm)) throw new OAuthError("UNEXPECTED_COMPANY");
  const url = new URL("https://sandbox-quickbooks.api.intuit.com/v3/company/" + realm + "/query");
  url.searchParams.set("query", "SELECT * FROM Invoice ORDERBY Id STARTPOSITION 1 MAXRESULTS 10");
  const response = await fetch(url, {
    headers: { Authorization: "Bearer " + accessToken, Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.QueryResponse || result.Fault) {
    console.warn("quickbooks_invoice_read_failed", response.status);
    throw new OAuthError(response.status === 401 ? "INTUIT_ACCESS_REJECTED" : "INTUIT_INVOICE_READ_FAILED", 502);
  }
  const invoices: unknown = result.QueryResponse.Invoice ?? [];
  if (!Array.isArray(invoices) || invoices.length === 0 || invoices.length > 10) {
    throw new OAuthError("INTUIT_INVOICE_BATCH_UNEXPECTED", 502);
  }
  const ids = new Set<string>();
  return invoices.map((invoice) => {
    const currency = invoice?.CurrencyRef?.value;
    if (typeof invoice?.Id !== "string" || !/^\d{1,32}$/.test(invoice.Id) || ids.has(invoice.Id) ||
      typeof invoice.TxnDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(invoice.TxnDate) ||
      typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency) ||
      !Number.isFinite(invoice.TotalAmt) || !Number.isFinite(invoice.Balance)) {
      throw new OAuthError("INTUIT_INVOICE_INVALID", 502);
    }
    ids.add(invoice.Id);
    return {
      invoice_id: invoice.Id,
      document_number: typeof invoice.DocNumber === "string" ? invoice.DocNumber : null,
      transaction_date: invoice.TxnDate,
      currency,
      total_amount: String(invoice.TotalAmt),
      open_balance: String(invoice.Balance),
    };
  });
}
