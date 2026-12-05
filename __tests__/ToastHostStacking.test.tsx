import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { ToastHost } from '../src/components/common/ToastHost';
import { toast, toastManager } from '../src/context/ToastContext';

/** Toast cards currently on screen (one Animated.View per toast). */
function cardCount(renderer: ReactTestRenderer.ReactTestRenderer): number {
  return renderer.root.findAll(
    (n) => typeof n.props.testID === 'string' && /^toast-card-/.test(n.props.testID) && typeof n.type === 'string',
  ).length;
}

async function flush(ms = 1000) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
  });
}

describe('ToastHost: toasts always leave', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    act(() => toastManager.dismissAll());
    jest.useRealTimers();
  });

  it('removes every toast when several are dismissed together', async () => {
    let r!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      r = ReactTestRenderer.create(<ToastHost />);
    });
    await act(async () => {
      toast.success('One', 'A');
      toast.info('Two', 'B');
      toast.error('Three', 'C');
    });
    await flush(50);
    expect(cardCount(r)).toBe(3);

    await act(async () => toastManager.dismissAll());
    await flush(1000);
    expect(cardCount(r)).toBe(0);
  });

  it('does not leave a stuck toast when a modal host closes mid-dismiss', async () => {
    const Tree = ({ modalOpen }: { modalOpen: boolean }) => (
      <>
        <ToastHost />
        {modalOpen ? <ToastHost /> : null}
      </>
    );
    let r!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      r = ReactTestRenderer.create(<Tree modalOpen />);
    });
    let first = '';
    await act(async () => {
      first = toast.error('Shown above the sheet', 'Error');
      toast.success('Second', 'OK');
    });
    await flush(50);
    expect(cardCount(r)).toBe(2); // drawn once, by the top-most host

    // Dismiss one, then close the sheet before its exit finishes.
    await act(async () => toastManager.dismiss(first));
    await act(async () => r.update(<Tree modalOpen={false} />));
    await flush(1000);
    expect(cardCount(r)).toBe(1);

    await act(async () => toastManager.dismissAll());
    await flush(1000);
    expect(cardCount(r)).toBe(0);
  });
});
