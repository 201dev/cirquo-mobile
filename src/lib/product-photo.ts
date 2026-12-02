import { PermissionsAndroid, Platform } from 'react-native';
import {
  launchCamera,
  launchImageLibrary,
  type Asset,
  type ImagePickerResponse,
} from 'react-native-image-picker';

export type PhotoSource = 'camera' | 'gallery';

export type PickProductPhotoResult =
  | { status: 'picked'; asset: Asset }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

const SHARED_PHOTO_OPTIONS = {
  mediaType: 'photo' as const,
  quality: 0.8 as const,
  maxWidth: 1600,
  maxHeight: 1600,
};

async function ensureAndroidCameraPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    // AndroidManifest declares CAMERA, so react-native-image-picker requires runtime grant before launchCamera.
    const alreadyGranted = await PermissionsAndroid.check(
      PermissionsAndroid.PERMISSIONS.CAMERA,
    );
    if (alreadyGranted) return true;

    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.CAMERA,
      {
        title: 'Izin Kamera Cirquo',
        message:
          'Cirquo memerlukan akses kamera agar Mitra Usaha dapat memotret foto produk Rescue Item.',
        buttonPositive: 'Izinkan',
        buttonNegative: 'Batal',
      },
    );
    return granted === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

function mapPickerResponse(
  response: ImagePickerResponse,
  source: PhotoSource,
): PickProductPhotoResult {
  if (response.didCancel) {
    return { status: 'cancelled' };
  }

  if (response.errorCode) {
    if (response.errorCode === 'camera_unavailable') {
      return {
        status: 'error',
        message: 'Kamera tidak tersedia pada perangkat ini.',
      };
    }
    if (response.errorCode === 'permission') {
      return {
        status: 'error',
        message:
          source === 'camera'
            ? 'Izin kamera ditolak. Aktifkan izin kamera di pengaturan perangkat.'
            : 'Izin galeri ditolak. Aktifkan izin foto di pengaturan perangkat.',
      };
    }
    return {
      status: 'error',
      message:
        source === 'camera'
          ? 'Gagal mengambil foto dari kamera. Coba lagi atau pilih dari galeri.'
          : 'Gagal memilih foto dari galeri. Coba lagi.',
    };
  }

  const asset = response.assets?.[0];
  if (!asset?.uri) {
    return { status: 'cancelled' };
  }

  return { status: 'picked', asset };
}

export async function pickProductPhoto(
  source: PhotoSource,
): Promise<PickProductPhotoResult> {
  try {
    if (source === 'camera') {
      const hasPermission = await ensureAndroidCameraPermission();
      if (!hasPermission) {
        return {
          status: 'error',
          message:
            'Izin kamera ditolak. Aktifkan izin kamera di pengaturan perangkat.',
        };
      }
      const response = await launchCamera({
        ...SHARED_PHOTO_OPTIONS,
        cameraType: 'back',
        saveToPhotos: false,
      });
      return mapPickerResponse(response, 'camera');
    }

    const response = await launchImageLibrary({
      ...SHARED_PHOTO_OPTIONS,
      selectionLimit: 1,
    });
    return mapPickerResponse(response, 'gallery');
  } catch {
    return {
      status: 'error',
      message:
        source === 'camera'
          ? 'Kamera tidak dapat dibuka. Coba lagi atau pilih dari galeri.'
          : 'Galeri tidak dapat dibuka. Coba lagi.',
    };
  }
}
