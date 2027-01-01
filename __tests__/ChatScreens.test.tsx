import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { ChatModal, ChatThread } from '../src/components/chat/ChatScreens';

jest.mock('../src/hooks/useChat', () => ({
  useChatThread: jest.fn(),
  useChatEngine: jest.fn(),
}));

jest.mock('../src/hooks/useGroupsQueries', () => ({
  useGroupDetail: jest.fn(() => ({ data: null })),
  useConnections: jest.fn(() => ({ data: { items: [] } })),
}));

jest.mock('../src/context/ThemeContext', () => ({
  useTheme: () => ({
    isDark: false,
    colors: {
      background: '#F7F5FB',
      backgroundSecondary: '#EEF2F7',
      surface: '#FFFFFF',
      surfacePaleBlue: '#FFF3E5',
      border: '#DCE3F0',
      textPrimary: '#031D44',
      textSecondary: '#475569',
      textMuted: '#64748B',
      accent: '#F58A07',
      accentSecondary: '#F9AB55',
      onAccent: '#FFFFFF',
    },
  }),
}));

jest.mock('@react-native-clipboard/clipboard', () => ({ setString: jest.fn() }));

const mockUseChatThread = jest.requireMock('../src/hooks/useChat').useChatThread as jest.Mock;
const mockUseChatEngine = jest.requireMock('../src/hooks/useChat').useChatEngine as jest.Mock;

const engine = {
  sendText: jest.fn(async () => undefined),
  retry: jest.fn(async () => undefined),
  getMessages: jest.fn(() => []),
  loadOlder: jest.fn(async () => undefined),
  setActiveConversation: jest.fn(async () => undefined),
  mute: jest.fn(async () => undefined),
};

const conversation = (overrides: Record<string, unknown> = {}) => ({
  id: 'chat-1',
  kind: 'DIRECT' as const,
  groupId: null,
  friendUserId: 'friend-1',
  title: 'Riya',
  subtitle: '@riya',
  avatarUrl: null,
  isArchived: false,
  lastSeq: '3',
  lastReadSeq: '1',
  clearedBeforeSeq: '0',
  unreadCount: 0,
  lastMessageAt: '2027-01-01T10:00:00.000Z',
  mutedUntil: null,
  ...overrides,
});

const item = (overrides: Record<string, unknown> = {}) => ({
  id: 'server-1',
  clientMessageId: 'client-1',
  conversationId: 'chat-1',
  seq: 1,
  senderId: 'friend-1',
  mine: false,
  kind: 'TEXT' as const,
  payload: { v: 1 as const, t: 'text' as const, body: 'Hello' },
  unreadable: false,
  deleted: false,
  replyToId: null,
  mediaId: null,
  createdAt: '2027-01-01T10:00:00.000Z',
  status: 'sent' as const,
  seen: false,
  ...overrides,
});

describe('chat screens', () => {
  let renderers: ReactTestRenderer.ReactTestRenderer[] = [];

  afterEach(async () => {
    jest.clearAllMocks();
    while (renderers.length) {
      const renderer = renderers.pop();
      if (renderer) await act(async () => renderer.unmount());
    }
  });

  it('renders mine, theirs, deleted and failed messages, and retries failed messages', async () => {
    const failed = item({ clientMessageId: 'failed-1', mine: true, senderId: 'me', status: 'failed', payload: { v: 1 as const, t: 'text' as const, body: 'Please retry' } });
    mockUseChatThread.mockReturnValue({
      engine,
      conversation: conversation(),
      hasOlder: false,
      messages: [
        item(),
        item({ clientMessageId: 'mine-1', mine: true, senderId: 'me', seq: 2, payload: { v: 1 as const, t: 'text' as const, body: 'My message' }, seen: true }),
        item({ clientMessageId: 'deleted-1', deleted: true, seq: 3, payload: null }),
        failed,
      ],
    });

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => { renderer = ReactTestRenderer.create(<ChatThread conversationId="chat-1" onBack={jest.fn()} />); });
    renderers.push(renderer);

    expect(JSON.stringify(renderer.toJSON())).toContain('Hello');
    expect(JSON.stringify(renderer.toJSON())).toContain('My message');
    expect(JSON.stringify(renderer.toJSON())).toContain('This message was deleted');
    expect(JSON.stringify(renderer.toJSON())).toContain('Not sent · Tap to retry');

    await act(async () => { renderer.root.findByProps({ testID: 'chat-retry-failed-1' }).props.onPress(); });
    expect(engine.retry).toHaveBeenCalledWith(failed);
  });

  it('trims composer text before sending', async () => {
    mockUseChatThread.mockReturnValue({ engine, conversation: conversation(), hasOlder: false, messages: [] });
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => { renderer = ReactTestRenderer.create(<ChatThread conversationId="chat-1" onBack={jest.fn()} />); });
    renderers.push(renderer);
    const input = renderer.root.findByProps({ testID: 'chat-composer' });
    await act(async () => input.props.onChangeText('  hello Artha  '));
    await act(async () => renderer.root.findByProps({ testID: 'chat-send-button' }).props.onPress());
    expect(engine.sendText).toHaveBeenCalledWith('chat-1', 'hello Artha', null);
  });

  it('header shows a back arrow and name only, and the three-dot menu mutes', async () => {
    mockUseChatThread.mockReturnValue({ engine, conversation: conversation({ subtitle: '@vimal_mehta' }), hasOlder: false, messages: [] });
    const onBack = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => { renderer = ReactTestRenderer.create(<ChatThread conversationId="chat-1" onBack={onBack} />); });
    renderers.push(renderer);
    const json = () => JSON.stringify(renderer.toJSON());
    expect(json()).not.toContain('@vimal_mehta');
    expect(json()).toContain('end-to-end encrypted');
    await act(async () => { renderer.root.findAll((n) => n.props.testID === 'chat-back' && typeof n.props.onPress === 'function')[0].props.onPress(); });
    expect(onBack).toHaveBeenCalled();

    await act(async () => { renderer.root.findAll((n) => n.props.testID === 'chat-menu-button' && typeof n.props.onPress === 'function')[0].props.onPress(); await new Promise((r) => setTimeout(r, 200)); });
    const tap = async (id: string) => act(async () => { renderer.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress(); });
    expect(renderer.root.findAll((n) => n.props.testID === 'chat-option-clear').length).toBeGreaterThan(0);
    await tap('chat-option-mute');
    await tap('chat-mute-8h');
    expect(engine.mute).toHaveBeenCalledWith('chat-1', expect.any(Date));
  });

  it('shows the read-only bar for archived chats', async () => {
    mockUseChatThread.mockReturnValue({ engine, conversation: conversation({ isArchived: true }), hasOlder: false, messages: [] });
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => { renderer = ReactTestRenderer.create(<ChatThread conversationId="chat-1" onBack={jest.fn()} />); });
    renderers.push(renderer);
    expect(renderer.root.findByProps({ testID: 'chat-read-only' })).toBeDefined();
    expect(JSON.stringify(renderer.toJSON())).toContain("You can read this chat but can't send messages.");
  });

  it('shows nothing without a group or friend: there is no chat list', async () => {
    mockUseChatEngine.mockReturnValue(engine);
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => { renderer = ReactTestRenderer.create(<ChatModal visible onClose={jest.fn()} target={null} />); });
    renderers.push(renderer);
    expect(renderer.toJSON()).toBeNull();
  });

  it('opens a group chat straight into the conversation, and back closes it', async () => {
    const openGroup = jest.fn(async () => 'chat-1');
    mockUseChatEngine.mockReturnValue({ ...engine, openGroup });
    mockUseChatThread.mockReturnValue({ engine, conversation: conversation(), hasOlder: false, messages: [] });
    const onClose = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => { renderer = ReactTestRenderer.create(<ChatModal visible onClose={onClose} target={{ type: 'group', id: 'g1' }} />); });
    renderers.push(renderer);
    expect(openGroup).toHaveBeenCalledWith('g1');
    expect(renderer.root.findAllByProps({ testID: 'chat-composer' }).length).toBeGreaterThan(0);

    const back = renderer.root.findAll((n) => n.props.accessibilityLabel === 'Back' && typeof n.props.onPress === 'function')[0];
    await act(async () => { back.props.onPress(); });
    expect(onClose).toHaveBeenCalled();
  });
});
