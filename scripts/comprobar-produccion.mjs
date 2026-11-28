import assert from "node:assert/strict";

async function consultar(url) {
  return fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15000) });
}

const url = "https://trello-focus.pages.dev/";
const pagina = await consultar(url);
assert.equal(pagina.status, 200);
const html = await pagina.text();
assert.match(html, /<title>Trello Focus/);
assert.match(html, /id="root"/);
const modulo = html.match(/<script\b(?=[^>]*type="module")[^>]*src="([^"]+)"/)?.[1];
assert.ok(modulo, "Falta el módulo principal");
const recurso = new URL(modulo, url);
assert.equal(recurso.origin, new URL(url).origin);
const respuesta = await consultar(recurso);
assert.equal(respuesta.status, 200);
assert.match(respuesta.headers.get("content-type") ?? "", /javascript/);
