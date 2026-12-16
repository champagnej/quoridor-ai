"use strict";

/* 
* A service worker is required for an webpage (or web app) to keep cache
* so that the webpage can be loaded without an internet connection
* if the cache was once saved on the local device.
*
* This service worker script alomost copied from:
* https://developers.google.com/web/fundamentals/primers/service-workers/
*/

const CACHE_NAME = 'quoridor-ai-cache-v1.0.52';
const urlsToCache = [
    './',
    './style.css',
    './js/game.js',
    './js/game-four.js',
    './js/four-bot.js',
    './js/four-worker.js',
    './js/maps.js',
    './js/map-editor.js',
    './js/ai.js',
    './js/customize.js',
    './js/howto.js',
    './js/pages.js',
    './js/tactics.js',
    './js/tactics-page.js',
    './js/view.js',
    './js/controller.js',
    './js/worker.js',
    './js/analysis-worker.js',
    './js/analysis.js',
    './js/analysis-board.js',
    './js/engine.js',
    './js/engine-any.js',
    './js/waiting.js',
    './js/exact.js',
    './js/endgame.js',
    './js/bot.js',
    './js/best-line.js',
    './js/recorder.js',
    './js/neteval.js',
    './js/net-weights.js',
    './js/bench-worker.js',
    './meta/manifest.json',
    './meta/icons_192.png',
    './meta/icons_512.png',
    './meta/apple_splash.png',
    './meta/icons_square.png'
];

const scope = self.registration.scope;
const shell = new URL('./', scope);
const assetUrls = paths => new Set(paths.map(path => new URL(path, scope).href));
const precached = assetUrls(urlsToCache);
const labsScripts = assetUrls(['./js/online.js', './js/solve-card.js', './js/solve-map.js', './data/puzzles-small-hard.json', './data/puzzles-small-search.json', './data/puzzles-calc.json', './data/puzzle-spacing.json', './js/ratings.js', './data/rating-calibration.json']);
const lazyAssets = assetUrls(['./js/solve-worker.js', './js/perfect-worker.js', './js/prover.js', './data/puzzles.json', './data/puzzles-hard.json', './data/puzzles-multi.json']);
for (const url of labsScripts) lazyAssets.add(url);

self.addEventListener('install', function(event) {
    // Revalidate the HTTP cache when installing a release.
    event.waitUntil(caches.open(CACHE_NAME).then(cache =>
        cache.addAll(urlsToCache.map(url => new Request(url, {cache: 'no-cache'})))));
});

self.addEventListener('fetch', function(event) {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    const appNavigation = request.mode === 'navigate' && url.origin === shell.origin &&
        (url.pathname === shell.pathname || url.pathname === shell.pathname + 'index.html');
    const key = appNavigation ? shell.href : url.href;
    const lazy = !appNavigation && lazyAssets.has(key);
    if (!precached.has(key) && !lazy) return;

    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        const hit = await cache.match(key);
        if (hit) return hit;
        const response = await fetch(request);
        if (lazy && response.ok) {
            event.waitUntil(cache.put(key, response.clone()).catch(() => {}));
        }
        return response;
    })());
});

self.addEventListener('activate', function(event) {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names.filter(name => name.startsWith('quoridor-ai-cache-') && name !== CACHE_NAME)
            .map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener('message', function(event) {
    if (event.data?.action === 'skipWaiting') self.skipWaiting();
    if (event.data?.action === 'cacheLabsScripts') {
        // A first Labs visit can load scripts while this worker is still installing.
        event.waitUntil((async () => {
            const cache = await caches.open(CACHE_NAME);
            await Promise.allSettled([...labsScripts].map(async url => {
                if (!(await cache.match(url))) await cache.add(url);
            }));
        })());
    }
});
