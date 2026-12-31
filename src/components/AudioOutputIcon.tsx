import React from 'react';
import { Headphones } from 'lucide-react';
import type { AudioOutputDeviceInfo } from '../utils/audioOutput';

export const AudioOutputIcon: React.FC<{ device: AudioOutputDeviceInfo; className?: string }> = ({
  device,
  className = 'w-5 h-5',
}) => {
  if (device.isExternal) {
    return <Headphones className={`${className} text-[#1ed760]`} strokeWidth={2.2} aria-hidden="true" />;
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="2" y="5" width="9" height="14" rx="1.8" />
      <rect x="13" y="3" width="9" height="18" rx="1.8" />
      <circle cx="17.5" cy="14" r="2.2" />
      <circle cx="17.5" cy="8" r="0.8" fill="currentColor" />
    </svg>
  );
};
