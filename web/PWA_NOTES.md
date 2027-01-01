# Artha web/PWA

## Build and run

From `frontend/`:

```sh
npm run web:dev       # Vite dev server; add ?forceMobile=1 for desktop testing
npm run web:build     # production build -> frontend/web-dist/
npm run web:preview   # serve web-dist locally
```

The web build reads the same `ARTHA_*` names as the native Babel build. Vite loads `frontend/.env` (if present), `.env.local`, or `.env.production` for the selected mode and inlines the application values into `process.env.ARTHA_*` at build time. Do not put secrets in these values: the PWA bundle is public.

Vite was chosen over webpack because the app can keep `App.tsx` and its React Native component tree unchanged while Vite provides explicit `.web.*` resolution, package aliases, fast TSX transforms, and a small build configuration. The `optimizeDeps` JSX loader handles untranspiled `.js` dependencies. The bundle is intentionally one large app chunk for now; the native app's lazy tab mounting still avoids mounting unused screens at startup.

## Web shims and limitations

All web-only shims live in `web/shims/` and are selected by Vite aliases, so feature screens do not import web-specific code.

- `react-native` -> `reactNative.web.ts`: re-exports `react-native-web`; supplies safe `PermissionsAndroid`, `TurboModuleRegistry`, and empty native modules for web.
- `react-native-keychain` -> `keychain.web.ts`: harmless compatibility stub. The actual app storage path is `secureStorage.web.ts`.
- `secureStorage` -> `secureStorage.web.ts`: stores session, app-lock, preferences, and theme values in IndexedDB. A non-extractable AES-GCM `CryptoKey` is generated once and stored as a separate IndexedDB record; values are encrypted with a fresh IV. If IndexedDB/WebCrypto is unavailable, this falls back to in-memory storage for that page. Web biometrics are explicitly unavailable, so the app reports that PIN is required.
- `react-native-mmkv` -> `mmkv.web.ts`: synchronous localStorage-backed `createMMKV` surface covering the methods used by Artha. It is not encrypted; it is used for cache/preferences only.
- Google Sign-In -> `googleSignIn.web.ts`: Google Identity Services loader and credential callback, returning `{ type: 'success', data: { idToken, user } }`. It returns cancelled/disabled behavior when `ARTHA_GOOGLE_WEB_CLIENT_ID` is empty or a browser blocks GIS. Configure the PWA origin in the Google OAuth client.
- Apple Sign-In -> `appleAuth.web.ts`: disabled stub; Artha already labels Apple as coming soon.
- Clipboard -> `clipboard.web.ts`: uses `navigator.clipboard` when permitted by the browser's secure context.
- Image picker -> `imagePicker.web.ts`: creates a hidden file input, supports `capture`, resizes through canvas when requested, and returns `base64`, data-URL `uri`, MIME `type`, and `fileSize`.
- Camera Kit -> `cameraKit.web.tsx`: uses `getUserMedia` plus `BarcodeDetector` for QR codes. If either API is missing, `Camera` is undefined and the existing paste-code fallback is shown. Camera permission still depends on browser HTTPS/permission policy.
- Contacts -> `contacts.web.ts`: uses the Contact Picker API on browsers that expose it. Unsupported browsers return denied/empty behavior and the fallback message explains that the user can paste a number or email.
- Safe-area context remains the package web implementation; Vite resolves its `.web.js` modules and `web/src/web.css` defines the `env(safe-area-inset-*)` shell variables.
- `Linking`, `Share`, `Vibration`, `BackHandler`, and `StatusBar` come from `react-native-web`; the wrapper's empty native modules prevent `ArthaNotificationManager` and `ArthaBiometricPrompt` calls from crashing. Browser notifications are a progressive enhancement; native push scheduling remains native-only.
- `deepLinks` is redirected to `deepLinks.web.ts`: current-origin paths and `?link=` values are normalized to `artha://` before the existing parser handles them. This keeps invite and transaction parsing shared with native code.

No existing `src/` files were edited. The only source-level additions are the two web parser/storage aliases described above; the protected feature screens and `src/api/` were not changed.

## Mobile-only behavior

`web/index.html` makes a pre-boot phone/tablet decision before app JS is appended. iPadOS desktop-mode is detected with `MacIntel` plus `maxTouchPoints > 1`; Android tablets and touch phones are accepted. Desktop browsers receive an on-brand blocking screen and a QR for the current URL. `web/src/MobileOnlyGuard.tsx` repeats the decision on resize/orientation changes. `?forceMobile=1` works only in Vite development mode and is ignored by production builds.

The iOS metadata includes standalone mode, portrait orientation, `viewport-fit=cover`, and the translucent status-bar setting. CSS disables rubber-band overscroll on the shell, removes tap highlight delay behavior, and keeps web inputs at 16px or larger to avoid iOS zoom. Android's `beforeinstallprompt` is surfaced as an `Add Artha` button. iOS Safari gets a one-time Share -> Add to Home Screen sheet; dismissal is stored in session storage.

## Service worker and deployment

The build emits `web-dist/sw.js` and injects the hashed JS/CSS shell plus manifest and icons into its precache list. Same-origin static files use cache-first with background revalidation. Requests matching the configured `ARTHA_API_BASE_URL` path are never cached. Offline navigations fall back to the cached app shell, allowing Artha's existing offline/error states to render. A waiting worker dispatches an `Update available` toast with a reload action.

`web/vercel.json` provides a SPA rewrite and the required no-cache headers for `sw.js` and the manifest. If deploying `web-dist/` as a static site, point the host's publish directory at `web-dist` and apply equivalent rules.

The backend must allow the deployed PWA origin in `CORS_ORIGINS`, for example:

```text
CORS_ORIGINS=<existing native/web origins>,https://pwa.example.com
```

Use the exact HTTPS origin (scheme + host + optional port, no path) where the PWA is deployed. Also authorize that origin for Google Identity Services if Google sign-in is enabled.

## Verification and known gaps

- `npx tsc --noEmit -p .` passes after the change.
- `npm run web:build` passes and emits the manifest, service worker, hashed shell, and five generated icons.
- The requested exact `npm test -- --silent` was blocked before Jest by a container Watchman permission error. Running Jest with `--watchman=false` produced 25 passing suites and 3 pre-existing failing suites (`GroupsContract`, `TransactionModal`, `TelegramPhone`); no web test changed those files.
- Playwright/Chromium was installed into a temporary writable cache, but this managed macOS container aborts Chromium before page creation with a `bootstrap_check_in ... Permission denied` error. Therefore mobile login/console and desktop blocking screenshots could not be produced headlessly in this environment; the build-level output and pre-boot source were checked instead. Run the following on a normal developer machine to create the requested evidence:

```sh
npm run web:build
npm run web:preview
npx playwright screenshot --device="iPhone 13" http://127.0.0.1:4173/ web/screenshots/mobile-login.png
npx playwright screenshot http://127.0.0.1:4173/ web/screenshots/desktop-blocked.png
```

The PWA cannot provide native biometrics, native push scheduling, or a full contacts list on browsers that lack the corresponding web APIs. Accounts configured as biometric-only on native should be given a PIN before using the PWA; the web storage layer never attempts a fake biometric prompt.
