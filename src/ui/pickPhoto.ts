// Picks one photo (from the library, or a new one from the camera) as a JPEG,
// at most 1024 px and 2 MB, for group, profile and receipt pictures. Returns
// null when the person cancels.
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { t } from '../i18n/t';

const MAX_BYTES = 2 * 1024 * 1024;

export type PickedPhoto = { ok: true; base64: string; uri: string | null } | { ok: false; message: string };

export async function pickPhoto(source: 'library' | 'camera' = 'library'): Promise<PickedPhoto | null> {
  let res: Awaited<ReturnType<typeof launchImageLibrary>>;
  try {
    res = await (source === 'camera' ? launchCamera : launchImageLibrary)({
      mediaType: 'photo',
      selectionLimit: 1,
      includeBase64: true,
      maxWidth: 1024,
      maxHeight: 1024,
      quality: 0.8,
      assetRepresentationMode: 'compatible',
      saveToPhotos: false,
    });
  } catch {
    // e.g. an app build without the photo picker's native code
    return { ok: false, message: t("Photos can't be opened right now. Update the app and try again.") };
  }
  const asset = res.assets?.[0];
  if (res.didCancel || (!asset && !res.errorCode)) {
    return null;
  }
  if (res.errorCode || !asset?.base64) {
    return {
      ok: false,
      message: res.errorCode === 'permission'
          ? source === 'camera'
            ? t('ESplit needs access to your camera for this. You can allow it in Settings.')
            : t('ESplit needs access to your photos for this. You can allow it in Settings.')
          : res.errorCode === 'camera_unavailable'
            ? t('No camera is available on this device.')
            : t("That photo couldn't be opened. Try another one."),
    };
  }
  if ((asset.fileSize ?? 0) > MAX_BYTES) {
    return { ok: false, message: t('That photo is too large. Choose a smaller one.') };
  }
  return { ok: true, base64: asset.base64, uri: asset.uri ?? null };
}
