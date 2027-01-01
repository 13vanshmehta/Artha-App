/** Web: the chat identity is kept in the AES-GCM encrypted IndexedDB store. */
import { secureWebDelete, secureWebGet, secureWebSet } from './secureStorage.web';

export interface ChatIdentity {
  userId: string;
  deviceId: string;
  publicKey: string;
  secretKey: string;
}

const key = (userId: string) => `chat-identity:${userId}`;

export async function loadChatIdentity(userId: string): Promise<ChatIdentity | null> {
  try {
    const raw = await secureWebGet(key(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ChatIdentity;
    return parsed.userId === userId && parsed.deviceId && parsed.secretKey ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveChatIdentity(identity: ChatIdentity): Promise<void> {
  await secureWebSet(key(identity.userId), JSON.stringify(identity));
}

export async function clearChatIdentity(userId: string): Promise<void> {
  await secureWebDelete(key(userId));
}
