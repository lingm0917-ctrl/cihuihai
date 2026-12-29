import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

/**
 * Emits a self-destructing sw.js in Capacitor builds so any zombie Workbox
 * Service Worker from an older build is immediately purged and unregistered.
 */
function capacitorSwKillSwitchPlugin(): Plugin {
  return {
    name: "capacitor-sw-kill-switch",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: [
          'self.addEventListener("install", () => { self.skipWaiting(); });',
          'self.addEventListener("activate", (event) => {',
          "  event.waitUntil((async () => {",
          "    const keys = await caches.keys();",
          "    await Promise.all(keys.map((k) => caches.delete(k)));",
          "    await self.registration.unregister();",
          '    const clients = await self.clients.matchAll({ type: "window" });',
          "    for (const c of clients) c.navigate(c.url);",
          "  })());",
          "});"
        ].join("\n")
      });
    }
  };
}

export default defineConfig(({ mode }) => {
  const isCapacitorApp = mode === "capacitor";

  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(isCapacitorApp
        ? [capacitorSwKillSwitchPlugin()]
        : [
            VitePWA({
              registerType: "autoUpdate",
              includeAssets: ["icons/icon-192.png", "icons/icon-512.png"],
              manifest: {
                name: "词汇海 · LexiQuest",
                short_name: "词汇海",
                description: "雅思词汇与 DK 实景图解记忆剧场",
                theme_color: "#F5F5F7",
                background_color: "#F7F8FA",
                display: "standalone",
                orientation: "portrait",
                start_url: "/",
                icons: [
                  {
                    src: "/icons/icon-192.png",
                    sizes: "192x192",
                    type: "image/png",
                    purpose: "any maskable"
                  },
                  {
                    src: "/icons/icon-512.png",
                    sizes: "512x512",
                    type: "image/png",
                    purpose: "any maskable"
                  }
                ]
              },
              workbox: {
                globPatterns: ["**/*.{js,css,html,svg,png,jpg,webp,woff2}"],
                maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
                navigateFallbackDenylist: [/^\/api\//, /^\/media\//]
              }
            })
          ])
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            "react-vendor": ["react-dom", "react", "zustand"],
            "motion-vendor": ["framer-motion", "lucide-react"]
          }
        }
      }
    },
    server: {
      proxy: {
        "/api": {
          target: "http://127.0.0.1:8100",
          changeOrigin: true
        },
        "/media": {
          target: "http://127.0.0.1:8100",
          changeOrigin: true
        }
      }
    }
  };
});
