type PickerOptions = {
  mediaType?: string;
  selectionLimit?: number;
  includeBase64?: boolean;
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  cameraType?: string;
};

function readFile(file: File, options: PickerOptions): Promise<any> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = async () => {
      const originalUrl = String(reader.result || '');
      let dataUrl = originalUrl;
      if (options.maxWidth || options.maxHeight || options.quality) {
        try {
          const image = new Image();
          image.src = originalUrl;
          await image.decode();
          const ratio = Math.min(
            1,
            (options.maxWidth || image.width) / image.width,
            (options.maxHeight || image.height) / image.height,
          );
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.width * ratio));
          canvas.height = Math.max(1, Math.round(image.height * ratio));
          canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
          dataUrl = canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', options.quality ?? 0.8);
        } catch { /* use the original data URL */ }
      }
      resolve({ fileName: file.name, fileSize: file.size, height: 0, width: 0, type: file.type, uri: dataUrl, base64: dataUrl.split(',')[1] || '' });
    };
    reader.readAsDataURL(file);
  });
}

function openPicker(options: PickerOptions = {}, capture = false): Promise<any> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = options.mediaType === 'photo' || !options.mediaType ? 'image/*' : '*/*';
    if (capture) input.setAttribute('capture', options.cameraType === 'front' ? 'user' : 'environment');
    input.multiple = Boolean(options.selectionLimit && options.selectionLimit > 1);
    input.onchange = async () => {
      const files = Array.from(input.files || []).slice(0, options.selectionLimit || 1);
      if (!files.length) { resolve({ didCancel: true, assets: [] }); return; }
      try { resolve({ didCancel: false, assets: await Promise.all(files.map((file) => readFile(file, options))) }); }
      catch (error) { resolve({ didCancel: false, errorCode: 'others', errorMessage: String(error) }); }
    };
    input.click();
  });
}

export const launchImageLibrary = (options?: PickerOptions) => openPicker(options, false);
export const launchCamera = (options?: PickerOptions) => openPicker(options, true);
