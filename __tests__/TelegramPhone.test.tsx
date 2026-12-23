import React from 'react';
import { AppState, AppStateStatus, Linking, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { MobileVerification } from '../src/components/groups/MobileVerification';
import {
  phoneVerificationApi as api,
  PhoneSession,
  PhoneProfile,
} from '../src/api/phoneVerification';

const mockRefresh = jest.fn(async () => {});
const mockInvalidate = jest.fn();
jest.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({ refreshProfile: mockRefresh }),
}));
jest.mock('../src/context/ThemeContext', () => ({
  useTheme: () => ({ colors: {}, isDark: false }),
}));
jest.mock('../src/hooks/useGroupsQueries', () => ({
  invalidateAllSocialViews: () => mockInvalidate(),
}));
jest.mock('../src/components/groups/GroupsSharedUI', () => ({
  GroupsModalHeader: () => null,
  makeSharedGroupStyles: () => ({}),
}));
jest.mock('../src/components/common/BottomSheetModal', () => ({
  BottomSheetModal: ({
    visible,
    children,
  }: {
    visible: boolean;
    children: React.ReactNode;
  }) => (visible ? children : null),
}));
jest.mock('../src/components/common/PhoneNumberInput', () => ({
  PhoneNumberInput: 'PhoneInput',
}));
jest.mock('../src/api/phoneVerification', () => ({
  phoneVerificationApi: {
    profile: jest.fn(),
    start: jest.fn(),
    status: jest.fn(),
    cancel: jest.fn(),
    confirm: jest.fn(),
  },
}));

const phone = '+919876543210';
const url = 'https://oauth.telegram.org/auth?state=test';
let profile: PhoneProfile,
  pending: PhoneSession,
  tree: renderer.ReactTestRenderer;
let transition: (state: AppStateStatus) => void;
const remove = jest.fn();
const click = async (label: string) => {
  await act(async () => {
    tree.root
      .findAll(
        n =>
          n.props.accessibilityLabel === label &&
          typeof n.props.onPress === 'function',
      )[0]
      .props.onPress();
  });
};
const text = () =>
  tree.root
    .findAllByType(Text)
    .map(n => n.props.children)
    .flat()
    .join(' ');
const view = async () => {
  await act(async () => {
    tree = renderer.create(<MobileVerification />);
  });
  await act(async () => {
    transition('active');
  });
  await act(async () => {
    tree.root
      .findAll(
        n =>
          n.props.accessibilityRole === 'button' && !n.props.accessibilityLabel,
      )[0]
      .props.onPress();
  });
  await act(async () => {
    tree.root.findByType('PhoneInput' as never).props.onChangeText(phone);
  });
};
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, cb) => {
    transition = cb as typeof transition;
    return { remove };
  });
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  pending = {
    sessionId: 'session',
    maskedPhoneNumber: '+91 98••••10',
    status: 'PENDING',
    failureReason: null,
    verifiedPhone: null,
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  };
  profile = {
    verified: false,
    enabled: true,
    session: null,
    maskedPhoneNumber: null,
    discoverableByPhone: false,
  };
  jest.mocked(api.profile).mockImplementation(async () => profile);
  jest
    .mocked(api.start)
    .mockResolvedValue({ ...pending, authorizationUrl: url });
  jest.mocked(api.status).mockResolvedValue(pending);
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('opens Telegram, refreshes on return and only links after confirmation', async () => {
  await view();
  await click('Verify with Telegram');
  expect(api.start).toHaveBeenCalledWith(phone);
  expect(Linking.openURL).toHaveBeenCalledWith(url);
  await act(async () => {
    transition('background');
  });
  profile.session = { ...pending, status: 'VERIFIED', verifiedPhone: phone };
  await act(async () => {
    transition('active');
  });
  expect(text()).toContain(phone);
  expect(api.confirm).not.toHaveBeenCalled();
  profile = {
    ...profile,
    verified: true,
    maskedPhoneNumber: pending.maskedPhoneNumber,
    session: null,
  };
  await click('Confirm number');
  expect(api.confirm).toHaveBeenCalledWith('session');
  expect(mockRefresh).toHaveBeenCalled();
  expect(mockInvalidate).toHaveBeenCalled();
  expect(text()).toContain('Mobile number verified');
});
it('stops polling after cancellation and cleans up the foreground listener', async () => {
  await view();
  await click('Verify with Telegram');
  await act(async () => {
    jest.advanceTimersByTime(4000);
  });
  expect(api.status).toHaveBeenCalledTimes(1);
  await click('Cancel verification');
  expect(api.cancel).toHaveBeenCalledWith('session');
  await act(async () => {
    jest.advanceTimersByTime(10000);
  });
  expect(api.status).toHaveBeenCalledTimes(1);
  await act(async () => tree.unmount());
  expect(remove).toHaveBeenCalled();
});
it('expires locally and offers a new attempt', async () => {
  await view();
  await click('Verify with Telegram');
  await act(async () => {
    jest.advanceTimersByTime(601000);
  });
  expect(text()).toContain('Verification expired');
});
it('reports browser errors and cancels the abandoned session', async () => {
  await view();
  jest.mocked(Linking.openURL).mockRejectedValueOnce(new Error());
  await click('Verify with Telegram');
  expect(text()).toContain('Unable to open Telegram');
  expect(api.cancel).toHaveBeenCalledWith('session');
});
it('allows status retry after a network error and explains a mismatch', async () => {
  await view();
  await click('Verify with Telegram');
  jest.mocked(api.profile).mockRejectedValueOnce(new Error('Offline'));
  await click('Check status');
  expect(text()).toContain('Offline');
  profile.session = {
    ...pending,
    status: 'FAILED',
    failureReason: 'PHONE_MISMATCH',
  };
  await click('Check status');
  expect(text()).toContain('did not match');
});
