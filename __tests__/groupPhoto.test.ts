import { launchImageLibrary } from 'react-native-image-picker';
import {
  MAX_GROUP_PHOTO_DATA_URL_LENGTH,
  normalizeImageMimeType,
  pickGroupPhotoDataUrl,
} from '../src/utils/groupPhoto';

describe('groupPhoto helper', () => {
  const mockLaunch = launchImageLibrary as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('normalizes non-standard image/jpg to image/jpeg', () => {
    expect(normalizeImageMimeType('image/jpg')).toBe('image/jpeg');
    expect(normalizeImageMimeType('IMAGE/PNG')).toBe('image/png');
    expect(normalizeImageMimeType('')).toBe('image/jpeg');
  });

  it('requests compatible representation and returns a clean data URL', async () => {
    mockLaunch.mockResolvedValueOnce({
      assets: [{ type: 'image/jpg', base64: 'QUJD\nREVG' }],
    });

    const res = await pickGroupPhotoDataUrl();
    expect(mockLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaType: 'photo',
        maxWidth: 480,
        maxHeight: 480,
        quality: 0.5,
        includeBase64: true,
        assetRepresentationMode: 'compatible',
      }),
    );
    expect(res).toEqual({
      status: 'picked',
      dataUrl: 'data:image/jpeg;base64,QUJDREVG',
    });
  });

  it('rejects missing base64 instead of falling back to local file:// URI', async () => {
    mockLaunch.mockResolvedValueOnce({
      assets: [{ uri: 'file:///tmp/photo.jpg', type: 'image/jpeg' }],
    });

    const res = await pickGroupPhotoDataUrl();
    expect(res.status).toBe('error');
  });

  it('rejects HEIC photos that were not transcoded', async () => {
    mockLaunch.mockResolvedValueOnce({
      assets: [{ type: 'image/heic', base64: 'QUJD' }],
    });

    const res = await pickGroupPhotoDataUrl();
    expect(res.status).toBe('error');
    if (res.status === 'error') {
      expect(res.title).toBe('Unsupported Format');
    }
  });

  it('rejects oversized base64 payloads with a clear error', async () => {
    mockLaunch.mockResolvedValueOnce({
      assets: [
        {
          type: 'image/png',
          base64: 'A'.repeat(MAX_GROUP_PHOTO_DATA_URL_LENGTH + 10),
        },
      ],
    });

    const res = await pickGroupPhotoDataUrl();
    expect(res.status).toBe('error');
    if (res.status === 'error') {
      expect(res.title).toBe('Photo Too Large');
    }
  });

  it('handles cancellation silently', async () => {
    mockLaunch.mockResolvedValueOnce({ didCancel: true });
    expect(await pickGroupPhotoDataUrl()).toEqual({ status: 'cancelled' });
  });
});
