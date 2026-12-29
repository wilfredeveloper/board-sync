#!/usr/bin/env node
import { nodeProblem } from "../server/exit.mjs";
import { runNpm } from "../server/npm.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const command = args.find((arg) => arg !== "--json") ?? "help";

function fail(code, message) {
  if (json) console.log(JSON.stringify({ ok: false, error: message }));
  else console.error(message);
  process.exit(code);
}

const problem = nodeProblem();
if (problem) fail(3, problem);

if (command === "install") {
  try {
    runNpm(["install"], { json });
  } catch (error) {
    fail(1, error instanceof Error ? error.message : "npm install failed.");
  }
}

let main;
try {
  ({ main } = await import("../server/cli.mjs"));
} catch (error) {
  if (error && error.code === "ERR_MODULE_NOT_FOUND") {
    fail(5, "Dependencies are not installed yet. Run the install command first.");
  }
  throw error;
}

const code = await main(args);
process.exit(code);
