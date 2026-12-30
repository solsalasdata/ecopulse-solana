import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { buildMakeReportPayload } from "../lib/server/make-webhook";
import { buildSeedReports } from "../lib/seed";

const BLUEPRINT_PATH = new URL("../automatizacion/make/ecopulse-reportes.blueprint.json", import.meta.url);
const SAMPLE_PATH = new URL("../automatizacion/make/sample-webhook-payload.json", import.meta.url);
const VALIDATOR_PATH = new URL("../automatizacion/make/validate-blueprint.mjs", import.meta.url);

test("the Make blueprint is import-shaped, sanitized and wired to the EcoPulse payload", async () => {
  const raw = await readFile(BLUEPRINT_PATH, "utf8");
  const blueprint = JSON.parse(raw);
  const validation = spawnSync(process.execPath, [VALIDATOR_PATH.pathname, BLUEPRINT_PATH.pathname], { encoding: "utf8" });
  assert.equal(validation.status, 0, validation.stderr || validation.stdout);
  assert.equal(blueprint.flow[0].module, "gateway:CustomWebHook");
  assert.equal(blueprint.metadata.instant, true);

  const modules = JSON.stringify(blueprint);
  assert.match(modules, /google-sheets:addRow/);
  assert.match(modules, /telegram:SendReplyMessage/);
  assert.match(modules, /\{\{1\.report_id\}\}/);
  assert.match(modules, /\{\{1\.notify\}\}/);
  assert.equal(raw.includes("hook.eu1.make.com/"), false);
});

test("the sample webhook payload matches the fields the scenario maps", async () => {
  const sample = JSON.parse(await readFile(SAMPLE_PATH, "utf8"));
  const live = buildMakeReportPayload(
    {
      ...buildSeedReports()[0],
      id: sample.report_id,
      source: "citizen",
      category: sample.category,
      severity: sample.severity,
      status: sample.status,
      title: sample.title,
      description: sample.description,
      locationName: sample.location_name,
      lat: sample.lat,
      lng: sample.lng,
      trustScore: sample.trust_score,
      confirmations: sample.confirmations,
      sha256: sample.sha256,
      createdAt: sample.created_at,
      walletAddress: "should-not-appear",
      imageUrl: "https://example.com/nope.jpg",
    },
    sample.event,
  );
  for (const key of [
    "event",
    "source",
    "report_id",
    "category",
    "category_label",
    "severity",
    "severity_label",
    "status",
    "title",
    "description",
    "location_name",
    "lat",
    "lng",
    "trust_score",
    "confirmations",
    "sha256",
    "created_at",
    "notify",
  ] as const) {
    assert.equal(key in sample, true, key);
    assert.equal(sample[key], live[key], key);
  }
  assert.equal(JSON.stringify(sample).includes("should-not-appear"), false);
});
