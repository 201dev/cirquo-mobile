import { PermissionsAndroid, Platform } from 'react-native';
import {
  launchCamera,
  launchImageLibrary,
} from 'react-native-image-picker';
import { pickProductPhoto } from '@/lib/product-photo';

const mockedLaunchCamera = launchCamera as jest.Mock;
const mockedLaunchImageLibrary = launchImageLibrary as jest.Mock;

describe('pickProductPhoto', () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'android',
    });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalOs,
    });
  });

  test('requests Android CAMERA permission before launchCamera and returns picked asset', async () => {
    const checkSpy = jest
      .spyOn(PermissionsAndroid, 'check')
      .mockResolvedValueOnce(false);
    const requestSpy = jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValueOnce(PermissionsAndroid.RESULTS.GRANTED);
    mockedLaunchCamera.mockResolvedValueOnce({
      assets: [{ uri: 'file:///tmp/photo.jpg', type: 'image/jpeg' }],
    });

    const result = await pickProductPhoto('camera');

    expect(checkSpy).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.CAMERA);
    expect(requestSpy).toHaveBeenCalled();
    expect(mockedLaunchCamera).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaType: 'photo',
        cameraType: 'back',
        saveToPhotos: false,
      }),
    );
    expect(result).toEqual({
      status: 'picked',
      asset: { uri: 'file:///tmp/photo.jpg', type: 'image/jpeg' },
    });
  });

  test('blocks launchCamera cleanly when Android CAMERA permission is denied', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValueOnce(false);
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValueOnce(PermissionsAndroid.RESULTS.DENIED);

    const result = await pickProductPhoto('camera');

    expect(mockedLaunchCamera).not.toHaveBeenCalled();
    expect(result.status).toBe('error');
    if (result.status === 'error') {
      expect(result.message).toContain('Izin kamera ditolak');
    }
  });

  test('opens gallery directly without requesting camera permission', async () => {
    const checkSpy = jest.spyOn(PermissionsAndroid, 'check');
    mockedLaunchImageLibrary.mockResolvedValueOnce({
      assets: [{ uri: 'content://media/123', type: 'image/png' }],
    });

    const result = await pickProductPhoto('gallery');

    expect(checkSpy).not.toHaveBeenCalled();
    expect(mockedLaunchImageLibrary).toHaveBeenCalledWith(
      expect.objectContaining({ mediaType: 'photo', selectionLimit: 1 }),
    );
    expect(result).toEqual({
      status: 'picked',
      asset: { uri: 'content://media/123', type: 'image/png' },
    });
  });

  test('maps camera_unavailable, cancel, and unexpected rejections cleanly', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    mockedLaunchCamera.mockResolvedValueOnce({
      errorCode: 'camera_unavailable',
    });
    const unavailable = await pickProductPhoto('camera');
    expect(unavailable.status).toBe('error');
    if (unavailable.status === 'error') {
      expect(unavailable.message).toContain('Kamera tidak tersedia');
    }

    mockedLaunchImageLibrary.mockResolvedValueOnce({ didCancel: true });
    expect(await pickProductPhoto('gallery')).toEqual({ status: 'cancelled' });

    mockedLaunchCamera.mockRejectedValueOnce(new Error('native crash'));
    const failed = await pickProductPhoto('camera');
    expect(failed.status).toBe('error');
  });
});
