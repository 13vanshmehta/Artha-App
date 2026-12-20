import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { useSkeletonTransition } from '../src/hooks/useSkeletonTransition';

const Harness: React.FC<{ durationMs?: number }> = ({ durationMs = 150 }) => {
  const [filter, setFilter] = React.useState('ALL');
  const transition = useSkeletonTransition(durationMs, { forceInTests: true });
  return (
    <View>
      <Text testID="filter-value">{filter}</Text>
      <Text testID="transition-state">{transition.transitioning ? 'loading' : 'ready'}</Text>
      <TouchableOpacity
        testID="switch-bank"
        onPress={() => transition.trigger(() => setFilter('BANK'))}
      />
      <TouchableOpacity
        testID="switch-cash"
        onPress={() => transition.trigger(() => setFilter('CASH'))}
      />
    </View>
  );
};

describe('useSkeletonTransition', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('updates state immediately, shows skeleton transition, and resets on rapid taps', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<Harness durationMs={160} />);
    });

    expect(tree.root.findByProps({ testID: 'filter-value' }).props.children).toBe('ALL');
    expect(tree.root.findByProps({ testID: 'transition-state' }).props.children).toBe('ready');

    // First filter tap updates value immediately and enables skeleton state
    await act(async () => {
      tree.root.findByProps({ testID: 'switch-bank' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'filter-value' }).props.children).toBe('BANK');
    expect(tree.root.findByProps({ testID: 'transition-state' }).props.children).toBe('loading');

    // Rapid second tap halfway through extends the skeleton cleanly instead of ending early
    await act(async () => {
      jest.advanceTimersByTime(100);
      tree.root.findByProps({ testID: 'switch-cash' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'filter-value' }).props.children).toBe('CASH');
    expect(tree.root.findByProps({ testID: 'transition-state' }).props.children).toBe('loading');

    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    expect(tree.root.findByProps({ testID: 'transition-state' }).props.children).toBe('loading');

    await act(async () => {
      jest.advanceTimersByTime(60);
    });
    expect(tree.root.findByProps({ testID: 'transition-state' }).props.children).toBe('ready');

    await act(async () => {
      tree.unmount();
    });
  });
});
