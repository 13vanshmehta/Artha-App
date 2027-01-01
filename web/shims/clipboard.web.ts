const clipboard = {
  async setString(value: string): Promise<void> {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
  },
  async getString(): Promise<string> {
    return navigator.clipboard?.readText ? navigator.clipboard.readText() : '';
  },
  hasString: async () => Boolean(navigator.clipboard?.readText),
  hasURL: async () => false,
  setUrl: async (value: string) => { if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value); },
};
export default clipboard;
export { clipboard as Clipboard };
