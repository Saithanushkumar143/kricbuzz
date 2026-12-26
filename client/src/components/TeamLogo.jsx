import React, { useEffect, useState } from 'react';
import { resolveTeamLogoUrl } from '../teamLogos.js';

export default function TeamLogo({ logoUrl, name, short, size = 28, className = '' }) {
  const src = resolveTeamLogoUrl({ logoUrl, name, short });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const fallbackText = String(short || name || 'TM').slice(0, 3).toUpperCase();

  if (src && !failed) {
    return (
      <span
        className={`team-logo-frame ${className}`}
        style={{
          width: size,
          height: size,
          minWidth: size,
          borderRadius: '50%',
          overflow: 'hidden',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#ffffff',
          border: '1px solid var(--border-strong)',
          flexShrink: 0
        }}
      >
        <img
          src={src}
          alt={name || fallbackText}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block'
          }}
        />
      </span>
    );
  }

  return (
    <span
      className={`mc-flag flag-DEFAULT ${className}`}
      style={{ width: size, height: size, minWidth: size, fontSize: size >= 38 ? '0.82rem' : '0.66rem' }}
      aria-label={name || fallbackText}
    >
      {fallbackText}
    </span>
  );
}
