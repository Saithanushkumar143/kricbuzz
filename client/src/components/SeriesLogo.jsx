import React, { useEffect, useState } from 'react';
import { getLogoScaleKind } from '../teamLogos.js';
import TeamLogo from './TeamLogo.jsx';

export default function SeriesLogo({
  logoUrl = '',
  fallbackLogos = [],
  name = 'Series',
  short = 'SR',
  variant = '',
  size = 30
}) {
  const cleanLogoUrl = typeof logoUrl === 'string' ? logoUrl.trim() : '';

  const [logoFailed, setLogoFailed] = useState(false);
  const [pairFailed, setPairFailed] = useState(false);

  const normalizedFallback = Array.isArray(fallbackLogos)
    ? Array.from(
        new Set(
          fallbackLogos
            .map((u) => (typeof u === 'string' ? u.trim() : ''))
            .filter(Boolean)
        )
      )
    : [];
  const pair = (
    logoFailed && cleanLogoUrl
      ? normalizedFallback.filter((u) => u !== cleanLogoUrl)
      : normalizedFallback
  ).slice(0, 2);
  const pairKey = pair.join('|');

  useEffect(() => {
    setLogoFailed(false);
  }, [cleanLogoUrl]);

  useEffect(() => {
    setPairFailed(false);
  }, [pairKey]);

  if (cleanLogoUrl && !logoFailed) {
    return (
      <span
        className="series-logo-frame"
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          minWidth: size
        }}
      >
        <img
          key="primary"
          className={`series-logo-img is-${getLogoScaleKind(cleanLogoUrl)}`}
          src={cleanLogoUrl}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setLogoFailed(true)}
        />
      </span>
    );
  }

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

  if (pair.length >= 1 && !pairFailed) {
    return (
      <span
        className="series-logo-frame"
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          minWidth: size
        }}
      >
        <img
          key="single-fallback"
          className={`series-logo-img is-${getLogoScaleKind(pair[0])}`}
          src={pair[0]}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setPairFailed(true)}
        />
      </span>
    );
  }

  return (
    <span
      className={`series-avatar${variant ? ` ${variant}` : ''}`}
      aria-hidden="true"
      style={{ width: size, height: size, minWidth: size }}
    >
      {short}
    </span>
  );
}
