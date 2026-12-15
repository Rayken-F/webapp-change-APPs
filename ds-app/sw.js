"use strict";

const CACHE="ds-app-shell-dafu-catalog-20261215";

const STATIC=[
  "./",
  "./index.html",
  "./app.css",
  "./app.js?v=dafu-catalog-20261215",
  "./rt-schedule-model.js",
  "./rt-schedule-board.js",
  "./rt-schedule-board.css",
  "./oqc-bootstrap.js",
  "./auth-transport.js",
  "./auth-bridge.js",
  "./shell-ux.css",
  "./shell-ux.js",
  "./production-enhancements.css",
  "./production-enhancements.js",
  "./production-keyboard-guard.js?v=dafu-20261204",
  "../ds-app-grinding-recovery-rc/rc-line-nav-v8.css",
  "../ds-app-grinding-recovery-rc/rc-shell-stability-v9.css",
  "../ds-app-grinding-recovery-rc/rc-nav-visibility-guard-v12.js",
  "../ds-app-grinding-recovery-rc/rc-shell-stability-v9.js",
  "../ds-app-grinding-recovery-rc/rc-quickbar-keeper-v6.js",
  "../ds-app-grinding-recovery-rc/grinding-ui-safe-rc.js",
  "../ds-app-grinding-recovery-rc/operator-session-rc-v5.js",
  "./config.js?v=dafu-20261204",
  "./manifest.json",
  "./portal-gate.js",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

self.addEventListener("install",event=>event.waitUntil(
  caches.open(CACHE)
    .then(cache=>cache.addAll(STATIC))
    .then(()=>self.skipWaiting())
));

self.addEventListener("activate",event=>event.waitUntil(
  caches.keys()
    .then(keys=>Promise.all(
      keys
        .filter(key=>key!==CACHE)
        .map(key=>caches.delete(key))
    ))
    .then(()=>self.clients.claim())
));

self.addEventListener("fetch",event=>{
  if(event.request.method!=="GET") return;

  const url=new URL(event.request.url);
  if(url.origin!==location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then(response=>{
        const copy=response.clone();
        caches.open(CACHE)
          .then(cache=>cache.put(event.request,copy));
        return response;
      })
      .catch(()=>caches.match(event.request))
  );
});
