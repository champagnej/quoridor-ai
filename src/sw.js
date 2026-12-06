"use strict";

/* 
* A service worker is required for an webpage (or web app) to keep cache
* so that the webpage can be loaded without an internet connection
* if the cache was once saved on the local device.
*
* This service worker script alomost copied from:
* https://developers.google.com/web/fundamentals/primers/service-workers/
*/

const CACHE_NAME = 'quoridor-ai-cache-v1.0.10';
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
    './js/online.js',
    './js/howto.js',
    './js/pages.js',
    './js/tactics.js',
    './js/tactics-page.js',
    './data/puzzles.json',
    './js/view.js',
    './js/controller.js',
    './js/worker.js',
    './js/analysis-worker.js',
    './js/analysis.js',
    './js/analysis-board.js',
    './js/engine.js',
    './js/engine-any.js',
    './js/solve-map.js',
    './js/solve-card.js',
    './js/solve-worker.js',
    './js/perfect-worker.js',
    './js/waiting.js',
    './js/exact.js',
    './js/prover.js',
    './js/endgame.js',
    './js/bot.js',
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

self.addEventListener('install', function(event) {
    // Perform install steps
    event.waitUntil(
        caches.open(CACHE_NAME).then(function(cache) {
            //console.log('Opened cache');
            return cache.addAll(urlsToCache.map(function(url) {
                // Without this "no-cache" option,
                // the browser may use resources in its HTTP cache (disk cache)
                // without checking them by communicating with the remote server.
                return new Request(url, {cache: "no-cache"});
            }));
        })
    );
});

self.addEventListener('fetch', function(event) {
    event.respondWith(
        caches.match(event.request).then(function(response) {
            // Cache hit - return response
            if (response) {
                return response;
            }
            return fetch(event.request);
        })
    );
});


self.addEventListener('activate', function(event) {
    let cacheWhitelist = [CACHE_NAME];
    event.waitUntil(
        caches.keys().then(function(cacheNames) {
            return Promise.all(cacheNames.map(function(cacheName) {
                    if (!cacheWhitelist.includes(cacheName)) {
                        return caches.delete(cacheName);
                    }
                })
            );
        })
    );
});

self.addEventListener('message', function (event) {
    if (event.data.action === 'skipWaiting') {
        self.skipWaiting();
    }
});
