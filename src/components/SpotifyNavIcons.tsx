import React from 'react';

interface NavIconProps {
  active?: boolean;
  className?: string;
}

export const SpotifyHomeIcon: React.FC<NavIconProps> = ({ active = false, className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
    <path
      fill="currentColor"
      d={
        active
          ? 'M13.5 1.515a3 3 0 0 0-3 0L3 5.845a2 2 0 0 0-1 1.732V21a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-6h4v6a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V7.577a2 2 0 0 0-1-1.732l-7.5-4.33z'
          : 'M12.5 3.247a1 1 0 0 0-1 0L4 7.577V20h4.5v-6a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v6H20V7.577l-7.5-4.33zm-2-1.732a3 3 0 0 1 3 0l7.5 4.33a2 2 0 0 1 1 1.732V21a1 1 0 0 1-1 1h-6.5a1 1 0 0 1-1-1v-6h-3v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7.577a2 2 0 0 1 1-1.732l7.5-4.33z'
      }
    />
  </svg>
);

export const SpotifySearchIcon: React.FC<NavIconProps> = ({ active = false, className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
    {active ? (
      <>
        <path
          fill="currentColor"
          d="M15.356 10.558c0 2.623-2.16 4.75-4.823 4.75-2.664 0-4.824-2.127-4.824-4.75s2.16-4.75 4.824-4.75c2.664 0 4.823 2.127 4.823 4.75z"
        />
        <path
          fill="currentColor"
          d="M1.126 10.558c0-5.14 4.226-9.28 9.407-9.28 5.18 0 9.407 4.14 9.407 9.28a9.157 9.157 0 0 1-2.077 5.816l4.344 4.344a1 1 0 0 1-1.414 1.414l-4.353-4.353a9.454 9.454 0 0 1-5.907 2.058c-5.18 0-9.407-4.14-9.407-9.28zm9.407-7.28c-4.105 0-7.407 3.274-7.407 7.28s3.302 7.279 7.407 7.279 7.407-3.273 7.407-7.28c0-4.005-3.302-7.278-7.407-7.278z"
        />
      </>
    ) : (
      <path
        fill="currentColor"
        d="M10.533 1.279c-5.18 0-9.407 4.14-9.407 9.279s4.226 9.279 9.407 9.279c2.234 0 4.29-.77 5.907-2.058l4.353 4.353a1 1 0 1 0 1.414-1.414l-4.344-4.344a9.157 9.157 0 0 0 2.077-5.816c0-5.14-4.226-9.28-9.407-9.28zm-7.407 9.279c0-4.006 3.302-7.28 7.407-7.28 4.106 0 7.407 3.274 7.407 7.28s-3.301 7.279-7.407 7.279c-4.105 0-7.407-3.273-7.407-7.28z"
      />
    )}
  </svg>
);

export const SpotifyLibraryIcon: React.FC<NavIconProps> = ({ active = false, className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
    <path
      fill="currentColor"
      fillRule={active ? 'nonzero' : 'evenodd'}
      clipRule={active ? 'nonzero' : 'evenodd'}
      d={
        active
          ? 'M3 22a1 1 0 0 1-1-1V3a1 1 0 0 1 2 0v18a1 1 0 0 1-1 1zM9 2a1 1 0 0 0-1 1v18a1 1 0 1 0 2 0V3a1 1 0 0 0-1-1zM15.5 2.134A1 1 0 0 0 14 3v18a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V6.464a1 1 0 0 0-.5-.866l-6-3.464z'
          : 'M3 22a1 1 0 0 1-1-1V3a1 1 0 0 1 2 0v18a1 1 0 0 1-1 1zM9 2a1 1 0 0 0-1 1v18a1 1 0 1 0 2 0V3a1 1 0 0 0-1-1zM15.5 2.134A1 1 0 0 0 14 3v18a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V6.464a1 1 0 0 0-.5-.866l-6-3.464zM16 4.732v15.268h4V7.041l-4-2.309z'
      }
    />
  </svg>
);

export const SpotifyUnlimitedIcon: React.FC<NavIconProps> = ({ active = false, className = 'w-6 h-6' }) => {
  const maskId = React.useId();
  const radius = active ? 10.85 : 10.5;
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <defs>
        <mask id={maskId}>
          <rect width="24" height="24" fill="black" />
          <circle cx="12" cy="12" r={radius} fill="white" />
          <path
            fill="none"
            stroke="black"
            strokeWidth="2.05"
            strokeLinecap="round"
            d="M6.3 10.65C9.85 8.85 14.35 9.05 17.85 11"
          />
          <path
            fill="none"
            stroke="black"
            strokeWidth="1.85"
            strokeLinecap="round"
            d="M7.55 14.45C10.5 13.05 13.95 13.25 16.65 14.85"
          />
        </mask>
      </defs>
      <circle cx="12" cy="12" r={radius} fill="currentColor" mask={`url(#${maskId})`} />
    </svg>
  );
};

export const SpotifyCreateIcon: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
    <path
      fill="currentColor"
      d="M12 4a1 1 0 0 1 1 1v6h6a1 1 0 1 1 0 2h-6v6a1 1 0 1 1-2 0v-6H5a1 1 0 1 1 0-2h6V5a1 1 0 0 1 1-1z"
    />
  </svg>
);
