import { readFileSync } from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import { ROOT } from "../server/paths.mjs";

const OWNER = "owner";
const schema = JSON.parse(readFileSync(path.join(ROOT, "data", "board.schema.json"), "utf8"));
const ajv = new Ajv({ allErrors: true });
const checkItem = ajv.compile(schema);
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function isRealDate(value) {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function isValidTimestamp(value) {
  return typeof value === "string" && isRealDate(value) && (value.length === 10 || !Number.isNaN(Date.parse(value)));
}

export function isTimeZone(value) {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: value }).format(new Date());
    return typeof value === "string" && value.length > 0 && value.length < 80;
  } catch {
    return false;
  }
}

export function validateBots(bots) {
  if (!Array.isArray(bots)) return ["bots must be an array"];
  const errors = [];
  const keys = new Set();
  const ids = new Set();
  for (const [i, raw] of bots.entries()) {
    if (typeof raw !== "object" || raw === null) {
      errors.push(`bots[${i}] must be an object`);
      continue;
    }
    if (typeof raw.key !== "string" || !SLUG.test(raw.key)) errors.push(`bots[${i}].key is invalid`);
    if (raw.key === OWNER) errors.push(`bot key "${OWNER}" is reserved`);
    if (typeof raw.name !== "string" || !raw.name.trim()) errors.push(`bots[${i}].name is required`);
    if (raw.id !== undefined && (typeof raw.id !== "string" || !UUID.test(raw.id))) errors.push(`bots[${i}].id must be a UUID`);
    if (typeof raw.key === "string") {
      if (keys.has(raw.key)) errors.push(`duplicate bot key "${raw.key}"`);
      keys.add(raw.key);
    }
    if (typeof raw.id === "string") {
      const id = raw.id.toLowerCase();
      if (ids.has(id)) errors.push("duplicate bot id");
      ids.add(id);
    }
    const extra = Object.keys(raw).filter((k) => !["key", "name", "id"].includes(k));
    if (extra.length) errors.push(`bots[${i}] has unknown field(s) ${extra.join(", ")}`);
  }
  return errors;
}

export function validateItem(item, bots) {
  if (!checkItem(item)) {
    return (checkItem.errors ?? []).map((e) => {
      const extra = e.keyword === "additionalProperties" ? ` (${String(e.params.additionalProperty)})` : "";
      return `schema: ${e.instancePath || "/"} ${e.message ?? "is invalid"}${extra}`;
    });
  }
  const errors = [];
  const keys = new Set(bots.map((b) => b.key));
  if (!keys.has(item.ownerBot)) errors.push(`ownerBot "${item.ownerBot}" is not in bots`);
  for (const key of item.collaboratorBots) {
    if (!keys.has(key)) errors.push(`collaborator "${key}" is not in bots`);
  }
  for (const field of ["deadline", "createdAt", "updatedAt"]) {
    const v = item[field];
    if (v !== null && !isValidTimestamp(v)) errors.push(`${field} "${v}" is not a real date`);
  }
  item.history.forEach((h, i) => {
    if (h.by !== OWNER && !keys.has(h.by)) errors.push(`history[${i}].by "${h.by}" is not a bot key or "owner"`);
    if (!isValidTimestamp(h.at)) errors.push(`history[${i}].at "${h.at}" is not a real date`);
    else if (i > 0 && isValidTimestamp(item.history[i - 1].at) && Date.parse(normalize(item.history[i - 1].at)) > Date.parse(normalize(h.at))) {
      errors.push(`history[${i}] is older than history[${i - 1}]`);
    }
  });
  return errors;
}

function normalize(value) {
  return value.length === 10 ? value + "T00:00:00Z" : value;
}

export function sameEntry(a, b) {
  return a.at === b.at && a.by === b.by && a.note === b.note;
}
