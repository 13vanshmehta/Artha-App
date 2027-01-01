export const appleAuth = {
  isSupported: false,
  Operation: { LOGIN: 'LOGIN' },
  Scope: { FULL_NAME: 0, EMAIL: 1 },
  Error: { CANCELED: 'ERR_REQUEST_CANCELED' },
  performRequest: async () => { throw new Error('Apple Sign-In is not available on the web yet.'); },
};
