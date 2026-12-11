"use strict";

const supabaseUrl = "https://yowwxoeubqduwiyubyru.supabase.co";
const publishableKey = "sb_publishable_6Y7kfR1-MYtfm9r1NldYRg_p1D4sx72";
const endpoint = supabaseUrl + "/functions/v1/quickbooks-oauth/";
const statusMessage = document.querySelector("#status");
const messages = {
  connected: "QuickBooks ha respondido a una consulta de verificación.",
  denied: "La autorización se canceló en Intuit.",
  disconnected: "No hay una conexión autorizada.",
  error: "No se pudo completar la conexión. Consulta el registro de la integración.",
  reauthorization_required: "La autorización ha caducado. Vuelve a autorizar la conexión.",
  SIGN_IN_REQUIRED: "Inicia sesión en Larios Rental Pro y vuelve a esta página.",
  AUTH_UNAVAILABLE: "No se pudo verificar la sesión con Supabase. Inténtalo de nuevo.",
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

const appPath = new URL(".", location.href).pathname;
const sessionPrefix = appPath.endsWith("/pruebas/") ? "lr_test_" : "lr_";
const accessKey = sessionPrefix + "token";
const refreshKey = sessionPrefix + "refresh_token";
const expiryKey = sessionPrefix + "expires_at";
let actionRunning = false;

async function renewSession(rejectedToken) {
  const renew = async () => {
    const currentToken = localStorage.getItem(accessKey);
    if (currentToken && currentToken !== rejectedToken) return currentToken;
    const refresh = localStorage.getItem(refreshKey);
    if (!refresh) return null;
    const response = await fetch(supabaseUrl + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { apikey: publishableKey, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refresh }),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    });
    const data = await response.json();
    if (localStorage.getItem(refreshKey) !== refresh ||
        localStorage.getItem(accessKey) !== currentToken) {
      return localStorage.getItem(accessKey);
    }
    if (!response.ok || !data.access_token || !data.refresh_token) return null;
    localStorage.setItem(accessKey, data.access_token);
    localStorage.setItem(refreshKey, data.refresh_token);
    if (data.expires_at) localStorage.setItem(expiryKey, String(data.expires_at));
    return data.access_token;
  };

  return navigator.locks ? navigator.locks.request("quickbooks-" + refreshKey, renew) : renew();
}

async function submitAction(route, token) {
  const response = await fetch(endpoint + route, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, apikey: publishableKey },
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
  });
  return { response, data: await response.json() };
}

async function action(route, button) {
  if (actionRunning) return;
  if (route === "disconnect" && !confirm("¿Quieres revocar el acceso de Larios Rental a esta conexión de QuickBooks?")) return;
  actionRunning = true;
  button.disabled = true;
  statusMessage.textContent = "Procesando…";
  try {
    let token = localStorage.getItem(accessKey);
    if (!token) token = await renewSession(null);
    if (!token) {
      showSignIn();
      return;
    }
    let { response, data } = await submitAction(route, token);
    if (response.status === 401 && data.error === "SIGN_IN_REQUIRED") {
      const updatedToken = await renewSession(token);
      if (updatedToken && updatedToken !== token) {
        ({ response, data } = await submitAction(route, updatedToken));
      }
    }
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
    if (response.status === 401 && data.error === "SIGN_IN_REQUIRED") {
      showSignIn();
      return;
    }
    const key = response.ok ? data.state : data.error;
    statusMessage.textContent = Object.hasOwn(messages, key) ? messages[key] : messages.error;
  } catch {
    statusMessage.textContent = messages.error;
  } finally {
    actionRunning = false;
    button.disabled = false;
  }
}

for (const [id, route] of [["connect", "start"], ["test", "test"], ["disconnect", "disconnect"]]) {
  const button = document.getElementById(id);
  button?.addEventListener("click", () => action(route, button));
}

const signIn = document.getElementById("sandbox-sign-in");
const signInButton = document.getElementById("sandbox-sign-in-button");
const signInPanel = document.getElementById("sandbox-sign-in-panel");

function showSignIn() {
  statusMessage.textContent = signInPanel
    ? "Introduce tu cuenta de Larios Rental Pro aquí para continuar."
    : messages.SIGN_IN_REQUIRED;
  if (signInPanel) signInPanel.open = true;
}

if (signIn && signInButton) {
  signInButton.disabled = false;
  signIn.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (actionRunning) return;
    actionRunning = true;
    const authorize = document.getElementById("connect");
    const email = document.getElementById("sandbox-email");
    const password = document.getElementById("sandbox-password");
    signInButton.disabled = true;
    statusMessage.textContent = "Verificando la cuenta de Larios Rental Pro…";
    let signedIn = false;
    try {
      const response = await fetch(supabaseUrl + "/auth/v1/token?grant_type=password", {
        method: "POST",
        headers: { apikey: publishableKey, "Content-Type": "application/json" },
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        body: JSON.stringify({ email: email.value.trim(), password: password.value }),
      });
      const data = await response.json();
      if (!response.ok || !data.access_token || !data.refresh_token) {
        statusMessage.textContent = response.status === 400
          ? "Larios Rental Pro no aceptó el acceso. Comprueba el correo y la contraseña de esa aplicación."
          : "No se pudo iniciar sesión en Larios Rental Pro. Inténtalo en un momento.";
        return;
      }
      localStorage.setItem(accessKey, data.access_token);
      localStorage.setItem(refreshKey, data.refresh_token);
      if (data.expires_at) localStorage.setItem(expiryKey, String(data.expires_at));
      signInPanel.open = false;
      signedIn = true;
    } catch {
      statusMessage.textContent = "No se pudo comunicar con Larios Rental Pro. Inténtalo de nuevo.";
    } finally {
      password.value = "";
      signInButton.disabled = false;
      actionRunning = false;
    }
    if (signedIn && authorize) await action("start", authorize);
  });
}
