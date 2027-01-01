/**
 * Where this device's chat identity lives: the OS keychain/keystore, bound to
 * this device (never synced to iCloud/Google backups). The web build swaps this
 * file for web/shims/chatKeyStore.web.ts (encrypted IndexedDB).
 */
import * as Keychain from 'react-native-keychain';

export interface ChatIdentity {
  userId: string;
  deviceId: string;
  publicKey: string;
  secretKey: string;
}

const service = (userId: string) => `artha.chat.identity.${userId}`;

export async function loadChatIdentity(userId: string): Promise<ChatIdentity | null> {
  try {
    const found = await Keychain.getGenericPassword({ service: service(userId) });
    if (!found) return null;
    const parsed = JSON.parse(found.password) as ChatIdentity;
    return parsed.userId === userId && parsed.deviceId && parsed.secretKey ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveChatIdentity(identity: ChatIdentity): Promise<void> {
  await Keychain.setGenericPassword('chat-device', JSON.stringify(identity), {
    service: service(identity.userId),
    accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function clearChatIdentity(userId: string): Promise<void> {
  try {
    await Keychain.resetGenericPassword({ service: service(userId) });
  } catch {
    // nothing stored
  }
}
