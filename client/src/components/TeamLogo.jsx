import React, { useEffect, useState } from 'react';
import { getLogoScaleKind, resolveTeamLogoUrl } from '../teamLogos.js';

export default function TeamLogo({ logoUrl, name, short, size = 28, className = '' }) {
  const src = resolveTeamLogoUrl({ logoUrl, name, short });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const fallbackText = String(short || name || 'TM').slice(0, 3).toUpperCase();
  const extraClass = className ? ` ${className}` : '';

  if (src && !failed) {
    const scaleKind = getLogoScaleKind(src);
    return (
      <span
        className={`team-logo-frame${extraClass}`}
        style={{
          width: size,
          height: size,
          minWidth: size
        }}
      >
        <img
          className={`team-logo-img is-${scaleKind}`}
          src={src}
          alt={name || fallbackText}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }

  return (
    <span
      className={`mc-flag flag-DEFAULT${extraClass}`}
      style={{ width: size, height: size, minWidth: size, fontSize: size >= 38 ? '0.82rem' : '0.66rem' }}
      aria-label={name || fallbackText}
    >
      {fallbackText}
    </span>
  );
}
