"""Build an installable PWA from index.html into dist/.
The artifact version (index.html) gets realtime multiplayer from Claude's shared db.
This standalone build runs the same game with on-device saving (no Claude runtime)."""
import json, pathlib, re
root = pathlib.Path(__file__).parent
dist = root / 'dist'; dist.mkdir(exist_ok=True)
src = (root / 'index.html').read_text()
VERSION = str(abs(hash(src)) % 10**8)
head = '''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#6fc0f4">
<meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Tiny Town">
<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icon-192.png">
<script>window.TTT_PWA=true;if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));</script>
</head><body>'''
(dist / 'index.html').write_text(head + src + '</body></html>')
(dist / 'manifest.webmanifest').write_text(json.dumps({
  "name": "Tiny Town Together", "short_name": "Tiny Town", "start_url": "./", "scope": "./",
  "display": "standalone", "orientation": "any", "background_color": "#6fc0f4", "theme_color": "#6fc0f4",
  "description": "A cosy co-op city builder. Build together, hide surprises for each other.",
  "icons": [{"src": "icon-192.png", "sizes": "192x192", "type": "image/png"},
            {"src": "icon-512.png", "sizes": "512x512", "type": "image/png"},
            {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
            {"src": "icon.svg", "sizes": "any", "type": "image/svg+xml"}]}, indent=2))
(dist / 'sw.js').write_text(f'''const C='ttt-{VERSION}';
const SHELL=['./','index.html','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png','https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'];
self.addEventListener('install',e=>{{e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))}});
self.addEventListener('activate',e=>{{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))}});
self.addEventListener('fetch',e=>{{if(e.request.method!=='GET'||/\\/(api|ws|healthz)/.test(new URL(e.request.url).pathname))return;
  e.respondWith(caches.match(e.request).then(hit=>{{const net=fetch(e.request).then(r=>{{if(r.ok||r.type==='opaque'){{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp))}}return r}}).catch(()=>hit);return hit||net}}))}});
''')
(dist / 'icon.svg').write_text((root / 'assets/icon.svg').read_text())
print('built dist/ version', VERSION)
