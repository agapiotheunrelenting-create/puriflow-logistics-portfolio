import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/* Which build this is, shown under Account and on the install page so the
   office can tell which version a phone is running: when it was built, and
   the commit Render built it from. PF_BUILD overrides both (the tests). */
const BUILT = process.env.PF_BUILD || new Date().toISOString();
const COMMIT = (process.env.RENDER_GIT_COMMIT || '').slice(0, 7);

/* v161 (Ops' OWASP review, 22 October): the page's own Content-Security-Policy, written into the built index.html.
   The site is a Render static site, whose response headers are Render's (render.yaml asks for frame-ancestors, HSTS
   and the rest); a policy in the page itself holds whatever Render sends. It allows what the app uses and nothing
   else: its own scripts, its server (VITE_API_BASE_URL), the map's tiles, photos and Clara's voice from the server.
   Only in a build: the development server runs scripts of its own. */
function pagePolicy(mode: string): Plugin {
  const env = loadEnv(mode, process.cwd(), '');
  let api = '';
  try { api = env.VITE_API_BASE_URL ? new URL(env.VITE_API_BASE_URL).origin : ''; } catch { api = ''; }
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://tile.openstreetmap.org ${api}`,
    `media-src 'self' data: blob: ${api}`,
    "font-src 'self' data:",
    `connect-src 'self' ${api}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].map((d) => d.trim()).join('; ');
  return {
    name: 'puriflow-page-policy',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<meta charset="UTF-8" />',
      `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="referrer" content="strict-origin-when-cross-origin" />`)
  };
}

export default defineConfig(({ mode }) => ({
  define: {
    __APP_BUILT__: JSON.stringify(BUILT),
    __APP_COMMIT__: JSON.stringify(COMMIT)
  },
  plugins: [
    pagePolicy(mode),
    react(),
    VitePWA({
      /* v88: a new version waits for the driver's Reload, as in Puriflow Ops,
         instead of taking over unseen (it used to, and a phone kept showing
         the old version until the app was opened twice). The page registers
         the worker itself (src/state/appUpdate.ts), looks for a new version
         when the app comes back to the front and every 15 minutes, and shows
         "A new version of Puriflow Logistics is ready. Reload". */
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/*.png', 'screenshots/*.png'],
      manifest: {
        /* The identity the phone knows the app by. '/' is what it has always
           been (the default when no id was set), so nothing installed is
           orphaned; the office's PWABuilder manifest of 27 September
           proposed a new id, a landscape lock and a broken start_url, none
           of which was taken. */
        id: '/',
        start_url: '/',
        scope: '/',
        lang: 'en-ZA',
        dir: 'ltr',
        name: 'Puriflow Logistics',
        short_name: 'Puriflow',
        description: 'Puriflow driver delivery and operations app',
        theme_color: '#0C4265',
        background_color: '#F4F7FA',
        display: 'standalone',
        /* v113 (DRV-06): the phone decides — portrait in portrait, landscape
           when it is turned and unlocked (a tablet in a van's cradle). */
        orientation: 'any',
        categories: ['business', 'productivity', 'navigation'],
        /* v85 (from the office's PWABuilder files of 30 September, where
           sound): opening the app from its icon brings the window already
           open to the front instead of a second one — the app signs one
           window in at a time, so a second window would sign the first out. */
        launch_handler: { client_mode: ['focus-existing', 'auto'] },
        /* Long-press the icon: straight to the day's work. A route the role
           does not have lands on that role's own home. */
        shortcuts: [
          { name: 'Rentals run sheet', short_name: 'Run sheet', url: '/run-sheet', icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Refill & exchange', short_name: 'Refills', url: '/refill', icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Home', short_name: 'Home', url: '/', icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }] }
        ],
        /* Shown in the install dialog on Android and on a computer: the
           sign-in screen only — no customer, no figure. */
        screenshots: [
          { src: 'screenshots/signin-narrow.png', sizes: '780x1688', type: 'image/png', form_factor: 'narrow', label: 'Sign in with the login code the office gave you' },
          { src: 'screenshots/signin-wide.png', sizes: '1280x800', type: 'image/png', form_factor: 'wide', label: 'Sign in on a laptop or tablet' }
        ],
        /* The Play Store build is the same app: a phone that has it installed
           is not offered the web install (the install card asks the browser,
           getInstalledRelatedApps). The web app is preferred — false — so the
           browser never sends someone to the store instead. */
        related_applications: [
          { platform: 'play', id: 'com.onrender.puriflow_logistics.twa', url: 'https://play.google.com/store/apps/details?id=com.onrender.puriflow_logistics.twa' },
          { platform: 'webapp', url: 'https://puriflow-logistics.onrender.com/manifest.webmanifest' }
        ],
        prefer_related_applications: false,
        /* The van tile (public/favicon.svg). The maskable one fills the
           square with the van inside the safe circle, because Android crops
           home-screen icons to its own shape. */
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        /* The push handler (public/push-sw.js) is pulled into the generated
           service worker: it shows the notification and opens the app on a tap.
           public/update-sw.js is the one-time step from the builds before v88,
           which cannot show Reload: it takes over and reloads them once. */
        importScripts: ['push-sw.js', 'update-sw.js'],
        // Never cache API calls — the offline queue (src/state/offlineQueue.ts) handles
        // completion submissions explicitly; blind network-first caching of /me/round etc.
        // would show a driver a stale round after a real change.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
            handler: 'NetworkOnly'
          },
          /* v97: the guide's pictures, kept once seen so the tutorials read
             the same with no signal. Each picture's address carries the
             version (?v=136 since the re-cuts), so a changed picture is fetched anew. */
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/guide/'),
            handler: 'CacheFirst',
            options: { cacheName: 'pf-guide', expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 180 } }
          }
        ]
      }
    })
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, '')
      }
    }
  }
}));
