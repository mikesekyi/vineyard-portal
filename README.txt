PWA Assets for The VineYard Portal
===================================

Place these files inside your frontend project:
1. frontend/public/manifest.webmanifest
2. frontend/public/icon-192x192.png
3. frontend/public/icon-512x512.png
4. frontend/public/sw.js (service worker required by Chromium for PWA installability)

Update:
- frontend/index.html: include <link rel="manifest" href="/manifest.webmanifest" /> and <meta name="theme-color" content="#059669" />
- frontend/src/main.jsx: register /sw.js on window load

Build & push from repo root:
cd frontend && npm run build && cd .. && git status && git add . && git commit -m "Add PWA manifest, icons, and service worker" && git push origin main
