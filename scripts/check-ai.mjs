import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import * as nextEnv from "@next/env";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pythonCandidates = process.platform === "win32"
  ? [resolve(root, ".venv/Scripts/python.exe"), resolve(root, "backend/.venv/Scripts/python.exe")]
  : [resolve(root, ".venv/bin/python"), resolve(root, "backend/.venv/bin/python")];
const python = pythonCandidates.find(existsSync);

if (!python || !existsSync(resolve(root, ".env"))) {
  console.error("The AI check needs the root .env and an installed backend Python environment.");
  process.exit(2);
}

// Use exactly the loader used by dev-api; never render the loaded values.
const { loadEnvConfig } = nextEnv.default ?? nextEnv;
loadEnvConfig(root);
const child = spawn(python, ["-m", "cli.check_ai"], {
  cwd: resolve(root, "backend"),
  env: process.env,
  stdio: "inherit",
  windowsHide: true,
});
child.once("error", () => {
  console.error("The AI connectivity check could not start.");
  process.exitCode = 2;
});
child.once("exit", (code) => {
  process.exitCode = code ?? 1;
});
