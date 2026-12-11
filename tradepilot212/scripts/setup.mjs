import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { secretProblem } from "../src/core/config.js";

const root = process.cwd();
const target = path.join(root, ".env.local");
const example = path.join(root, ".env.example");

if (!fs.existsSync(example)) {
  console.error("Missing .env.example. Run this command from the TradePilot212 project root.");
  process.exit(1);
}

function randomSecret(bytes) {
  return crypto.randomBytes(bytes).toString("base64url");
}

function setValue(text, key, value) {
  const line = `${key}=${value}`;
  const matcher = new RegExp(`^${key}=.*$`, "m");
  return matcher.test(text) ? text.replace(matcher, line) : `${text.trimEnd()}\n${line}\n`;
}

// The file is opened once and read and written through that handle, so nothing can swap it between a check and the
// write: a new one is created owner-only and never over an existing file, and an existing one keeps its contents.
let created;
try {
  created = fs.openSync(target, "wx", 0o600);
} catch (error) {
  if (error?.code !== "EEXIST") throw error;
}

if (created !== undefined) {
  try {
    let text = fs.readFileSync(example, "utf8");
    text = setValue(text, "APP_LOGIN_PASSWORD", `tp-${randomSecret(18)}`);
    text = setValue(text, "AUTH_SIGNING_SECRET", randomSecret(48));
    fs.writeFileSync(created, text, "utf8");
  } finally {
    fs.closeSync(created);
  }
  console.log("Created .env.local with secure OAuth secrets.");
} else {
  const existing = fs.openSync(target, "r+");
  try {
    let text = fs.readFileSync(existing, "utf8");
    let changed = false;
    const password = /^APP_LOGIN_PASSWORD=(.*)$/m.exec(text)?.[1]?.trim() ?? "";
    const signing = /^AUTH_SIGNING_SECRET=(.*)$/m.exec(text)?.[1]?.trim() ?? "";
    if (secretProblem("APP_LOGIN_PASSWORD", password)) {
      text = setValue(text, "APP_LOGIN_PASSWORD", `tp-${randomSecret(18)}`);
      changed = true;
    }
    if (secretProblem("AUTH_SIGNING_SECRET", signing)) {
      text = setValue(text, "AUTH_SIGNING_SECRET", randomSecret(48));
      changed = true;
    }
    if (changed) {
      fs.ftruncateSync(existing, 0);
      fs.writeSync(existing, text, 0, "utf8");
      fs.fchmodSync(existing, 0o600);
      console.log("Updated weak/missing OAuth secrets in .env.local.");
    } else {
      console.log("Existing .env.local kept unchanged.");
    }
  } finally {
    fs.closeSync(existing);
  }
}

console.log("");
console.log("Next:");
console.log("1. Open .env.local");
console.log("2. Paste your Trading 212 Demo and/or Live API key + secret");
console.log("3. Run: pnpm doctor");
console.log("4. Cloudflare: pnpm deploy");
console.log("   Local Node: pnpm dev");
console.log("");
console.log("Never commit .env.local or share its contents.");
