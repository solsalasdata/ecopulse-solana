#!/usr/bin/env node
import { readFile } from "node:fs/promises";

const sampleUrl = new URL("./sample-webhook-payload.json", import.meta.url);
const payload = JSON.parse(await readFile(sampleUrl, "utf8"));
const webhookUrl = process.env.MAKE_WEBHOOK_URL?.trim() ?? "";
const apiKey = process.env.MAKE_WEBHOOK_API_KEY?.trim() ?? "";

console.log(JSON.stringify(payload, null, 2));

if (!webhookUrl) {
  console.error("MAKE_WEBHOOK_URL no está definido. Se imprimió el payload de ejemplo y no se envió nada.");
  process.exit(0);
}

const allowed = /^https:\/\/(?:hook\.make\.com|hook\.(?:eu1|eu2|us1|us2)\.make\.com)\/[A-Za-z0-9_-]{16,128}$/;
if (!allowed.test(webhookUrl)) {
  console.error("MAKE_WEBHOOK_URL no es un webhook HTTPS de Make. No se envió nada.");
  process.exit(1);
}

const headers = { "Content-Type": "application/json" };
if (apiKey) headers["x-make-apikey"] = apiKey;

const response = await fetch(webhookUrl, {
  method: "POST",
  headers,
  body: JSON.stringify(payload),
  signal: AbortSignal.timeout(8_000),
});
const body = await response.text();
console.error(`Make respondió HTTP ${response.status}: ${body.slice(0, 200)}`);
process.exit(response.ok ? 0 : 1);
