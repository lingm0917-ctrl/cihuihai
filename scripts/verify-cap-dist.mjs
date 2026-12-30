import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PLACEHOLDER_HOST_RE = /your-domain\.example\.com/i;
const HTTPS_API_RE = /https:\/\/[a-zA-Z0-9.-]+\/api\/v1/;

function parseExpectedApiUrl(projectRoot) {
  const envCapPath = path.join(projectRoot, ".env.capacitor");
  if (!fs.existsSync(envCapPath)) return null;
  const content = fs.readFileSync(envCapPath, "utf-8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (k === "VITE_API_BASE_URL" && v) {
      return v.replace(/\/+$/, "");
    }
  }
  return null;
}

/**
 * Verify that `dist/` built for Capacitor Android contains:
 * 1. Kill-switch `sw.js` WITHOUT Workbox / precacheAndRoute (and no workbox-*.js files)
 * 2. Production HTTPS API base URL baked into JS bundles (never example placeholder)
 *
 * @param {string} distDir
 * @param {{ expectedApiBase?: string | null }} [options]
 * @returns {{ ok: boolean, errors: string[], apiBaseFound: string | null }}
 */
export function verifyCapDist(distDir, options = {}) {
  const errors = [];

  if (!fs.existsSync(distDir)) {
    return { ok: false, errors: [`dist directory not found: ${distDir}`], apiBaseFound: null };
  }

  const indexPath = path.join(distDir, "index.html");
  if (!fs.existsSync(indexPath)) {
    errors.push("Missing dist/index.html");
  }

  // 1. Check sw.js does not contain Workbox
  const swPath = path.join(distDir, "sw.js");
  if (!fs.existsSync(swPath)) {
    errors.push("Missing dist/sw.js (expected Capacitor SW kill-switch)");
  } else {
    const swContent = fs.readFileSync(swPath, "utf-8");
    if (/workbox/i.test(swContent) || /precacheAndRoute/i.test(swContent)) {
      errors.push("dist/sw.js contains Workbox runtime! Capacitor build must use kill-switch SW (run `npm run build:app`).");
    }
    if (!/unregister/i.test(swContent)) {
      errors.push("dist/sw.js does not contain service worker unregister kill-switch.");
    }
  }

  // Ensure no workbox-*.js artifacts leaked into dist/
  const rootEntries = fs.readdirSync(distDir);
  const workboxFiles = rootEntries.filter((name) => /^workbox-.*\.js$/i.test(name));
  if (workboxFiles.length > 0) {
    errors.push(`Found unexpected Workbox bundle(s) in dist/: ${workboxFiles.join(", ")}`);
  }

  // 2. Check compiled JS assets contain production HTTPS API base URL
  const assetsDir = path.join(distDir, "assets");
  let jsFiles = [];
  if (fs.existsSync(assetsDir)) {
    jsFiles = fs
      .readdirSync(assetsDir)
      .filter((f) => f.endsWith(".js"))
      .map((f) => path.join(assetsDir, f));
  }
  if (jsFiles.length === 0) {
    errors.push("No compiled JS assets found in dist/assets/");
  }

  const expectedApiBase =
    options.expectedApiBase !== undefined
      ? options.expectedApiBase
      : parseExpectedApiUrl(path.resolve(distDir, ".."));

  let apiBaseFound = null;
  for (const file of jsFiles) {
    const content = fs.readFileSync(file, "utf-8");
    if (expectedApiBase) {
      if (content.includes(expectedApiBase)) {
        apiBaseFound = expectedApiBase;
        break;
      }
    }
    const match = content.match(HTTPS_API_RE);
    if (match && !PLACEHOLDER_HOST_RE.test(match[0])) {
      apiBaseFound = match[0];
      if (!expectedApiBase) break;
    }
  }

  if (expectedApiBase && PLACEHOLDER_HOST_RE.test(expectedApiBase)) {
    errors.push(`Configured VITE_API_BASE_URL is still a placeholder: ${expectedApiBase}`);
  } else if (expectedApiBase && apiBaseFound !== expectedApiBase) {
    errors.push(
      `Compiled Capacitor bundle does not contain expected production API base URL: ${expectedApiBase}`
    );
  } else if (!apiBaseFound) {
    errors.push(
      "Compiled Capacitor bundle does not contain a valid production HTTPS /api/v1 URL."
    );
  }

  return { ok: errors.length === 0, errors, apiBaseFound };
}

const isCliEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCliEntry) {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const distDir = path.join(projectRoot, "dist");
  const result = verifyCapDist(distDir);
  if (!result.ok) {
    console.error("[verify-cap-dist] FAILED:");
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(`[verify-cap-dist] OK: clean kill-switch sw.js & API base ${result.apiBaseFound}`);
}
