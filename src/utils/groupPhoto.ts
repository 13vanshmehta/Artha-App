import { launchImageLibrary } from 'react-native-image-picker';

/**
 * Safely under the backend's 1,800,000-char DTO limit and 2 MB Express body cap.
 * Normal 480x480 JPEGs at quality 0.5 are ~35–120 KB in base64 (also well under
 * older backends with a 500,000-char limit).
 */
export const MAX_GROUP_PHOTO_DATA_URL_LENGTH = 1_500_000;

export type PickGroupPhotoResult =
  | { status: 'cancelled' }
  | { status: 'picked'; dataUrl: string }
  | { status: 'error'; title: string; message: string };

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export function normalizeImageMimeType(rawType?: string | null): string {
  const cleaned = (rawType ?? '').trim().toLowerCase();
  if (cleaned === 'image/jpg' || cleaned === 'image/pjpeg') {
    return 'image/jpeg';
  }
  if (ALLOWED_IMAGE_MIMES.has(cleaned)) {
    return cleaned;
  }
  return 'image/jpeg';
}

export async function pickGroupPhotoDataUrl(): Promise<PickGroupPhotoResult> {
  try {
    const res = await launchImageLibrary({
      mediaType: 'photo',
      selectionLimit: 1,
      maxWidth: 480,
      maxHeight: 480,
      quality: 0.5,
      includeBase64: true,
      // Ask iOS PHPicker to transcode HEIC/RAW photos to a compatible JPEG.
      assetRepresentationMode: 'compatible',
    });

    if (res.didCancel) {
      return { status: 'cancelled' };
    }

    if (res.errorCode) {
      const message =
        res.errorCode === 'permission'
          ? 'Please allow Photo Library access for Artha in Settings.'
          : res.errorMessage || 'Could not select photo.';
      return { status: 'error', title: 'Photo Access', message };
    }

    const asset = res.assets?.[0];
    if (!asset) {
      return {
        status: 'error',
        title: 'Photo Unavailable',
        message: 'Could not read the selected photo. Please try another image.',
      };
    }

    const rawBase64 = asset.base64?.replace(/\s+/g, '');
    if (!rawBase64) {
      // Never fall back to device-only file:// or content:// URIs, which break
      // on other devices and are rejected by the backend.
      return {
        status: 'error',
        title: 'Photo Unavailable',
        message:
          'Could not read image data from this photo. Please choose a JPG or PNG image stored on your device.',
      };
    }

    const rawMime = (asset.type ?? '').trim().toLowerCase();
    if (rawMime === 'image/heic' || rawMime === 'image/heif') {
      return {
        status: 'error',
        title: 'Unsupported Format',
        message:
          'HEIC photos could not be converted automatically. Please choose a JPG or PNG image.',
      };
    }

    const mime = normalizeImageMimeType(rawMime);
    const dataUrl = `data:${mime};base64,${rawBase64}`;

    if (dataUrl.length > MAX_GROUP_PHOTO_DATA_URL_LENGTH) {
      return {
        status: 'error',
        title: 'Photo Too Large',
        message:
          'This image is too large to upload (large PNG screenshots ignore compression). Please pick a JPG photo or crop it smaller.',
      };
    }

    return { status: 'picked', dataUrl };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (
      msg.includes('null') ||
      msg.includes('undefined') ||
      msg.includes('ImagePicker') ||
      msg.includes('TurboModule')
    ) {
      return {
        status: 'error',
        title: 'Rebuild Required',
        message:
          'Photo picker requires a fresh native app build with react-native-image-picker linked.',
      };
    }
    return {
      status: 'error',
      title: 'Upload Failed',
      message: msg || 'Could not open photo library.',
    };
  }
}
