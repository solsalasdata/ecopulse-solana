import "server-only";
import { approximateCoordinate } from "../report-location";
import type { Category, EcoReport, Severity } from "../types";

const CATEGORY_LABELS: Record<Category, string> = {
  fire: "Incendio / Calor",
  frost: "Helada",
  drought: "Sequía / Humedal",
  flood: "Inundación / Alud",
};

const SEVERITY_LABELS: Record<Severity, string> = {
  low: "Baja",
  medium: "Media",
  high: "Alta",
  critical: "Crítica",
};

export type MakeReportEvent = "report.created" | "report.confirmed";

export interface MakeReportPayload {
  event: MakeReportEvent;
  source: "citizen";
  report_id: string;
  category: EcoReport["category"];
  category_label: string;
  severity: EcoReport["severity"];
  severity_label: string;
  status: EcoReport["status"];
  title: string;
  description: string;
  location_name: string;
  lat: number;
  lng: number;
  trust_score: number;
  confirmations: number;
  sha256: string;
  created_at: string;
  notify: boolean;
}

const MAKE_WEBHOOK_HOST = /^(?:hook\.make\.com|hook\.(?:eu1|eu2|us1|us2)\.make\.com)$/;
const MAKE_WEBHOOK_PATH = /^\/[A-Za-z0-9_-]{16,128}$/;
const DELIVERY_TIMEOUT_MS = 4_000;

function neutralizeSheetFormula(value: string) {
  return /^(?:\s*[=+\-@]|[\t\r\n])/.test(value) ? `'${value}` : value;
}

function isRelevant(report: EcoReport) {
  if (report.severity === "high" || report.severity === "critical") return true;
  return (report.category === "fire" || report.category === "flood") && report.severity !== "low";
}

function shouldNotify(report: EcoReport, event: MakeReportEvent) {
  if (!isRelevant(report)) {
    return event === "report.confirmed" && report.status === "verified" && report.confirmations === 1 && report.severity !== "low";
  }
  if (event === "report.created") return true;
  return false;
}

export function shouldEmitMakeConfirm(report: EcoReport) {
  return report.source === "citizen" && report.status === "verified";
}

export function isAllowedMakeWebhookUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && MAKE_WEBHOOK_HOST.test(url.hostname) && MAKE_WEBHOOK_PATH.test(url.pathname) && !url.search && !url.hash;
  } catch {
    return false;
  }
}

export function buildMakeReportPayload(report: EcoReport, event: MakeReportEvent): MakeReportPayload {
  return {
    event,
    source: "citizen",
    report_id: report.id,
    category: report.category,
    category_label: CATEGORY_LABELS[report.category],
    severity: report.severity,
    severity_label: SEVERITY_LABELS[report.severity],
    status: report.status,
    title: neutralizeSheetFormula(report.title),
    description: neutralizeSheetFormula(report.description),
    location_name: neutralizeSheetFormula(report.locationName),
    lat: approximateCoordinate(report.lat),
    lng: approximateCoordinate(report.lng),
    trust_score: report.trustScore,
    confirmations: report.confirmations,
    sha256: report.sha256,
    created_at: report.createdAt,
    notify: shouldNotify(report, event),
  };
}

export async function deliverMakeReportEvent(report: EcoReport, event: MakeReportEvent) {
  if (report.source !== "citizen") return;
  const webhookUrl = process.env.MAKE_WEBHOOK_URL?.trim() ?? "";
  if (!webhookUrl) return;
  if (!isAllowedMakeWebhookUrl(webhookUrl)) {
    console.warn("[EcoPulse] MAKE_WEBHOOK_URL no es un webhook HTTPS de Make");
    return;
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const apiKey = process.env.MAKE_WEBHOOK_API_KEY?.trim();
  if (apiKey) headers["x-make-apikey"] = apiKey;

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(buildMakeReportPayload(report, event)),
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    });
    if (!response.ok) console.warn("[EcoPulse] Make no aceptó el aviso del reporte");
  } catch {
    console.warn("[EcoPulse] No se pudo notificar a Make");
  }
}
