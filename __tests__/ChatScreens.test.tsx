import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { ChatInbox, ChatInboxButton, ChatModal, ChatThread } from '../src/components/chat/ChatScreens';

jest.mock('../src/hooks/useChat', () => ({
  useChatInbox: jest.fn(),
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

const mockUseChatInbox = jest.requireMock('../src/hooks/useChat').useChatInbox as jest.Mock;
const mockUseChatThread = jest.requireMock('../src/hooks/useChat').useChatThread as jest.Mock;
const mockUseChatEngine = jest.requireMock('../src/hooks/useChat').useChatEngine as jest.Mock;

const engine = {
  sendText: jest.fn(async () => undefined),
  retry: jest.fn(async () => undefined),
  getMessages: jest.fn(() => []),
  loadOlder: jest.fn(async () => undefined),
  setActiveConversation: jest.fn(async () => undefined),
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

  it('renders the unread badge and orders the inbox by latest activity', async () => {
    mockUseChatInbox.mockReturnValue({
      engine,
      unread: 120,
      refresh: jest.fn(async () => undefined),
      conversations: [
        conversation({ id: 'older', title: 'Older chat', lastMessageAt: '2026-12-30T10:00:00.000Z', unreadCount: 1 }),
        conversation({ id: 'newer', title: 'Newer chat', lastMessageAt: '2027-01-01T12:00:00.000Z', unreadCount: 101 }),
      ],
    });

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => { renderer = ReactTestRenderer.create(<ChatInbox onClose={jest.fn()} onOpenThread={jest.fn()} />); });
    renderers.push(renderer);

    expect(renderer.root.findByProps({ testID: 'chat-unread-badge-newer' })).toBeDefined();
    const visibleText = renderer.root.findAllByType(Text).map((node) => String(node.props.children ?? '')).join(' ');
    expect(visibleText.indexOf('Newer chat')).toBeLessThan(visibleText.indexOf('Older chat'));
    expect(visibleText).toContain('99+');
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

  it('shows the read-only bar for archived chats', async () => {
    mockUseChatThread.mockReturnValue({ engine, conversation: conversation({ isArchived: true }), hasOlder: false, messages: [] });
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => { renderer = ReactTestRenderer.create(<ChatThread conversationId="chat-1" onBack={jest.fn()} />); });
    renderers.push(renderer);
    expect(renderer.root.findByProps({ testID: 'chat-read-only' })).toBeDefined();
    expect(JSON.stringify(renderer.toJSON())).toContain("You can read this chat but can't send messages.");
  });

  it('shows the unread count on the Chats button', async () => {
    mockUseChatInbox.mockReturnValue({ engine, unread: 3, refresh: jest.fn(async () => undefined), conversations: [] });
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => { renderer = ReactTestRenderer.create(<ChatInboxButton onPress={jest.fn()} />); });
    renderers.push(renderer);
    expect(renderer.root.findByProps({ testID: 'chat-inbox-badge' })).toBeDefined();
    expect(renderer.root.findByProps({ testID: 'chat-inbox-button' }).props.accessibilityLabel).toBe('Chats, 3 unread');
  });

  it('opens the Chats list when there is no target, and closing a chat returns to it', async () => {
    mockUseChatEngine.mockReturnValue(engine);
    mockUseChatInbox.mockReturnValue({
      engine,
      unread: 0,
      refresh: jest.fn(async () => undefined),
      conversations: [conversation({ id: 'chat-1', title: 'Goa Trip' })],
    });
    mockUseChatThread.mockReturnValue({ engine, conversation: conversation(), hasOlder: false, messages: [] });
    const onClose = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => { renderer = ReactTestRenderer.create(<ChatModal visible onClose={onClose} target={null} />); });
    renderers.push(renderer);
    expect(renderer.root.findAllByProps({ testID: 'chat-new-button' }).length).toBeGreaterThan(0);

    await act(async () => { renderer.root.findByProps({ testID: 'chat-conversation-chat-1' }).props.onPress(); });
    expect(renderer.root.findAllByProps({ testID: 'chat-composer' }).length).toBeGreaterThan(0);

    const close = renderer.root.findAll((n) => n.props.accessibilityLabel === 'Close chat' && typeof n.props.onPress === 'function')[0];
    await act(async () => { close.props.onPress(); });
    expect(onClose).not.toHaveBeenCalled();
    expect(renderer.root.findAllByProps({ testID: 'chat-new-button' }).length).toBeGreaterThan(0);
  });
});
