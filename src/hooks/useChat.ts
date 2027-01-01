/**
 * React bindings for the chat engine (src/services/chat/chatEngine.ts).
 *
 *   const engine = useChatEngine();           // null until signed in
 *   const inbox = useChatInbox();              // conversations + unread total
 *   const thread = useChatThread(conversationId);
 *
 * Sync runs only while the app is in the foreground and a chat hook is mounted
 * somewhere (e.g. the inbox badge), so it costs nothing in the background.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { ConversationView } from '../api/chat';
import { ChatEngine, ChatItem, getChatEngine } from '../services/chat/chatEngine';

let mounted = 0;

function useEngineVersion(engine: ChatEngine | null): number {
  return useSyncExternalStore(
    engine ? engine.subscribe : noopSubscribe,
    engine ? engine.getVersion : zero,
    engine ? engine.getVersion : zero,
  );
}
const noopSubscribe = () => () => undefined;
const zero = () => 0;

export function useChatEngine(): ChatEngine | null {
  const { user } = useAuth();
  const engine = useMemo(() => (user?.id ? getChatEngine(user.id) : null), [user?.id]);

  useEffect(() => {
    if (!engine) return undefined;
    mounted += 1;
    if (AppState.currentState !== 'background') engine.start();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        engine.start();
        void engine.refreshConversations().catch(() => undefined);
      } else if (state === 'background') {
        engine.stop();
      }
    });
    return () => {
      sub.remove();
      mounted -= 1;
      if (mounted <= 0) engine.stop();
    };
  }, [engine]);

  return engine;
}

export function useChatInbox(): {
  engine: ChatEngine | null;
  conversations: ConversationView[];
  unread: number;
  refresh: () => Promise<void>;
} {
  const engine = useChatEngine();
  useEngineVersion(engine);
  useEffect(() => {
    void engine?.refreshConversations().catch(() => undefined);
  }, [engine]);
  return {
    engine,
    conversations: engine ? [...engine.getConversations()] : [],
    unread: engine?.totalUnread() ?? 0,
    refresh: async () => {
      await engine?.refreshConversations();
    },
  };
}

export function useChatThread(conversationId: string | null): {
  engine: ChatEngine | null;
  messages: ChatItem[];
  hasOlder: boolean;
  conversation: ConversationView | null;
} {
  const engine = useChatEngine();
  useEngineVersion(engine);

  useEffect(() => {
    if (!engine || !conversationId) return undefined;
    void engine.setActiveConversation(conversationId).catch(() => undefined);
    return () => {
      void engine.setActiveConversation(null);
    };
  }, [engine, conversationId]);

  if (!engine || !conversationId) {
    return { engine, messages: [], hasOlder: false, conversation: null };
  }
  return {
    engine,
    messages: engine.getMessages(conversationId),
    hasOlder: engine.hasOlder(conversationId),
    conversation: engine.getConversations().find((c) => c.id === conversationId) ?? null,
  };
}
