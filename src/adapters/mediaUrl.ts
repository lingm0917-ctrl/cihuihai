import { Capacitor } from "@capacitor/core";

const DEFAULT_NATIVE_ORIGIN = "https://lexi.lifemuseum.xyz";
const isNative = Capacitor.isNativePlatform();

const envApiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "");

const rawApiBase = envApiBase || (isNative ? `${DEFAULT_NATIVE_ORIGIN}/api/v1` : "/api/v1");

export const API_BASE = rawApiBase;

function inferOriginFromApiBase(base: string): string {
  if (!/^https?:\/\//i.test(base)) return "";
  try {
    return new URL(base).origin;
  } catch {
    return "";
  }
}

export const MEDIA_ORIGIN =
  (import.meta.env.VITE_MEDIA_ORIGIN as string | undefined)?.replace(/\/+$/, "") ||
  inferOriginFromApiBase(rawApiBase) ||
  (isNative ? DEFAULT_NATIVE_ORIGIN : "");

/**
 * Resolve backend media URLs (`/media/dk/...`, `/media/audio/...`, `/media/words/...`)
 * cleanly in both Web (relative same-origin) and Capacitor Native App (absolute HTTPS origin).
 */
export function resolveMediaUrl(url: string | null | undefined): string {
  if (!url) return "";
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  if (MEDIA_ORIGIN && url.startsWith("/media/")) {
    return `${MEDIA_ORIGIN}${url}`;
  }
  return url;
}
