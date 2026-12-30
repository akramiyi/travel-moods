import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { LiveUpdate } from '@capawesome/capacitor-live-update';
import { DEFAULT_APP_ORIGIN } from './capacitorAudio';

export interface InstalledAppInfo {
  versionCode: number;
  versionName: string;
  packageName: string;
  isDebugBuild: boolean;
  canRequestPackageInstalls: boolean;
  nativeSignature?: string;
}

export interface ApkUpdateStatus {
  updateAvailable: boolean;
  nativeUpdateRequired?: boolean;
  installedVersionCode: number;
  installedVersionName: string;
  installedNativeSignature?: string;
  isDebugBuild: boolean;
  remoteVersionCode: number;
  remoteVersionName: string;
  remoteSignedMode: string;
  nativeSignature?: string;
  minOtaVersionCode: number;
  requiresReinstall: boolean;
  canInstall: boolean;
  downloadUrl: string;
  releaseUrl: string;
  sizeBytes: number;
  publishedAt: string;
}

export interface ApkDownloadProgressEvent {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  status: 'downloading' | 'installing' | 'error';
  message?: string;
}

export interface OtaManifest {
  bundleId: string;
  commitSha?: string;
  channel?: string;
  minNativeVersionCode?: number;
  zipUrl: string;
  fallbackZipUrl?: string;
  checksum?: string;
  sizeBytes?: number;
  builtAt?: string;
}

export interface OtaCheckResult {
  status: 'up_to_date' | 'ready' | 'native_update_required' | 'skipped' | 'error';
  currentBundleId: string;
  manifest?: OtaManifest;
  message?: string;
}

interface AppUpdatePluginInterface {
  getAppInfo(): Promise<InstalledAppInfo>;
  checkForApkUpdate(): Promise<ApkUpdateStatus>;
  openInstallPermissionSettings(): Promise<{ opened: boolean; alreadyAllowed: boolean }>;
  downloadAndInstallApk(opts: {
    url: string;
  }): Promise<{ status: 'started' | 'permission_required'; downloadId?: number }>;
  addListener(
    eventName: 'apkDownloadProgress',
    cb: (ev: ApkDownloadProgressEvent) => void
  ): Promise<PluginListenerHandle>;
}

const AppUpdate = registerPlugin<AppUpdatePluginInterface>('AppUpdate');

const PRIMARY_OTA_ORIGIN = DEFAULT_APP_ORIGIN.replace(/\/+$/, '');
const OTA_MANIFEST_URLS = Array.from(
  new Set([
    `${PRIMARY_OTA_ORIGIN}/updates/manifest.json`,
    'https://travelmoods.sbs/updates/manifest.json',
    'https://github.com/akramiyi/travel-moods/releases/download/latest/ota-manifest.json',
    'https://travel-moods.pages.dev/updates/manifest.json',
  ])
);

export function isAndroidNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export async function notifyOtaReadyOnBoot(): Promise<{
  rollback: boolean;
  currentBundleId: string | null;
}> {
  if (!isAndroidNativeApp()) return { rollback: false, currentBundleId: null };
  try {
    const res = await LiveUpdate.ready();
    return {
      rollback: Boolean(res?.rollback),
      currentBundleId: res?.currentBundleId || null,
    };
  } catch {
    return { rollback: false, currentBundleId: null };
  }
}

export async function getInstalledAppInfo(): Promise<InstalledAppInfo | null> {
  if (!isAndroidNativeApp()) return null;
  try {
    return await AppUpdate.getAppInfo();
  } catch {
    return null;
  }
}

export async function getCurrentWebBundleMeta(): Promise<{
  activeBundleId: string;
  bundledId: string;
  commitSha?: string;
  minNativeVersionCode?: number;
}> {
  let bundledId = 'default';
  let commitSha = '';
  let minNativeVersionCode = 1;
  try {
    const res = await fetch('/ota-bundle.json', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data?.bundleId) bundledId = String(data.bundleId);
      if (data?.commitSha) commitSha = String(data.commitSha);
      if (Number(data?.minNativeVersionCode) > 0) {
        minNativeVersionCode = Number(data.minNativeVersionCode);
      }
    }
  } catch {
    // Use defaults
  }

  let activeBundleId = bundledId;
  if (isAndroidNativeApp()) {
    try {
      const cur = await LiveUpdate.getCurrentBundle();
      if (cur?.bundleId) activeBundleId = cur.bundleId;
    } catch {
      // Ignore
    }
  }
  return { activeBundleId, bundledId, commitSha, minNativeVersionCode };
}

export async function fetchLatestOtaManifest(): Promise<OtaManifest | null> {
  for (const baseUrl of OTA_MANIFEST_URLS) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 4500) : null;
    try {
      const sep = baseUrl.includes('?') ? '&' : '?';
      const res = await fetch(`${baseUrl}${sep}t=${Date.now()}`, {
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (data?.bundleId && data?.zipUrl) {
        return data as OtaManifest;
      }
    } catch {
      // Try next mirror URL
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return null;
}

export async function checkAndDownloadOtaUpdate(
  onProgress?: (pct: number) => void,
  prefetched?: {
    appInfo?: InstalledAppInfo | null;
    manifest?: OtaManifest | null;
  }
): Promise<OtaCheckResult> {
  if (!isAndroidNativeApp()) {
    return { status: 'skipped', currentBundleId: 'web', message: 'OTA applies only to Android APK' };
  }

  const [appInfo, localMeta, manifest] = await Promise.all([
    prefetched && 'appInfo' in prefetched ? Promise.resolve(prefetched.appInfo ?? null) : getInstalledAppInfo(),
    getCurrentWebBundleMeta(),
    prefetched && 'manifest' in prefetched ? Promise.resolve(prefetched.manifest ?? null) : fetchLatestOtaManifest(),
  ]);

  const installedCode = appInfo?.versionCode || 1;
  const currentId = localMeta.activeBundleId || 'default';

  if (!manifest) {
    return {
      status: 'error',
      currentBundleId: currentId,
      message: 'Could not fetch web update manifest.',
    };
  }

  const minNative = Number(manifest.minNativeVersionCode) || 1;
  if (installedCode < minNative) {
    return {
      status: 'native_update_required',
      currentBundleId: currentId,
      manifest,
      message: `APK update required (installed build ${installedCode}, needs ${minNative}+).`,
    };
  }

  if (manifest.bundleId === currentId || manifest.bundleId === localMeta.bundledId) {
    if (!localMeta.activeBundleId || localMeta.activeBundleId === localMeta.bundledId) {
      return {
        status: 'up_to_date',
        currentBundleId: currentId,
        manifest,
        message: 'You are on the latest web bundle.',
      };
    }
  }

  if (manifest.commitSha && localMeta.commitSha && manifest.commitSha === localMeta.commitSha) {
    return {
      status: 'up_to_date',
      currentBundleId: currentId,
      manifest,
      message: 'Web bundle already matches this release.',
    };
  }

  try {
    const existingNext = await LiveUpdate.getNextBundle().catch(() => ({ bundleId: null }));
    if (existingNext?.bundleId === manifest.bundleId) {
      return {
        status: 'ready',
        currentBundleId: currentId,
        manifest,
        message: 'Update ready — restart to apply.',
      };
    }
  } catch {
    // Continue
  }

  let downloadedList: string[] = [];
  try {
    const dlRes = await LiveUpdate.getDownloadedBundles();
    downloadedList = Array.isArray(dlRes?.bundleIds) ? dlRes.bundleIds : [];
  } catch {
    downloadedList = [];
  }

  let listener: PluginListenerHandle | null = null;
  if (!downloadedList.includes(manifest.bundleId)) {
    try {
      onProgress?.(0);
      listener = await LiveUpdate.addListener('downloadBundleProgress', (ev) => {
        if (ev.bundleId === manifest.bundleId && typeof ev.progress === 'number') {
          onProgress?.(Math.max(0, Math.min(100, Math.round(ev.progress * 100))));
        }
      });

      const urlsToTry = [manifest.zipUrl, manifest.fallbackZipUrl].filter(
        (u): u is string => Boolean(u && u.startsWith('https://'))
      );

      let downloadedOk = false;
      let lastErr: unknown = null;
      for (let i = 0; i < urlsToTry.length; i++) {
        try {
          await LiveUpdate.downloadBundle({
            url: urlsToTry[i],
            bundleId: manifest.bundleId,
            checksum: manifest.checksum,
          });
          downloadedOk = true;
          break;
        } catch (err: any) {
          const msg = String(err?.message || err?.code || '');
          if (msg.includes('BUNDLE_ALREADY_EXISTS')) {
            downloadedOk = true;
            break;
          }
          lastErr = err;
        }
      }
      if (!downloadedOk) {
        throw lastErr || new Error('Bundle download failed');
      }
    } catch (err: any) {
      listener?.remove().catch(() => {});
      return {
        status: 'error',
        currentBundleId: currentId,
        manifest,
        message: err?.message || 'Failed to download web update.',
      };
    }
    listener?.remove().catch(() => {});
  }

  try {
    await LiveUpdate.setNextBundle({ bundleId: manifest.bundleId });
    return {
      status: 'ready',
      currentBundleId: currentId,
      manifest,
      message: 'Web update downloaded — restart to apply.',
    };
  } catch (err: any) {
    return {
      status: 'error',
      currentBundleId: currentId,
      manifest,
      message: err?.message || 'Failed to stage web update.',
    };
  }
}

export async function applyOtaUpdateRestart(): Promise<void> {
  if (!isAndroidNativeApp()) return;
  await LiveUpdate.reload();
}

export async function checkForNativeApkUpdate(): Promise<ApkUpdateStatus | null> {
  if (!isAndroidNativeApp()) return null;
  try {
    return await AppUpdate.checkForApkUpdate();
  } catch {
    return null;
  }
}

export async function startNativeApkDownloadAndInstall(
  url: string,
  onProgress?: (ev: ApkDownloadProgressEvent) => void
): Promise<{ status: 'started' | 'permission_required' | 'error'; message?: string }> {
  if (!isAndroidNativeApp()) {
    return { status: 'error', message: 'APK auto-install is only available inside the Android app.' };
  }

  let handle: PluginListenerHandle | null = null;
  if (onProgress) {
    try {
      handle = await AppUpdate.addListener('apkDownloadProgress', (ev) => {
        onProgress(ev);
        if (ev.status === 'installing' || ev.status === 'error') {
          window.setTimeout(() => {
            handle?.remove().catch(() => {});
          }, 1500);
        }
      });
    } catch {
      handle = null;
    }
  }

  try {
    const res = await AppUpdate.downloadAndInstallApk({ url });
    if (res?.status === 'permission_required') {
      handle?.remove().catch(() => {});
      return {
        status: 'permission_required',
        message: 'Allow "Install unknown apps" for Travel Moods in Settings, then tap Update again.',
      };
    }
    return { status: 'started' };
  } catch (err: any) {
    handle?.remove().catch(() => {});
    return {
      status: 'error',
      message: err?.message || 'Failed to start APK download.',
    };
  }
}
