import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSeedReports } from "../lib/seed";
import {
  buildMakeReportPayload,
  deliverMakeReportEvent,
  isAllowedMakeWebhookUrl,
  shouldEmitMakeConfirm,
} from "../lib/server/make-webhook";
import type { EcoReport } from "../lib/types";

function citizen(overrides: Partial<EcoReport> = {}): EcoReport {
  return {
    ...buildSeedReports()[0],
    id: "7c912302-a42e-4d42-9fcf-a14170a300b7",
    source: "citizen",
    category: "fire",
    severity: "high",
    status: "pending",
    confirmations: 0,
    lat: -24.18555,
    lng: -65.29944,
    walletAddress: "WalletShouldNotLeaveTheApp111111111111111",
    imageUrl: "https://example.com/private-report.jpg",
    description: "=CMD|' /C calc'!A0",
    title: "Incendio reportado",
    locationName: "San Salvador de Jujuy",
    ...overrides,
  };
}

test("the Make payload keeps public report fields and drops wallet, photo and precise coordinates", () => {
  const payload = buildMakeReportPayload(citizen(), "report.created");
  assert.equal(payload.event, "report.created");
  assert.equal(payload.source, "citizen");
  assert.equal(payload.report_id, "7c912302-a42e-4d42-9fcf-a14170a300b7");
  assert.equal(payload.category, "fire");
  assert.equal(payload.category_label, "Incendio / Calor");
  assert.equal(payload.severity, "high");
  assert.equal(payload.severity_label, "Alta");
  assert.equal(payload.lat, -24.19);
  assert.equal(payload.lng, -65.3);
  assert.equal(payload.notify, true);
  assert.equal(payload.description.startsWith("'="), true);
  const serialized = JSON.stringify(payload);
  assert.equal(serialized.includes("WalletShouldNotLeaveTheApp"), false);
  assert.equal(serialized.includes("private-report.jpg"), false);
  assert.equal("walletAddress" in payload, false);
  assert.equal("imageUrl" in payload, false);
});

test("Telegram notify is reserved for relevant created reports and the first confirming verification", () => {
  assert.equal(buildMakeReportPayload(citizen({ severity: "critical" }), "report.created").notify, true);
  assert.equal(buildMakeReportPayload(citizen({ category: "flood", severity: "medium" }), "report.created").notify, true);
  assert.equal(buildMakeReportPayload(citizen({ category: "drought", severity: "medium" }), "report.created").notify, false);
  assert.equal(buildMakeReportPayload(citizen({ severity: "low" }), "report.created").notify, false);

  const verifiedFirstConfirm = citizen({
    category: "drought",
    severity: "medium",
    status: "verified",
    confirmations: 1,
  });
  assert.equal(buildMakeReportPayload(verifiedFirstConfirm, "report.confirmed").notify, true);
  assert.equal(buildMakeReportPayload({ ...verifiedFirstConfirm, confirmations: 2 }, "report.confirmed").notify, false);
  assert.equal(
    buildMakeReportPayload(citizen({ status: "verified", confirmations: 1, severity: "high" }), "report.confirmed").notify,
    false,
  );
});

test("confirm events are emitted only when a citizen report is verified", () => {
  assert.equal(shouldEmitMakeConfirm(citizen({ status: "pending", confirmations: 1 })), false);
  assert.equal(shouldEmitMakeConfirm(citizen({ status: "verified", confirmations: 1 })), true);
  assert.equal(shouldEmitMakeConfirm({ ...citizen({ status: "verified" }), source: "seed" }), false);
});

test("only HTTPS Make webhook hosts are accepted", () => {
  assert.equal(isAllowedMakeWebhookUrl("https://hook.eu1.make.com/abcdefghijklmnopqrstuvwxyz123456"), true);
  assert.equal(isAllowedMakeWebhookUrl("https://hook.us2.make.com/abcdefghijklmnopqrstuvwxyz123456"), true);
  assert.equal(isAllowedMakeWebhookUrl("https://hook.make.com/abcdefghijklmnopqrstuvwxyz123456"), true);
  assert.equal(isAllowedMakeWebhookUrl("http://hook.eu1.make.com/abcdefghijklmnopqrstuvwxyz123456"), false);
  assert.equal(isAllowedMakeWebhookUrl("https://evil.example/abcdefghijklmnopqrstuvwxyz123456"), false);
  assert.equal(isAllowedMakeWebhookUrl("https://hook.eu1.make.com.evil.test/abcdefghijklmnopqrstuvwxyz123456"), false);
  assert.equal(isAllowedMakeWebhookUrl("https://user:pass@hook.eu1.make.com/abcdefghijklmnopqrstuvwxyz123456"), false);
  assert.equal(isAllowedMakeWebhookUrl(""), false);
});

test("delivery stays off without MAKE_WEBHOOK_URL and never throws when Make fails", async () => {
  const previousUrl = process.env.MAKE_WEBHOOK_URL;
  const previousKey = process.env.MAKE_WEBHOOK_API_KEY;
  const calls: { url: string; init: RequestInit }[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return new Response("nope", { status: 500 });
  }) as typeof fetch;

  try {
    delete process.env.MAKE_WEBHOOK_URL;
    delete process.env.MAKE_WEBHOOK_API_KEY;
    await deliverMakeReportEvent(citizen(), "report.created");
    assert.equal(calls.length, 0);

    process.env.MAKE_WEBHOOK_URL = "https://example.com/not-make";
    await deliverMakeReportEvent(citizen(), "report.created");
    assert.equal(calls.length, 0);

    process.env.MAKE_WEBHOOK_URL = "https://hook.eu1.make.com/abcdefghijklmnopqrstuvwxyz123456";
    process.env.MAKE_WEBHOOK_API_KEY = "test-make-key";
    await deliverMakeReportEvent(citizen(), "report.created");
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://hook.eu1.make.com/abcdefghijklmnopqrstuvwxyz123456");
    const headers = new Headers(calls[0]?.init.headers);
    assert.equal(headers.get("content-type"), "application/json");
    assert.equal(headers.get("x-make-apikey"), "test-make-key");
    const body = JSON.parse(String(calls[0]?.init.body));
    assert.equal(body.report_id, "7c912302-a42e-4d42-9fcf-a14170a300b7");
    assert.equal(body.event, "report.created");

    await deliverMakeReportEvent({ ...citizen(), source: "seed" }, "report.created");
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousUrl === undefined) delete process.env.MAKE_WEBHOOK_URL;
    else process.env.MAKE_WEBHOOK_URL = previousUrl;
    if (previousKey === undefined) delete process.env.MAKE_WEBHOOK_API_KEY;
    else process.env.MAKE_WEBHOOK_API_KEY = previousKey;
  }
});
