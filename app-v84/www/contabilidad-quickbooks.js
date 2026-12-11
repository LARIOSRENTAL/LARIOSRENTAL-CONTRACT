"use strict";

const endpoint = "https://yowwxoeubqduwiyubyru.supabase.co/functions/v1/quickbooks-oauth/";
const statusMessage = document.querySelector("#status");
const messages = {
  connected: "QuickBooks ha respondido a una consulta de verificación.",
  denied: "La autorización se canceló en Intuit.",
  disconnected: "No hay una conexión autorizada.",
  error: "No se pudo completar la conexión. Consulta el registro de la integración.",
  reauthorization_required: "La autorización ha caducado. Vuelve a autorizar la conexión.",
  SIGN_IN_REQUIRED: "Inicia sesión en Larios Rental Pro y vuelve a esta página.",
  FINANCE_PERMISSION_REQUIRED: "Tu cuenta no tiene acceso a la administración financiera.",
  CONNECTION_BUSY: "Hay otra comprobación en curso. Inténtalo de nuevo en unos segundos.",
};

const landing = new URL(location.href);
const result = landing.searchParams.get("qb");
if (result) {
  statusMessage.textContent = result === "connected"
    ? "Intuit ha devuelto el control a Larios Rental. Pulsa Comprobar conexión."
    : (Object.hasOwn(messages, result) ? messages[result] : messages.error);
  landing.searchParams.delete("qb");
  history.replaceState(null, "", landing.href);
}

async function action(route, button) {
  const appPath = new URL(".", location.href).pathname;
  const sessionKey = appPath.endsWith("/pruebas/") ? "lr_test_token" : "lr_token";
  const token = localStorage.getItem(sessionKey);
  if (!token) {
    statusMessage.textContent = messages.SIGN_IN_REQUIRED;
    return;
  }
  if (route === "disconnect" && !confirm("¿Quieres revocar el acceso de Larios Rental a esta conexión de QuickBooks?")) return;
  button.disabled = true;
  statusMessage.textContent = "Procesando…";
  try {
    const response = await fetch(endpoint + route, {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    });
    const data = await response.json();
    if (response.ok && route === "start") {
      const form = document.createElement("form");
      const ticket = document.createElement("input");
      form.action = endpoint + "launch";
      form.method = "POST";
      ticket.type = "hidden";
      ticket.name = "ticket";
      ticket.value = data.ticket;
      form.append(ticket);
      document.body.append(form);
      form.submit();
      return;
    }
    const key = response.ok ? data.state : data.error;
    statusMessage.textContent = Object.hasOwn(messages, key) ? messages[key] : messages.error;
  } catch {
    statusMessage.textContent = messages.error;
  } finally {
    button.disabled = false;
  }
}

for (const [id, route] of [["connect", "start"], ["test", "test"], ["disconnect", "disconnect"]]) {
  const button = document.getElementById(id);
  button?.addEventListener("click", () => action(route, button));
}
