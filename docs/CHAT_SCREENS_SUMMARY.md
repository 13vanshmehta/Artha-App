# Artha chat UI

Implemented the WhatsApp-simple chat UI on top of the existing chat engine.

## Changed

- Added `src/components/chat/ChatScreens.tsx` with the Chats inbox, unread badge, ordering, archived section, new-chat friend picker, thread, bubbles, date separators, reply composer, retry/delete/report menus, mute/clear actions, security-number view, media picker/progress, image cache/viewer, web media rendering, and read-only state.
- Added `__tests__/ChatScreens.test.tsx` covering inbox badge/order, message states and retry, trimmed sends, and archived read-only chats.
- Added the Chats button to `GroupsScreen.tsx` and Chat/Message entry points to `GroupDetailView.tsx` and `FriendDetailModal.tsx`.

## Verification

- `npx tsc --noEmit -p .` — passed.
- Focused chat suite — 4 passed.
- Full Jest with Watchman disabled — 29 suites passed, 3 existing suites failed; 199 tests passed, 6 failed. Existing failures are `TransactionModal.test.tsx`, `GroupsContract.test.tsx`, and `TelegramPhone.test.tsx`. `ChatScreens.test.tsx`, `GroupsScreen.test.tsx`, and `App.test.tsx` pass.
- `npm run web:build` — passed. Vite emitted existing config/deprecation/chunk-size warnings only.

## Remaining limitations

- `ChatEngine` catches and converts send errors to `failed` without exposing the error code, so the UI can reliably show archived read-only chats but cannot distinguish `CHAT_READ_ONLY`/`NOT_CONNECTED` from a transient send failure.
- Native video/audio/file playback remains the requested informational card; the image viewer is a simple modal rather than pinch/zoom.
- Reply is available from the long-press menu; swipe-right gesture is not added.
