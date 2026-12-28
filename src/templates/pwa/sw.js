/* global offline */
const prefix = 'brixa-offline:' + encodeURIComponent(offline.project) + ':' + self.registration.scope + ':'
const cacheName = prefix + offline.version
const directory = new URL('./offline/' + offline.version + '/', self.registration.scope)
const page = new URL('offline.html', directory).href
const assets = new Set(['offline.css', 'offline.js'].map(file => new URL(file, directory).href))

async function installPage() {
  const cache = await caches.open(cacheName)
  for (const [file, [type, body]] of Object.entries(offline.files)) {
    const headers = {
      'Content-Type': type + '; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    }
    const content = body.replaceAll('@@DIRECTORY@@', directory.pathname)
    await cache.put(new URL(file, directory).href, new Response(content, { headers }))
  }
}

async function removeOldVersions() {
  for (const name of await caches.keys()) {
    if (name === cacheName || !name.startsWith(prefix)) continue
    if (/^[a-f0-9]{64}$/.test(name.slice(prefix.length))) await caches.delete(name)
  }
}

self.addEventListener('install', event => event.waitUntil(installPage()))
self.addEventListener('activate', event => event.waitUntil(removeOldVersions()))

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  if (assets.has(request.url)) {
    event.respondWith(caches.match(request.url, { cacheName }))
    return
  }
  const url = new URL(request.url)
  if (request.mode !== 'navigate' || url.origin !== self.location.origin || url.search) return
  if (!['/', '/login', '/app'].includes(url.pathname) && !url.pathname.startsWith('/app/')) return

  event.respondWith(fetch(request, { cache: 'no-store' }).catch(() => caches.match(page, { cacheName })))
})
