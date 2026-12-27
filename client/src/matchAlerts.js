export function parseOversToBalls(overs) {
  const raw = String(overs || '').trim();
  if (!raw) return 0;
  const parts = raw.split('.');
  const ov = parseInt(parts[0], 10);
  const b = parseInt(parts[1] || '0', 10);
  if (Number.isNaN(ov)) return 0;
  return ov * 6 + (Number.isNaN(b) ? 0 : b);
}

export function getLatestBallKey(match) {
  if (!match) return '';
  const commId = match.commentary?.[0]?.id;
  if (commId) return `c:${commId}`;

  const lb = match.latestBall;
  const a = match.activeInnings;
  if (lb) {
    return `b:${lb.over ?? ''}.${lb.ballNum ?? ''}:${lb.kind || ''}:${lb.label || ''}:${a?.runs ?? ''}-${a?.wickets ?? ''}:${a?.overs || ''}`;
  }
  return `s:${a?.inningsNumber ?? ''}:${a?.runs ?? ''}-${a?.wickets ?? ''}:${a?.overs || ''}`;
}

export function getMatchShortLabel(match) {
  const s1 = String(match?.team1?.short || '').trim().toUpperCase();
  const s2 = String(match?.team2?.short || '').trim().toUpperCase();
  if (s1 && s2) return `${s1} vs ${s2}`;
  return String(match?.title || 'Live match').trim();
}

export function isNoBallDelivery(match) {
  const lb = match?.latestBall;
  if (lb) {
    if (lb.kind === 'noball') return true;
    if (/nb$/i.test(String(lb.label || '').trim())) return true;
  }
  const latestComm = match?.commentary?.[0];
  if (latestComm && /\bno[\s-]?ball\b/i.test(String(latestComm.event || ''))) {
    return true;
  }
  const recentOvers = match?.recentOvers;
  if (Array.isArray(recentOvers) && recentOvers.length > 0) {
    const balls = recentOvers[recentOvers.length - 1]?.balls;
    if (Array.isArray(balls) && balls.length > 0) {
      const last = balls[balls.length - 1];
      if (last?.isNoBall || /nb$/i.test(String(last?.label || '').trim())) return true;
    }
  }
  return false;
}

export function isWideDelivery(match) {
  const lb = match?.latestBall;
  if (lb) {
    if (lb.kind === 'wide') return true;
    if (/wd$/i.test(String(lb.label || '').trim())) return true;
  }
  const latestComm = match?.commentary?.[0];
  if (latestComm && /\bwide\b/i.test(String(latestComm.event || ''))) {
    return true;
  }
  return false;
}

function getLastOverBall(match) {
  const recentOvers = match?.recentOvers;
  if (!Array.isArray(recentOvers) || recentOvers.length === 0) return null;
  const balls = recentOvers[recentOvers.length - 1]?.balls;
  if (!Array.isArray(balls) || balls.length === 0) return null;
  return balls[balls.length - 1];
}

function formatDeliverySnippet(match, fallbackTitle) {
  const comm = match?.commentary?.[0];
  if (comm?.dismissal) return comm.dismissal;
  if (comm?.players && comm?.event) return `${comm.players} — ${comm.event}`;
  if (comm?.text) return comm.text.slice(0, 90);
  if (match?.status) return match.status;
  return fallbackTitle;
}

/**
 * Detects important match segments between two snapshots of the SAME match:
 *   'wicket' | 'six' | 'noball' | 'four'
 *
 * Returns null on initial baseline snapshot (prev is null) or routine deliveries
 * (dot, 1, 2, 3, wide, leg bye, etc.).
 */
export function detectImportantSegment(prev, next) {
  if (!prev || !next) return null;
  const prevId = String(prev.matchId || prev.id || '');
  const nextId = String(next.matchId || next.id || '');
  if (!nextId || prevId !== nextId) return null;

  const prevA = prev.activeInnings;
  const nextA = next.activeInnings;
  if (!nextA) return null;

  const prevKey = getLatestBallKey(prev);
  const nextKey = getLatestBallKey(next);
  if (!nextKey || prevKey === nextKey) return null;

  // Avoid spurious alerts when innings switches or score resets downward
  if (prevA && Number(nextA.inningsNumber || 1) !== Number(prevA.inningsNumber || 1)) {
    return null;
  }

  const runDiff = prevA ? Number(nextA.runs ?? 0) - Number(prevA.runs ?? 0) : 0;
  const wicketDiff = prevA ? Number(nextA.wickets ?? 0) - Number(prevA.wickets ?? 0) : 0;
  const prevBalls = parseOversToBalls(prevA?.overs);
  const nextBalls = parseOversToBalls(nextA?.overs);
  if (runDiff < 0 || wicketDiff < 0) return null;
  if (prevBalls > 0 && nextBalls > 0 && nextBalls < prevBalls) return null;
  if (prevA && runDiff === 0 && wicketDiff === 0 && nextBalls === prevBalls) return null;

  const lb = next.latestBall;
  const comm = next.commentary?.[0];
  const prevCommId = prev.commentary?.[0]?.id;
  const isNewComm = Boolean(comm?.id && comm.id !== prevCommId);

  const lastBall = getLastOverBall(next);
  const prevLastBall = getLastOverBall(prev);
  const isNewOverBall = Boolean(
    lastBall &&
      (!prevLastBall ||
        lastBall.over !== prevLastBall.over ||
        lastBall.ballNum !== prevLastBall.ballNum ||
        (next.recentOvers?.length || 0) !== (prev.recentOvers?.length || 0) ||
        (next.recentOvers?.[next.recentOvers.length - 1]?.balls?.length || 0) !==
          (prev.recentOvers?.[prev.recentOvers.length - 1]?.balls?.length || 0))
  );

  const hasNewEvent = isNewComm || isNewOverBall || runDiff > 0 || wicketDiff > 0 || (prevA?.overs || '') !== (nextA.overs || '');
  if (!hasNewEvent) return null;

  const noBall = isNoBallDelivery(next);
  const wide = isWideDelivery(next);

  let kind = null;
  let badge = '';
  let title = '';

  if (wicketDiff > 0 || (isNewComm && comm?.isWicket) || (isNewOverBall && lb?.kind === 'wicket')) {
    kind = 'wicket';
    badge = 'W';
    title = 'Wicket!';
  } else if (noBall && (isNewComm || isNewOverBall || lb?.kind === 'noball')) {
    kind = 'noball';
    badge = String(lb?.label || 'NB').toUpperCase().slice(0, 4);
    title = runDiff >= 6 ? 'No ball + Six!' : runDiff === 5 ? 'No ball + Four!' : 'No ball!';
  } else if (
    (runDiff >= 6 && !wide && !noBall) ||
    (isNewComm && comm?.isSix) ||
    (isNewOverBall && lb?.kind === 'six')
  ) {
    kind = 'six';
    badge = '6';
    title = 'Six!';
  } else if (
    (runDiff === 4 && !wide && !noBall) ||
    (isNewComm && comm?.isFour) ||
    (isNewOverBall && lb?.kind === 'four')
  ) {
    kind = 'four';
    badge = '4';
    title = 'Four!';
  }

  if (!kind) return null;

  const scoreText = `${String(nextA.battingShort || '').toUpperCase()} ${nextA.runs}-${nextA.wickets}${
    nextA.overs ? ` (${nextA.overs})` : ''
  }`.trim();

  return {
    id: `${nextId}:${nextKey}:${Date.now()}`,
    key: `${nextId}:${nextKey}:${kind}`,
    matchId: nextId,
    kind,
    badge,
    title,
    subtitle: formatDeliverySnippet(next, title),
    matchLabel: getMatchShortLabel(next),
    scoreText,
    urgency: kind === 'wicket' ? 'assertive' : 'polite',
    createdAt: Date.now()
  };
}
