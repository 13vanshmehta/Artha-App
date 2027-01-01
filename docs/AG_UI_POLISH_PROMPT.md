# Antigravity prompt: Artha UI polish pass (paste into Antigravity)

You are polishing the **Artha** React Native app (folder `frontend/`, RN 0.87 + TypeScript, also built for iPhone/iPad Safari via react-native-web: `npm run web:dev`). The features below are already implemented and wired to a tested backend. Your job is **visual and interaction polish only**: make the new parts feel native to the existing app and effortless for older, non-technical Indian users. Do not change behaviour, API calls, data flow or business rules.

## Read before touching anything
- `src/theme/*` (colours, type, spacing), `src/components/common/*`, `src/components/groups/GroupsSharedUI.tsx`: reuse these tokens and components; add new tokens only if a value is missing.
- Contract for what each screen does: `../backend/docs/CONNECTED_MONEY_CHAT_CONTRACT.md`.

## Screens to polish (new or changed)
1. **Add/Edit transaction** (`src/components/finance/TransactionModal.tsx`): the type tabs in this order: Expense, Income, Refund, Cashback, Reimbursement, Transfer; the **Split payment** rows with "₹X left to assign", the "For which expense?" picker.
2. **History / Tracker / Home lists**: one card for multi-account entries ("Cash ₹200 + HDFC ₹1,000"), quiet badges ("From group Goa", "₹600 still to come back", "Cashback ₹15").
3. **Accounts** (`AccountsModal.tsx`): the locked opening balance and the one-time "Current balance" entry, cards under banks, wallets.
4. **Groups**: banner header in group detail, create/edit with DP + banner + name, the **Add people** sheet (friends / join code / guest), the join-code card (big code, Copy, Share, Get a new code), "Join with code" flow, the guest form (name, email, mobile all required).
5. **Split expense** (`SharedExpenseModal.tsx`): the "You paid" section (Paid from, Paid to/where, Note, "Add to my expenses"), plus "Paid from / Received into" in the settle-up sheets.
6. **Settings → Group expenses in my tracker**: the switch, default account, "Not in your tracker yet" list, "Fix my tracker".
7. **Chat** (`src/components/chat/*`): inbox, thread, bubbles, ticks, reply quote, long-press menu, attachment sheet, media cards, read-only bar, Verify security.

## Polish goals
- **Clarity for older users:** body text ≥ 16 pt, key amounts ≥ 20 pt, touch targets ≥ 44 pt, high contrast (WCAG AA), one primary action per sheet placed at the bottom within thumb reach, plain labels. Support the phone's text-size setting without clipping (test at the largest size).
- **Consistency:** the new sections must look like they always existed: same corner radii, shadows, chip styles, section headers, empty states and skeletons as the rest of the app.
- **Calm motion:** reuse the app's existing transitions (`TabTransitionView`, `StaggerReveal`, `BottomSheetModal`). Chat: new messages slide in subtly; the send button morphs only if it's cheap. Respect Reduce Motion.
- **Chat should feel like WhatsApp:** tight bubble spacing within a run, a little more between senders, date chips, tails optional, smooth keyboard handling on iOS and Android, no layout jump when sending, images with rounded corners and correct aspect ratio, a progress ring while uploading.
- **Dark mode** everywhere you touch.
- **Web (iPhone/iPad Safari):** safe-area insets, no double scrollbars, inputs at 16 px so iOS doesn't zoom, the tablet layout using extra width sensibly (e.g. chat inbox + thread side by side on iPad landscape is a welcome extra, only if simple).
- **Performance:** no new dependencies; memoize list rows; no heavy blur/shadows in long lists.

## Don'ts
- Don't change `src/api/*`, `src/services/*`, `src/hooks/useChat.ts`, anything under `web/`, `package.json`, or the backend.
- Don't rename props or change component APIs that other files use.
- Don't remove features, error messages or confirmations.

## Done when
- `npx tsc --noEmit -p .` passes, `npx jest --runInBand` is no worse than before, `npm run web:build` passes.
- You attach before/after screenshots (iPhone size, iPad size, dark mode) for each screen above.
