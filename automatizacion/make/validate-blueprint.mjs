#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const SECRET_PATTERNS = [
  /https?:\/\/hook\.(?:[a-z0-9]+\.)?make\.com\/[A-Za-z0-9_-]{8,}/i,
  /\b\d{8,}:[A-Za-z0-9_-]{30,}\b/,
  /xox[baprs]-/i,
  /BEGIN (?:RSA |OPENSSH )?PRIVATE KEY/,
];

function walkModules(flow, visit) {
  for (const entry of flow ?? []) {
    visit(entry);
    for (const route of entry.routes ?? []) walkModules(route.flow, visit);
    walkModules(entry.onerror, visit);
  }
}

export function validateMakeBlueprint(blueprint, raw = JSON.stringify(blueprint)) {
  const errors = [];
  if (!blueprint || typeof blueprint !== "object" || Array.isArray(blueprint)) {
    return { ok: false, errors: ["El blueprint tiene que ser un objeto JSON."] };
  }
  if (typeof blueprint.name !== "string" || !blueprint.name.trim()) errors.push("Falta name.");
  if (!Array.isArray(blueprint.flow) || blueprint.flow.length === 0) errors.push("Falta flow con módulos.");
  if (!blueprint.metadata || typeof blueprint.metadata !== "object") errors.push("Falta metadata.");
  if (blueprint.metadata?.instant !== true) errors.push("metadata.instant tiene que ser true para un webhook instantáneo.");
  if ("blueprint" in blueprint || "subflows" in blueprint) errors.push("El archivo parece un envoltorio, no un blueprint {name, flow, metadata}.");

  const ids = new Set();
  const modules = [];
  walkModules(blueprint.flow, (mod) => {
    modules.push(mod);
    if (!Number.isInteger(mod?.id) || mod.id < 1) errors.push("Hay un módulo sin id entero positivo.");
    else if (ids.has(mod.id)) errors.push(`Id de módulo duplicado: ${mod.id}.`);
    else ids.add(mod.id);
    if (typeof mod?.module !== "string" || !/^[a-z0-9-]+:[A-Za-z0-9_]+$/.test(mod.module)) {
      errors.push(`Nombre de módulo inválido: ${mod?.module ?? "(vacío)"}.`);
    }
    if (!Number.isInteger(mod?.version)) errors.push(`El módulo ${mod?.id ?? "?"} no declara version.`);
    const params = mod?.parameters ?? {};
    for (const key of ["__IMTCONN__", "__IMTKEY__", "__IMTHOOK__", "hook", "account", "makeConnectionId"]) {
      if (params[key] !== undefined && params[key] !== null && params[key] !== "") {
        errors.push(`El módulo ${mod.id} incluye ${key}; las conexiones y el webhook se crean después de importar.`);
      }
    }
    if (mod?.module === "gateway:CustomWebHook" && params && Object.keys(params).length > 0) {
      errors.push("CustomWebHook tiene que importarse sin hook ni URL.");
    }
    if (mod?.mapper?.spreadsheetId) errors.push("spreadsheetId tiene que quedar vacío.");
    if (typeof mod?.mapper?.chatId === "string" && mod.mapper.chatId !== "YOUR_TELEGRAM_CHAT_ID") {
      errors.push("chatId tiene que ser el marcador YOUR_TELEGRAM_CHAT_ID.");
    }
  });

  if (blueprint.flow?.[0]?.module !== "gateway:CustomWebHook") errors.push("El primer módulo tiene que ser gateway:CustomWebHook.");
  if (!modules.some((mod) => mod.module === "google-sheets:addRow")) errors.push("Falta google-sheets:addRow.");
  if (!modules.some((mod) => mod.module === "telegram:SendReplyMessage")) errors.push("Falta telegram:SendReplyMessage.");

  const serialized = typeof raw === "string" ? raw : JSON.stringify(blueprint);
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(serialized)) errors.push(`El blueprint contiene un secreto o una URL real (${pattern}).`);
  }
  if (/"spreadsheetId"\s*:\s*"[^"]+"/.test(serialized)) errors.push("Hay un spreadsheetId no vacío.");

  return { ok: errors.length === 0, errors };
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (entry === import.meta.url) {
  const target = process.argv[2] ?? new URL("./ecopulse-reportes.blueprint.json", import.meta.url);
  const raw = await readFile(target, "utf8");
  let blueprint;
  try {
    blueprint = JSON.parse(raw);
  } catch {
    console.error("El archivo no es JSON válido.");
    process.exit(1);
  }
  const result = validateMakeBlueprint(blueprint, raw);
  if (!result.ok) {
    for (const error of result.errors) console.error(error);
    process.exit(1);
  }
  console.log("Blueprint válido: forma {name, flow, metadata}, sin credenciales ni URLs reales.");
}
