// Picks one photo from the library as a JPEG, at most 1024 px and 2 MB, for
// group and profile pictures. Returns null when the person cancels.
import { launchImageLibrary } from 'react-native-image-picker';

const MAX_BYTES = 2 * 1024 * 1024;

export type PickedPhoto = { ok: true; base64: string; uri: string | null } | { ok: false; message: string };

export async function pickPhoto(): Promise<PickedPhoto | null> {
  let res: Awaited<ReturnType<typeof launchImageLibrary>>;
  try {
    res = await launchImageLibrary({
      mediaType: 'photo',
      selectionLimit: 1,
      includeBase64: true,
      maxWidth: 1024,
      maxHeight: 1024,
      quality: 0.8,
      assetRepresentationMode: 'compatible',
    });
  } catch {
    // e.g. an app build without the photo picker's native code
    return { ok: false, message: "Photos can't be opened right now. Update the app and try again." };
  }
  const asset = res.assets?.[0];
  if (res.didCancel || (!asset && !res.errorCode)) {
    return null;
  }
  if (res.errorCode || !asset?.base64) {
    return {
      ok: false,
      message: res.errorCode === 'permission' ? 'ESplit needs access to your photos for this. You can allow it in Settings.' : "That photo couldn't be opened. Try another one.",
    };
  }
  if ((asset.fileSize ?? 0) > MAX_BYTES) {
    return { ok: false, message: 'That photo is too large. Choose a smaller one.' };
  }
  return { ok: true, base64: asset.base64, uri: asset.uri ?? null };
}
