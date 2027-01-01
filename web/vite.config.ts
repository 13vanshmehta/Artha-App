import { createHash } from 'node:crypto';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const root = path.resolve(__dirname);
const projectRoot = path.resolve(root, '..');
const shim = (name: string) => path.resolve(root, 'shims', name);

function serviceWorkerPlugin(apiBaseUrl: string): Plugin {
  return {
    name: 'artha-service-worker',
    generateBundle(_options, bundle) {
      const precache = Object.keys(bundle)
        .filter((file) => /\.(js|css|woff2?|png|svg|webmanifest)$/.test(file))
        .map((file) => `./${file}`);
      precache.push(
        './', './index.html', './manifest.webmanifest',
        './icons/icon-192.png', './icons/icon-512.png',
        './icons/icon-192-maskable.png', './icons/icon-512-maskable.png',
        './icons/apple-touch-icon-180.png',
      );
      // Any change to the bundle changes sw.js, so installed apps pick up updates.
      const hash = createHash('sha256');
      for (const file of Object.keys(bundle).sort()) {
        const item = bundle[file];
        hash.update(file);
        hash.update(item.type === 'chunk' ? item.code : typeof item.source === 'string' ? item.source : Buffer.from(item.source));
      }
      const buildId = hash.digest('hex').slice(0, 12);
      const source = readFileSync(path.resolve(root, 'sw.js'), 'utf8')
        .replace('__ARTHA_BUILD_ID__', JSON.stringify(buildId))
        .replace('__ARTHA_PRECACHE__', JSON.stringify(precache))
        .replace('__ARTHA_API_BASE_URL__', JSON.stringify(apiBaseUrl));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

/**
 * index.html adds assets/app.js itself (after the phone check), so Vite never
 * links the CSS that app.js imports. Link it here, or the app has no styles.
 */
function linkAppCssPlugin(): Plugin {
  return {
    name: 'artha-link-app-css',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const html = bundle['index.html'];
      if (!html || html.type !== 'asset') return;
      const css = Object.keys(bundle).filter((file) => file.endsWith('.css'));
      if (!css.length) return;
      const links = css.map((file) => `<link rel="stylesheet" href="/${file}" />`).join('\n    ');
      const source = typeof html.source === 'string' ? html.source : Buffer.from(html.source).toString('utf8');
      html.source = source.replace('</head>', `    ${links}\n  </head>`);
    },
  };
}

function sourceShimPlugin(): Plugin {
  return {
    name: 'artha-source-web-shims',
    enforce: 'pre',
    resolveId(source) {
      if (source.endsWith('/src/services/secureStorage')) return shim('secureStorage.web.ts');
      if (source.endsWith('/src/navigation/deepLinks')) return shim('deepLinks.web.ts');
      if (source.endsWith('/chat/chatKeyStore') || source.endsWith('/chat/chatKeyStore.ts')) return shim('chatKeyStore.web.ts');
      return undefined;
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, projectRoot, '');
  const arthaEnvKeys = [
    'ARTHA_API_BASE_URL', 'ARTHA_APP_NAME', 'ARTHA_SUPPORT_EMAIL',
    'ARTHA_APP_URL', 'ARTHA_GOOGLE_WEB_CLIENT_ID', 'ARTHA_GOOGLE_IOS_CLIENT_ID',
    'ARTHA_GOOGLE_ANDROID_CLIENT_ID', 'ARTHA_IOS_REVERSED_CLIENT_ID',
    'ARTHA_APPLE_SERVICE_ID', 'ARTHA_CLIENT_GATE_KEY',
  ];
  const define = Object.fromEntries(
    arthaEnvKeys.map((key) => [`process.env.${key}`, JSON.stringify(env[key] ?? '')]),
  );

  return {
    root,
    publicDir: path.resolve(root, 'public'),
    base: '/',
    plugins: [sourceShimPlugin(), react(), serviceWorkerPlugin(env.ARTHA_API_BASE_URL ?? ''), linkAppCssPlugin()],
    resolve: {
      extensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.jsx', '.js'],
      alias: [
        { find: /^react-native$/, replacement: shim('reactNative.web.ts') },
        { find: /^@react-native\/assets-registry\/registry$/, replacement: shim('assetsRegistry.web.ts') },
        { find: /^react-native-keychain$/, replacement: shim('keychain.web.ts') },
        { find: /^react-native-mmkv$/, replacement: shim('mmkv.web.ts') },
        { find: /^@react-native-google-signin\/google-signin$/, replacement: shim('googleSignIn.web.ts') },
        { find: /^@invertase\/react-native-apple-authentication$/, replacement: shim('appleAuth.web.ts') },
        { find: /^@react-native-clipboard\/clipboard$/, replacement: shim('clipboard.web.ts') },
        { find: /^react-native-image-picker$/, replacement: shim('imagePicker.web.ts') },
        { find: /^react-native-camera-kit$/, replacement: shim('cameraKit.web.tsx') },
        { find: /^react-native-contacts$/, replacement: shim('contacts.web.ts') },
      ],
    },
    define: { __DEV__: JSON.stringify(mode !== 'production'), ...define },
    optimizeDeps: { noDiscovery: true, esbuildOptions: { loader: { '.js': 'jsx' } } },
    build: {
      outDir: path.resolve(projectRoot, 'web-dist'),
      emptyOutDir: true,
      sourcemap: mode !== 'production',
      rollupOptions: {
        input: { index: path.resolve(root, 'index.html'), app: path.resolve(root, 'index.web.tsx') },
        output: { entryFileNames: (chunk) => chunk.name === 'app' ? 'assets/app.js' : 'assets/[name]-[hash].js' },
      },
    },
    server: { host: '127.0.0.1', port: 4173 },
    preview: { host: '127.0.0.1', port: 4173, outDir: path.resolve(projectRoot, 'web-dist') },
  };
});
