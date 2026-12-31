import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const pkg = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf-8')) as {version: string};

// Digital Asset Links for the Android Trusted Web Activity. Generated from the environment so real signing
// fingerprints never have to be committed. Without them no file is emitted (a wrong file breaks App Links).
function assetLinksPlugin() {
  return {
    name: 'tvmate-assetlinks',
    apply: 'build' as const,
    generateBundle(this: {emitFile: (f: {type: 'asset'; fileName: string; source: string}) => void}) {
      const pkgName = process.env.ANDROID_PACKAGE_NAME;
      const prints = (process.env.ANDROID_SHA256_CERT_FINGERPRINTS ?? '')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      if (!pkgName || prints.length === 0) return;
      this.emitFile({
        type: 'asset',
        fileName: '.well-known/assetlinks.json',
        source: JSON.stringify(
          [
            {
              relation: ['delegate_permission/common.handle_all_urls'],
              target: {namespace: 'android_app', package_name: pkgName, sha256_cert_fingerprints: prints},
            },
          ],
          null,
          2
        ),
      });
    },
  };
}

export default defineConfig(({mode}) => {
  // Packaged TV apps load from local files and run older Chromium: one classic script, relative paths.
  const tv = mode === 'tv';
  // Hosted under a sub-path of another site (the MIB Works site serves the app at /play/).
  const site = mode === 'site';
  const root = site ? '/play/' : '/';
  return {
    base: tv ? './' : root,
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    plugins: [
      react(),
      tailwindcss(),
      assetLinksPlugin(),
      VitePWA({
        // Packaged TV apps ship their files and are one 2.5 MB script, over the 2 MiB precache limit.
        disable: tv,
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png'],
        manifest: {
          id: root,
          name: 'TVMate',
          short_name: 'TVMate',
          description:
            'Universal media playback and organization PWA for IPTV providers, direct streams, playlists, and multi-camera feeds.',
          theme_color: '#0b0d10',
          background_color: '#0b0d10',
          display: 'standalone',
          orientation: 'any',
          start_url: root,
          scope: root,
          lang: 'en',
          categories: ['entertainment', 'video', 'multimedia'],
          display_override: ['standalone', 'minimal-ui'],
          prefer_related_applications: false,
          // Keep invitation links inside the one open window instead of spawning another.
          launch_handler: {client_mode: ['navigate-existing', 'auto']},
          // Lets a link be shared into the app from the Android share sheet; /share opens Add link with it filled in.
          share_target: {action: `${root}share`, method: 'GET', params: {title: 'title', text: 'text', url: 'url'}},
          shortcuts: [
            {name: 'Live TV', short_name: 'Live', url: `${root}?section=live`, icons: [{src: `${root}pwa-192x192.png`, sizes: '192x192', type: 'image/png'}]},
            {name: 'Cameras', short_name: 'Cameras', url: `${root}?section=cameras`, icons: [{src: `${root}pwa-192x192.png`, sizes: '192x192', type: 'image/png'}]},
            {name: 'Sources', short_name: 'Sources', url: `${root}?section=sources`, icons: [{src: `${root}pwa-192x192.png`, sizes: '192x192', type: 'image/png'}]},
            {name: 'Add link', short_name: 'Add link', url: `${root}?section=add`, icons: [{src: `${root}pwa-192x192.png`, sizes: '192x192', type: 'image/png'}]},
            {name: 'Recordings', short_name: 'Recordings', url: `${root}?section=recordings`, icons: [{src: `${root}pwa-192x192.png`, sizes: '192x192', type: 'image/png'}]},
          ],
          icons: [
            {
              src: `${root}pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${root}pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${root}pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // Precache only the app shell. The HLS/DASH engines and photos are fetched when first needed,
          // so installing the app is a ~0.5 MB download instead of 7 MB.
          globPatterns: ['**/*.{js,css,html,ico,svg,woff2}', '*.png'],
          globIgnores: ['**/assets/hls-*.js', '**/assets/dash.all*.js', '**/assets/mpegts-*.js', '**/assets/jsQR-*.js', '**/assets/mediabunny-*.js', '**/assets/render-*.js'],
          navigateFallback: `${root}index.html`,
          // /oauth/ is the Google sign-in return page: it must load as itself, not as the app shell.
          navigateFallbackDenylist: [/\/\.well-known\//, /\/v1\//, /\/oauth\//],
          cleanupOutdatedCaches: true,
          navigationPreload: true,
          clientsClaim: true,
          skipWaiting: true,
          runtimeCaching: [
            {
              urlPattern: /\/assets\/(hls|dash\.all|mpegts|jsQR|mediabunny|render)[^/]*\.js$/,
              handler: 'CacheFirst',
              options: {
                cacheName: 'player-engines',
                expiration: {maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 90},
              },
            },
            {
              urlPattern: ({request, url}) => request.destination === 'image' && url.origin === self.location.origin,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'app-images',
                expiration: {maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30},
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'hls.js', 'dashjs'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      target: tv ? 'chrome68' : 'es2022',
      outDir: tv ? 'dist-tv' : site ? 'dist-site' : 'dist',
      // The editor's media library gets its own file, so it is only downloaded by people who open a video.
      ...(tv
        ? {rolldownOptions: {output: {format: 'iife' as const, codeSplitting: false}}, modulePreload: false}
        : {rolldownOptions: {output: {codeSplitting: {groups: [{name: 'mediabunny', test: /node_modules[\\/]mediabunny/}]}}}}),
      cssCodeSplit: true,
      // hls.js and dash.js are loaded on demand when something plays, so their size does not affect startup.
      chunkSizeWarningLimit: 900,
    },
  };
});
