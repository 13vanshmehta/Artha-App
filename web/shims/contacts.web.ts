type Contact = { recordID: string; displayName: string; phoneNumbers: Array<{ number: string }>; emailAddresses: Array<{ email: string }> };

const unsupported = 'Contact Picker is not supported in this browser. You can paste a phone number or email instead.';

const Contacts = {
  async requestPermission(): Promise<'authorized' | 'limited' | 'denied'> {
    return 'contacts' in navigator && typeof (navigator as any).contacts?.select === 'function' ? 'authorized' : 'denied';
  },
  async getAllWithoutPhotos(): Promise<Contact[]> {
    const api = (navigator as any).contacts;
    if (!api?.select) throw new Error(unsupported);
    const selected = await api.select(['name', 'tel', 'email'], { multiple: true });
    return (selected || []).map((item: any, index: number) => ({
      recordID: String(index),
      displayName: item.name?.[0] || item.tel?.[0] || item.email?.[0] || 'Contact',
      phoneNumbers: (item.tel || []).map((number: string) => ({ number })),
      emailAddresses: (item.email || []).map((email: string) => ({ email })),
    }));
  },
};

export default Contacts;
