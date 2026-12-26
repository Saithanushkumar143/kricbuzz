import React, { useState } from 'react';
import TeamLogo from './TeamLogo.jsx';

export default function SeriesLogo({
  logoUrl = '',
  fallbackLogos = [],
  name = 'Series',
  short = 'SR',
  variant = '',
  size = 30
}) {
  const [failed, setFailed] = useState(false);

  if (logoUrl && !failed) {
    return (
      <span
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          borderRadius: 8,
          background: '#ffffff',
          border: '1px solid var(--border-strong)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          flex: '0 0 auto',
          padding: 2
        }}
      >
        <img
          src={logoUrl}
          alt=""
          width={size - 4}
          height={size - 4}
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

  const pair = Array.isArray(fallbackLogos) ? fallbackLogos.filter(Boolean).slice(0, 2) : [];
  const isBilateral = /\btour of\b|\bvs\b|\bin\b/i.test(String(name || ''));

  if (isBilateral && pair.length === 2) {
    const crestSize = Math.max(20, Math.round(size * 0.78));
    return (
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          flex: '0 0 auto',
          width: crestSize + Math.round(crestSize * 0.62),
          position: 'relative',
          height: size
        }}
      >
        <span style={{ position: 'relative', zIndex: 2, display: 'inline-flex' }}>
          <TeamLogo logoUrl={pair[0]} name={name} short={short.slice(0, 2)} size={crestSize} />
        </span>
        <span style={{ marginLeft: -Math.round(crestSize * 0.38), position: 'relative', zIndex: 1, display: 'inline-flex' }}>
          <TeamLogo logoUrl={pair[1]} name={name} short={short.slice(-2)} size={crestSize} />
        </span>
      </span>
    );
  }

  if (pair.length >= 1) {
    return (
      <span
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          borderRadius: 8,
          background: '#ffffff',
          border: '1px solid var(--border-strong)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          flex: '0 0 auto',
          padding: 2
        }}
      >
        <img
          src={pair[0]}
          alt=""
          width={size - 4}
          height={size - 4}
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
    <span className={`series-avatar ${variant}`} aria-hidden="true" style={{ width: size, height: size }}>
      {short}
    </span>
  );
}
