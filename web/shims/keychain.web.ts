export const ACCESSIBLE = {
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'web',
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 'web',
};
export const ACCESS_CONTROL = {
  BIOMETRY_ANY_OR_DEVICE_PASSCODE: 'web-biometric-unavailable',
  DEVICE_PASSCODE: 'web-device-passcode-unavailable',
  BIOMETRY_CURRENT_SET: 'web-biometric-unavailable',
};
export const AUTHENTICATION_TYPE = { DEVICE_PASSCODE_OR_BIOMETRICS: 'web' };
export const getGenericPassword = async () => false as const;
export const setGenericPassword = async () => false as const;
export const resetGenericPassword = async () => true;
export const hasGenericPassword = async () => false;
export const getSupportedBiometryType = async () => null;
export const SECURITY_LEVEL = {};
export type Result = { username: string; password: string; service?: string };
export type SetOptions = Record<string, unknown>;
