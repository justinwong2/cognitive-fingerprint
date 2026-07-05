/* global console, process */

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const command = process.platform === "win32" ? "electron-vite.cmd" : "electron-vite";
const args = process.argv.slice(2);
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const desktopDirectory = path.resolve(scriptDirectory, "..");
const env = { ...loadDotEnv(path.join(desktopDirectory, ".env")), ...process.env };

delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(command, args, {
  env,
  shell: process.platform === "win32",
  stdio: "inherit",
});

child.on("error", (error) => {
  console.error(`Failed to start electron-vite: ${error.message}`);
  process.exit(1);
});

child.on("exit", (code) => {
  process.exit(code ?? 1);
});

/**
 * @param {string} filePath
 * @returns {Record<string, string>}
 */
function loadDotEnv(filePath) {
  if (!existsSync(filePath)) {
    return {};
  }

  /** @type {Record<string, string>} */
  const values = {};

  for (const rawLine of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    if (!key) {
      continue;
    }

    values[key] = line
      .slice(separatorIndex + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
  }

  return values;
}
