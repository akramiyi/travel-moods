import { useEffect, useState } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import {
  addNativeAudioOutputListener,
  getNativeAudioOutputDevice,
  isNativeQueueAvailable,
  openNativeAudioOutputSettings,
  type NativeAudioOutputInfo,
} from './capacitorAudio';

export type AudioOutputDeviceInfo = NativeAudioOutputInfo;

const DEFAULT_OUTPUT: AudioOutputDeviceInfo = {
  name: 'This phone',
  type: 'speaker',
  isExternal: false,
};

const EXTERNAL_LABEL_REGEX =
  /\b(bluetooth|buds|airpods|headset|headphone|headphones|bullets|earphones|earbuds|wireless|wh-\d|wf-\d|qc\d|bose|sony|jbl|sennheiser|beats|marshall|boat|oneplus|realme|nothing|usb\s*audio)\b/i;

const WIRED_LABEL_REGEX = /\b(wired|headset|headphone|headphones|aux|line\s*out|usb\s*audio|3\.5)\b/i;

async function detectBrowserAudioOutput(): Promise<AudioOutputDeviceInfo> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return DEFAULT_OUTPUT;
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    for (const dev of devices) {
      if (dev.kind !== 'audiooutput') continue;
      const rawLabel = (dev.label || '').trim();
      if (!rawLabel || dev.deviceId === 'default' || dev.deviceId === 'communications') continue;
      if (EXTERNAL_LABEL_REGEX.test(rawLabel)) {
        const cleanName = rawLabel
          .replace(/^(Default|Communications)\s*-\s*/i, '')
          .replace(/\s*\([^)]*Bluetooth[^)]*\)$/i, '')
          .trim();
        const isWired = WIRED_LABEL_REGEX.test(rawLabel) && !/bluetooth|wireless|buds|airpods/i.test(rawLabel);
        return {
          name: cleanName || (isWired ? 'Wired Headphones' : 'Bluetooth Audio'),
          type: isWired ? 'wired' : 'bluetooth',
          isExternal: true,
        };
      }
    }
  } catch {
    // Ignore enumerateDevices restrictions
  }
  return DEFAULT_OUTPUT;
}

/**
 * React hook returning the currently connected audio output device
 * (Bluetooth headset, Wired headphones, or This phone).
 */
export function useAudioOutputDevice(): AudioOutputDeviceInfo {
  const [device, setDevice] = useState<AudioOutputDeviceInfo>(DEFAULT_OUTPUT);

  useEffect(() => {
    let active = true;
    let listenerHandle: PluginListenerHandle | null = null;

    const refresh = async () => {
      if (isNativeQueueAvailable()) {
        const nativeOut = await getNativeAudioOutputDevice();
        if (active && nativeOut) {
          setDevice(nativeOut);
        }
        return;
      }
      const webOut = await detectBrowserAudioOutput();
      if (active) {
        setDevice(webOut);
      }
    };

    void refresh();

    let removeDeviceChange: (() => void) | null = null;
    if (isNativeQueueAvailable()) {
      const promise = addNativeAudioOutputListener((info) => {
        if (active && info) setDevice(info);
      });
      if (promise) {
        promise.then((handle) => {
          if (active) listenerHandle = handle;
          else void handle.remove();
        }).catch(() => {});
      }
    } else if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      const onDeviceChange = () => {
        void refresh();
      };
      navigator.mediaDevices.addEventListener('devicechange', onDeviceChange);
      removeDeviceChange = () => {
        navigator.mediaDevices.removeEventListener('devicechange', onDeviceChange);
      };
    }

    const onFocusOrVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void refresh();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      active = false;
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      removeDeviceChange?.();
      if (listenerHandle) {
        void listenerHandle.remove();
      }
    };
  }, []);

  return device;
}

export async function openSystemAudioOutputPicker(): Promise<boolean> {
  return openNativeAudioOutputSettings();
}
