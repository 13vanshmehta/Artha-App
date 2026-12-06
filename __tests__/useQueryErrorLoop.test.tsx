import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { useQuery } from '../src/hooks/useQuery';
import { queryClient } from '../src/state/queryClient';

/**
 * Regression: a failing query used to stay "stale", so every error notification
 * made each subscriber refetch immediately: an endless request loop while
 * offline (hundreds of thousands of requests in a few seconds).
 */
describe('useQuery error handling', () => {
  const flush = async (times = 20) => {
    for (let i = 0; i < times; i += 1) {
      await act(async () => {
        await Promise.resolve();
      });
    }
  };

  afterEach(() => {
    queryClient.clear();
  });

  it('does not refetch in a loop when the request keeps failing, even with several subscribers', async () => {
    const fetcher = jest.fn(() => Promise.reject(new Error('offline')));
    const Probe = () => {
      const q = useQuery(['loop-regression'], fetcher);
      return <Text>{q.isError ? 'error' : 'pending'}</Text>;
    };

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = ReactTestRenderer.create(
        <>
          <Probe />
          <Probe />
        </>,
      );
    });
    await flush();

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(renderer.root.findAllByType(Text)[0].props.children).toBe('error');

    // Invalidation (e.g. pull-to-refresh / after a mutation) still retries once.
    await act(async () => {
      queryClient.invalidateQueries(['loop-regression']);
    });
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(2);

    await act(async () => {
      renderer.unmount();
    });
  });

  it('retries a failed query when a screen mounts it again', async () => {
    let fail = true;
    const fetcher = jest.fn(() => (fail ? Promise.reject(new Error('offline')) : Promise.resolve('ok')));
    const Probe = () => {
      const q = useQuery(['remount-retry'], fetcher);
      return <Text>{q.data ?? (q.isError ? 'error' : 'pending')}</Text>;
    };

    let first!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      first = ReactTestRenderer.create(<Probe />);
    });
    await flush();
    await act(async () => {
      first.unmount();
    });

    fail = false;
    let second!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      second = ReactTestRenderer.create(<Probe />);
    });
    await flush();

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(second.root.findByType(Text).props.children).toBe('ok');
    await act(async () => {
      second.unmount();
    });
  });
});
