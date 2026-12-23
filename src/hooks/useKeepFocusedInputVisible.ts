import { RefObject, useEffect } from 'react';
import { Keyboard, TextInput } from 'react-native';
import type { ScrollViewInstance } from 'react-native';

/**
 * When the keyboard opens, makes sure the focused TextInput inside
 * `scrollRef` is inside the visible part of that ScrollView, scrolling just
 * enough if it is not.
 *
 * Needed on Android because the app draws edge-to-edge: the window no longer
 * shrinks for the keyboard. Pair it with a KeyboardAvoidingView
 * (behavior="padding") around the sheet, so the ScrollView itself ends above
 * the keyboard; this hook then brings the field into that smaller viewport.
 *
 * It measures against the ScrollView's real on-screen frame, so it also works
 * for sheets whose list does not start at the top of the screen or has a
 * footer (e.g. a Save button) under it.
 */
export function useKeepFocusedInputVisible(
  scrollRef: RefObject<ScrollViewInstance | null>,
  /** Space (px) to leave between the field and the bottom of the viewport. */
  gap = 24,
): void {
  useEffect(() => {
    let timer1: ReturnType<typeof setTimeout> | undefined;
    let timer2: ReturnType<typeof setTimeout> | undefined;

    const ensureVisible = () => {
      const input = TextInput.State.currentlyFocusedInput();
      const scroll = scrollRef.current;
      const content = scroll?.getInnerViewRef();
      if (!input || !scroll || !content) return;

      scroll.measureInWindow((_sx, viewTop, _sw, viewHeight) => {
        if (viewHeight <= 0) return;
        input.measureInWindow((_ix, fieldTop, _iw, fieldHeight) => {
          const fieldBottom = fieldTop + fieldHeight;
          const fitsBelow = fieldBottom <= viewTop + viewHeight - gap;
          const fitsAbove = fieldTop >= viewTop + 8;
          if (fitsBelow && fitsAbove) return;

          // Field position inside the scroll content, independent of offset.
          input.measureLayout(
            content,
            (_x, y, _w, h) => {
              const target = fitsAbove
                ? y + h - viewHeight + gap // hidden below: align to bottom
                : y - gap; // hidden above: align to top
              scroll.scrollTo({ y: Math.max(0, target), animated: true });
            },
            () => {},
          );
        });
      });
    };

    const scheduleCheck = () => {
      // Let KeyboardAvoidingView apply its padding before measuring, then
      // re-check once after slower Android keyboard animations settle.
      clearTimeout(timer1);
      clearTimeout(timer2);
      timer1 = setTimeout(ensureVisible, 100);
      timer2 = setTimeout(ensureVisible, 280);
    };

    const subDid = Keyboard.addListener('keyboardDidShow', scheduleCheck);
    const subWill = Keyboard.addListener('keyboardWillShow', scheduleCheck);
    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
      subDid.remove();
      subWill.remove();
    };
  }, [scrollRef, gap]);
}
