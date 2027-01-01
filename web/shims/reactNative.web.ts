export * from 'react-native-web';
import * as ReactNativeWeb from 'react-native-web';

export const PermissionsAndroid = {
  PERMISSIONS: { CAMERA: 'android.permission.CAMERA', READ_CONTACTS: 'android.permission.READ_CONTACTS', POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
  RESULTS: { GRANTED: 'granted', DENIED: 'denied', NEVER_ASK_AGAIN: 'never_ask_again' },
  async check() { return false; },
  async request() { return 'denied'; },
};

export const TurboModuleRegistry = {
  get<T = unknown>(): T | null { return null; },
  getEnforcing<T = unknown>(): T { throw new Error('Native TurboModule is unavailable on the web.'); },
};

const webNotificationManager = {
  async areNotificationsEnabled() { return typeof Notification === 'undefined' || Notification.permission !== 'denied'; },
  async requestNotificationPermission() { return typeof Notification === 'undefined' ? false : (await Notification.requestPermission()) === 'granted'; },
  async showNotification(title: string, message: string) { if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification(title, { body: message }); },
  async showNotificationWithLink(title: string, message: string) { if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification(title, { body: message }); },
};

export const NativeModules = {
  ...((ReactNativeWeb as any).NativeModules || {}),
  ArthaNotificationManager: webNotificationManager,
  ArthaBiometricPrompt: {
    async getAvailableBiometrics() { return { biometricAvailable: false, deviceCredentialAvailable: false, label: '' }; },
    async authenticate() { return { success: false, cancelled: true, errorMessage: 'Biometric unlock is not available on web. Use your PIN instead.' }; },
  },
};
