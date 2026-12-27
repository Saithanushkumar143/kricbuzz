import { config } from './config.js';

// --- Moderation Lexical Patterns ---
const ABUSIVE_PATTERNS = [
  /\bf+[\W_]*u+[\W_]*c+[\W_]*k+/i,
  /\bs+[\W_]*h+[\W_]*i+[\W_]*t+/i,
  /\bb+[\W_]*i+[\W_]*t+[\W_]*c+[\W_]*h+/i,
  /\ba+[\W_]*s+[\W_]*s+[\W_]*h+[\W_]*o+[\W_]*l+[\W_]*e+/i,
  /\bb+[\W_]*a+[\W_]*s+[\W_]*t+[\W_]*a+[\W_]*r+[\W_]*d+/i,
  /\bd+[\W_]*i+[\W_]*c+[\W_]*k+[\W_]*h?e?a?d?\b/i,
  /\bc+[\W_]*u+[\W_]*n+[\W_]*t+/i,
  /\bn+[\W_]*i+[\W_]*g+[\W_]*g+[\W_]*[ae]+r?\b/i,
  /\bf+[\W_]*a+[\W_]*g+[\W_]*g?o?t?\b/i,
  /\bretard(ed|s)?\b/i,
  /\bwhore(s)?\b/i,
  /\bslut(s)?\b/i,
  /\bidiot(s)?\b/i,
  /\bmoron(s)?\b/i,
  /\b(kill|murder|stab|shoot)\s+(yourself|you|him|her|them|the\s+umpire)\b/i,
  /\bkys\b/i,
  /\bgo\s+die\b/i,
  /\b(chutiya|madarchod|behenchod|bhosdike|harami|gaandu|gandu|randi|saala|kutte)\b/i,
  /\b(free\s+crypto|double\s+your\s+money|bit\.ly\/|tinyurl\.com\/|whatsapp\s+me\s+at)\b/i
];

function normalizeForModeration(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/[@$]/g, (m) => (m === '@' ? 'a' : 's'))
    .replace(/\*/g, '');
}

// --- Out-of-scope patterns for Ask the Match ---
const OUT_OF_SCOPE_PATTERNS = [
  /\bweather\b|\brain(ing)?\b|\bforecast\b|\btemperature\b|\bhumidity\b/i,
  /\bticket(s)?\s+(price|cost|buy|available)\b/i,
  /\bsalary\b|\bnet\s+worth\b|\bwife\b|\bgirlfriend\b|\bbirthday\b|\bage\s+of\b|\bpersonal\s+life\b|\bheight\b/i,
  /\bcareer\s+(runs|wickets|stats|average|centuries)\b|\bin\s+20[12]\d\b|\bworld\s+cup\s+history\b/i,
  /\bwho\s+will\s+win\b|\bguarantee\b|\bbetting\s+odds\b|\bfix(ed|ing)\b|\bdream11\b|\bfantasy\s+tip\b/i,
  /\bcapital\s+of\b|\brecipe\b|\bprime\s+minister\b|\bpresident\b|\bstock\s+price\b|\bbitcoin\b/i,
  /\btoss\s+coin\s+temperature\b|\bcommentator\s+name\b|\bumpires?\s+name\b|\battendance\b|\bcrowd\s+size\b/i
];

function detectActiveProvider() {
  if (config.aiProvider === 'mock' || config.aiProvider === 'grounded') return 'grounded';
  if (config.aiProvider === 'gemini' && config.geminiApiKey) return 'gemini';
  if (config.aiProvider === 'groq' && config.groqApiKey) return 'groq';
  if (config.aiProvider === 'openrouter' && config.openrouterApiKey) return 'openrouter';
  if (config.aiProvider === 'openai' && config.openaiApiKey) return 'openai';
  if (config.aiProvider === 'auto') {
    if (config.geminiApiKey) return 'gemini';
    if (config.groqApiKey) return 'groq';
    if (config.openrouterApiKey) return 'openrouter';
    if (config.openaiApiKey) return 'openai';
  }
  return 'grounded';
}

async function callLLM({ system, prompt, maxTokens = 160, temperature = 0.2, timeoutMs = 4500 }) {
  const provider = detectActiveProvider();
  if (provider === 'grounded') return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (provider === 'gemini') {
      const candidateModels = [
        ...new Set(
          [
            config.geminiModel,
            'gemini-3.5-flash-lite',
            'gemini-2.5-flash-lite',
            'gemini-flash-lite-latest',
            'gemini-3.8-flash'
          ].filter(Boolean)
        )
      ];
      for (const model of candidateModels) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.geminiApiKey}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { maxOutputTokens: maxTokens, temperature }
          })
        });
        if (res.status === 404 || res.status === 400) continue;
        if (!res.ok) return null;
        const data = await res.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const text = parts
          .filter((p) => !p.thought && typeof p.text === 'string')
          .map((p) => p.text)
          .join('')
          .trim();
        if (text) return { text, source: 'gemini' };
        continue;
      }
      return null;
    }

    const endpointMap = {
      groq: {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        key: config.groqApiKey,
        model: config.groqModel
      },
      openrouter: {
        url: 'https://openrouter.ai/api/v1/chat/completions',
        key: config.openrouterApiKey,
        model: config.openrouterModel
      },
      openai: {
        url: `${config.openaiBaseUrl}/chat/completions`,
        key: config.openaiApiKey,
        model: config.openaiModel
      }
    };

    const target = endpointMap[provider];
    if (!target) return null;

    const res = await fetch(target.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${target.key}`
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: target.model,
        max_tokens: maxTokens,
        temperature,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt }
        ]
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    return text ? { text, source: provider } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Extract all numeric tokens from facts object for post-generation hallucination detection
export function collectAllowedNumbers(obj, out = new Set()) {
  if (typeof obj === 'number' && Number.isFinite(obj)) {
    out.add(String(obj));
    out.add(String(Math.round(obj)));
    out.add(obj.toFixed(1));
    out.add(obj.toFixed(2));
    return out;
  }
  if (typeof obj === 'string') {
    const matches = obj.match(/\d+(?:\.\d+)?/g);
    if (matches) {
      for (const m of matches) {
        out.add(m);
        out.add(String(Number(m)));
      }
    }
    return out;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) collectAllowedNumbers(item, out);
    return out;
  }
  if (obj && typeof obj === 'object') {
    for (const val of Object.values(obj)) collectAllowedNumbers(val, out);
  }
  return out;
}

export function verifyAnswerNumbers(answer, facts) {
  const allowed = collectAllowedNumbers(facts);
  // Safe structural cricket constants
  ['0', '1', '2', '3', '4', '6'].forEach((n) => allowed.add(n));
  const tokens = String(answer || '').match(/\d+(?:\.\d+)?/g) || [];
  for (const tok of tokens) {
    const norm = String(Number(tok));
    if (!allowed.has(tok) && !allowed.has(norm)) {
      return { valid: false, invalidNumber: tok };
    }
  }
  return { valid: true, invalidNumber: null };
}

function buildGroundedCommentary(ball) {
  const { batter, bowler, runsBatter, runsTotal, extraType, isWicket, wicketType, fielder, scoreRuns, scoreWickets, oversDisplay } = ball;
  const variant = Math.abs(ball.seq || 0) % 3;

  if (isWicket) {
    if (wicketType === 'bowled') {
      const lines = [
        `Clean bowled! ${bowler} shatters the stumps to dismiss ${batter}. Score ${scoreRuns}/${scoreWickets}.`,
        `Timber! ${bowler} beats ${batter} cleanly and strikes! ${scoreRuns}/${scoreWickets} after ${oversDisplay}.`,
        `Huge moment — ${bowler} sends ${batter} packing, bowled! ${scoreRuns}/${scoreWickets}.`
      ];
      return lines[variant];
    }
    if (wicketType === 'caught') {
      return `Wicket! ${batter} finds ${fielder || 'the fielder'} off ${bowler}. Score moves to ${scoreRuns}/${scoreWickets} (${oversDisplay}).`;
    }
    if (wicketType === 'lbw') {
      return `Trapped in front! ${bowler} gets ${batter} LBW. ${scoreRuns}/${scoreWickets} after ${oversDisplay} overs.`;
    }
    if (wicketType === 'stumped') {
      return `Sharp glovework by ${fielder || 'the keeper'}! ${batter} is stumped off ${bowler} at ${scoreRuns}/${scoreWickets}.`;
    }
    return `Run out! Direct pressure removes ${batter} (${fielder || 'fielding unit'}). ${scoreRuns}/${scoreWickets} (${oversDisplay}).`;
  }

  if (extraType === 'wide') {
    return `${bowler} drifts wide to ${batter}, adding ${runsTotal} extra${runsTotal > 1 ? 's' : ''}. Score ${scoreRuns}/${scoreWickets}.`;
  }
  if (extraType === 'noball') {
    return `Overstepped! No ball by ${bowler} to ${batter} (${runsTotal} added). Free hit next at ${scoreRuns}/${scoreWickets}.`;
  }
  if (runsBatter === 6) {
    const lines = [
      `Launched! ${batter} sends ${bowler} high over the rope for six! ${scoreRuns}/${scoreWickets}.`,
      `Maximum! ${batter} connects cleanly off ${bowler} — 6 runs added, now ${scoreRuns}/${scoreWickets}.`,
      `Into the stands! ${batter} hammers ${bowler} for a towering six at ${oversDisplay} overs.`
    ];
    return lines[variant];
  }
  if (runsBatter === 4) {
    const lines = [
      `Cracking four! ${batter} threads the gap off ${bowler}. Score climbs to ${scoreRuns}/${scoreWickets}.`,
      `Timed beautifully by ${batter} for four off ${bowler}! ${scoreRuns}/${scoreWickets} (${oversDisplay}).`,
      `Races to the fence! Four runs for ${batter} against ${bowler}.`
    ];
    return lines[variant];
  }
  if (runsBatter === 0) {
    const lines = [
      `Dot ball! ${bowler} keeps ${batter} quiet at ${oversDisplay} overs.`,
      `Tight line from ${bowler}, no run for ${batter}. Still ${scoreRuns}/${scoreWickets}.`,
      `${batter} defends solidly off ${bowler}. Good pressure ball.`
    ];
    return lines[variant];
  }
  return `${batter} picks up ${runsBatter} run${runsBatter > 1 ? 's' : ''} off ${bowler}. Score ${scoreRuns}/${scoreWickets} (${oversDisplay}).`;
}

export function buildGroundedAnswer(question, facts) {
  const q = String(question || '').trim().toLowerCase();
  if (!q) {
    return {
      answer: 'Please ask a question about the current match — for example: "Who is the top scorer?" or "What is the current run rate?"',
      refused: false,
      citations: []
    };
  }

  // Strict refusal for out-of-scope / unknowable facts
  for (const pat of OUT_OF_SCOPE_PATTERNS) {
    if (pat.test(q)) {
      return {
        answer:
          "I can't answer that from the stored match data. I only have verified ball-by-ball records for this match (scores, batters, bowlers, overs, wickets, boundaries, extras, run rate, and match result).",
        refused: true,
        citations: ['scope_guardrail']
      };
    }
  }

  if (facts.allBatsmen.length === 0 && facts.activeScore.overs === '0.0') {
    return {
      answer: 'No deliveries have been bowled yet in this match cycle, so there are no player or scoring stats available yet.',
      refused: false,
      citations: ['match_empty']
    };
  }

  const s = facts.activeScore;

  // Player-specific lookup
  const matchedBatter = facts.allBatsmen.find((b) => {
    const parts = b.name.toLowerCase().split(' ');
    return q.includes(b.name.toLowerCase()) || (parts[1] && parts[1].length >= 4 && q.includes(parts[1]));
  });
  const matchedBowler = facts.allBowlers.find((bw) => {
    const parts = bw.name.toLowerCase().split(' ');
    return q.includes(bw.name.toLowerCase()) || (parts[1] && parts[1].length >= 4 && q.includes(parts[1]));
  });
  if (
    (matchedBatter || matchedBowler) &&
    !q.includes('top scorer') &&
    !q.includes('highest') &&
    !q.includes('most wickets') &&
    !q.includes('best bowler')
  ) {
    const chunks = [];
    if (matchedBatter) {
      chunks.push(
        `${matchedBatter.name} (${matchedBatter.team}, Innings ${matchedBatter.innings}) has scored ${matchedBatter.runs} run${matchedBatter.runs === 1 ? '' : 's'} off ${matchedBatter.balls} ball${matchedBatter.balls === 1 ? '' : 's'} (4s: ${matchedBatter.fours}, 6s: ${matchedBatter.sixes}, SR: ${matchedBatter.strikeRate}, ${matchedBatter.out ? matchedBatter.dismissal : 'not out'}).`
      );
    }
    if (matchedBowler) {
      chunks.push(
        `With the ball, ${matchedBowler.name} (${matchedBowler.team}, Innings ${matchedBowler.innings}) has figures of ${matchedBowler.wickets}/${matchedBowler.runs} in ${matchedBowler.overs} overs (economy ${matchedBowler.economy}, dots: ${matchedBowler.dots}).`
      );
    }
    return { answer: chunks.join(' '), refused: false, citations: ['player_stats'] };
  }

  // Top scorer / most runs
  if (q.match(/top\s*scor|highest\s*scor|most\s*runs|leading\s*scor|best\s*bat|orange\s*cap/)) {
    const top = facts.topScorers[0];
    if (!top) {
      return { answer: 'No batting figures are recorded yet.', refused: false, citations: ['batting_stats'] };
    }
    const runner = facts.topScorers[1];
    const extra = runner ? ` Next highest is ${runner.name} (${runner.team}) with ${runner.runs} off ${runner.balls}.` : '';
    return {
      answer: `${top.name} (${top.team}) is the top scorer with ${top.runs} run${top.runs === 1 ? '' : 's'} off ${top.balls} ball${top.balls === 1 ? '' : 's'} (${top.fours} four${top.fours === 1 ? '' : 's'}, ${top.sixes} six${top.sixes === 1 ? '' : 'es'}, strike rate ${top.strikeRate}, ${top.out ? top.dismissal : 'not out'}).${extra}`,
      refused: false,
      citations: ['topScorers[0]']
    };
  }

  // Most wickets / best bowler
  if (q.match(/most\s*wicket|top\s*wicket|best\s*bowl|leading\s*wicket|purple\s*cap|highest\s*wicket/)) {
    const top = facts.topWicketTakers[0];
    if (!top) {
      return { answer: 'No bowling figures are recorded yet.', refused: false, citations: ['bowling_stats'] };
    }
    if (top.wickets === 0) {
      return {
        answer: `No wickets have fallen yet in the stored match data. The most economical bowler so far is ${[...facts.allBowlers].sort((a, b) => a.economy - b.economy)[0].name} with economy ${[...facts.allBowlers].sort((a, b) => a.economy - b.economy)[0].economy}.`,
        refused: false,
        citations: ['topWicketTakers[0]']
      };
    }
    return {
      answer: `${top.name} (${top.team}) leads the wicket charts with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runs} runs in ${top.overs} overs (economy ${top.economy}).`,
      refused: false,
      citations: ['topWicketTakers[0]']
    };
  }

  // Sixes / fours / boundaries
  if (q.match(/\bsix(es)?\b|\bfour(s)?\b|\bboundar/)) {
    return {
      answer: `Across the match so far there have been ${facts.totals.boundaries} total boundaries: ${facts.totals.fours} fours and ${facts.totals.sixes} sixes. In the current innings (${s.short}), there are ${s.fours} fours and ${s.sixes} sixes.`,
      refused: false,
      citations: ['totals.fours', 'totals.sixes']
    };
  }

  // Extras
  if (q.match(/\bextra(s)?\b|\bwide(s)?\b|\bno[\s-]*ball/)) {
    return {
      answer: `There have been ${facts.totals.extras} total extras in the match so far (${s.extras} in the current innings by ${s.short}).`,
      refused: false,
      citations: ['totals.extras']
    };
  }

  // Target / required runs / chase
  if (q.match(/\btarget\b|\bneed(s|ed)?\b|\brequired\b|\bchase\b/)) {
    if (facts.target === null) {
      return {
        answer: `The target has not been set yet — ${s.team} are currently batting first on ${s.runs}/${s.wickets} in ${s.overs} overs.`,
        refused: false,
        citations: ['activeScore']
      };
    }
    if (facts.phase === 'completed') {
      return {
        answer: `The target was ${facts.target}. Final result: ${facts.resultText}.`,
        refused: false,
        citations: ['target', 'resultText']
      };
    }
    return {
      answer: `${s.team} need ${facts.requiredRuns} runs from ${facts.remainingBalls} balls to reach the target of ${facts.target} (required run rate ${facts.requiredRunRate}).`,
      refused: false,
      citations: ['target', 'requiredRuns', 'remainingBalls', 'requiredRunRate']
    };
  }

  // Run rate
  if (q.match(/run\s*rate|\bcrr\b|\brrr\b/)) {
    const rrrText =
      facts.requiredRunRate !== null ? ` Required run rate is ${facts.requiredRunRate} with ${facts.remainingBalls} balls remaining.` : '';
    return {
      answer: `${s.team} have a current run rate of ${s.runRate} (${s.runs}/${s.wickets} in ${s.overs} overs).${rrrText}`,
      refused: false,
      citations: ['activeScore.runRate']
    };
  }

  // Biggest / highest over
  if (q.match(/big(gest)?\s*over|expensive\s*over|most\s*runs\s*in\s*an\s*over|best\s*over/)) {
    const topOv = facts.biggestOvers[0];
    if (!topOv) return { answer: 'No overs have been recorded yet.', refused: false, citations: [] };
    return {
      answer: `The highest-scoring over so far is Over ${topOv.over} of Innings ${topOv.innings} (${topOv.bowler}), which went for ${topOv.runs} runs and ${topOv.wickets} wicket${topOv.wickets === 1 ? '' : 's'}.`,
      refused: false,
      citations: ['biggestOvers[0]']
    };
  }

  // Fall of wickets
  if (q.match(/fall\s*of\s*wicket|\bfow\b|when\s+did\s+wickets|how\s+many\s+wickets/)) {
    if (facts.fallOfWickets.length === 0) {
      return { answer: 'No wickets have fallen yet in this match cycle.', refused: false, citations: ['fallOfWickets'] };
    }
    const list = facts.fallOfWickets
      .slice(-5)
      .map((f) => `${f.wicketNumber}-${f.score} (${f.batter}, ${f.overs})`)
      .join(', ');
    return {
      answer: `${facts.totals.wickets} total wicket${facts.totals.wickets === 1 ? '' : 's'} have fallen. Recent fall of wickets: ${list}.`,
      refused: false,
      citations: ['fallOfWickets']
    };
  }

  // Who is batting / bowling right now
  if (q.match(/who\s+is\s+(bat|on\s+strike|at\s+the\s+crease)|current\s+batter|on\s+the\s+crease/)) {
    if (!facts.striker) return { answer: 'No active batters on the crease right now.', refused: false, citations: [] };
    const ns = facts.nonStriker
      ? ` and ${facts.nonStriker.name} (${facts.nonStriker.runs} off ${facts.nonStriker.balls})`
      : '';
    return {
      answer: `Currently batting for ${s.team}: ${facts.striker.name} on strike (${facts.striker.runs} off ${facts.striker.balls}, SR ${facts.striker.strikeRate})${ns}.`,
      refused: false,
      citations: ['striker', 'nonStriker']
    };
  }

  if (q.match(/who\s+is\s+bowl|current\s+bowler/)) {
    if (!facts.currentBowler) return { answer: 'No active bowler recorded yet.', refused: false, citations: [] };
    const bw = facts.currentBowler;
    return {
      answer: `Current bowler: ${bw.name} (${bw.wickets}/${bw.runs} in ${bw.overs} overs, economy ${bw.economy}).`,
      refused: false,
      citations: ['currentBowler']
    };
  }

  // Last ball
  if (q.match(/last\s+ball|previous\s+ball|latest\s+ball|what\s+just\s+happened/)) {
    if (!facts.lastBall) return { answer: 'No balls bowled yet.', refused: false, citations: [] };
    return {
      answer: `Latest delivery (Ball #${facts.lastBall.seq}, Over ${facts.lastBall.over}): ${facts.lastBall.description}`,
      refused: false,
      citations: ['lastBall']
    };
  }

  // Score / match status / result / summary
  if (q.match(/\bscore\b|\bstatus\b|\bsummary\b|\bresult\b|\bwho\s+won\b|\bwinning\b|\bmatch\b|\bovers?\b/)) {
    const innText = facts.inningsSummary
      .map((i) => `${i.team}: ${i.runs}/${i.wickets} (${i.overs} ov, RR ${i.runRate})`)
      .join(' | ');
    const statusText = facts.resultText
      ? ` Result: ${facts.resultText}.`
      : facts.target !== null
      ? ` Target: ${facts.target} (need ${facts.requiredRuns} off ${facts.remainingBalls} balls).`
      : '';
    const top = facts.topScorers[0];
    const topText = top ? ` Top scorer: ${top.name} (${top.runs} off ${top.balls}).` : '';
    return {
      answer: `${innText}.${statusText}${topText}`,
      refused: false,
      citations: ['inningsSummary', 'topScorers[0]']
    };
  }

  // Unknown question fallback — honest refusal rather than guessing
  return {
    answer:
      "I can't verify that from the stored match data. Try asking about the score, run rate, top scorer, top wicket-taker, boundaries (4s/6s), extras, target, fall of wickets, current batters/bowler, or a specific player in this match.",
    refused: true,
    citations: ['insufficient_data']
  };
}

export function buildGroundedInningsSummary(inningsData) {
  const topBat = [...inningsData.batsmen].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowl = [...inningsData.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const bigOver = [...inningsData.overSummaries].sort((a, b) => b.runs - a.runs)[0];

  const highlights = [];
  if (topBat) {
    highlights.push(
      `Top knock: ${topBat.name} scored ${topBat.runs} off ${topBat.balls} balls (${topBat.fours} fours, ${topBat.sixes} sixes, SR ${topBat.strikeRate}).`
    );
  } else {
    highlights.push(`${inningsData.battingTeam} finished at ${inningsData.runs}/${inningsData.wickets} in ${inningsData.overs} overs.`);
  }

  if (topBowl && topBowl.wickets > 0) {
    highlights.push(
      `Bowling standout: ${topBowl.name} claimed ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs (economy ${topBowl.economy}).`
    );
  } else if (topBowl) {
    highlights.push(
      `Tightest spell: ${topBowl.name} bowled ${topBowl.overs} overs for ${topBowl.runs} runs (economy ${topBowl.economy}).`
    );
  } else {
    highlights.push(`Total extras conceded: ${inningsData.extras.total}.`);
  }

  if (bigOver) {
    highlights.push(
      `Key over: Over ${bigOver.over} (${bigOver.bowler}) produced ${bigOver.runs} runs and ${bigOver.wickets} wicket${bigOver.wickets === 1 ? '' : 's'}.`
    );
  } else {
    highlights.push(`Boundary count: ${inningsData.fours} fours and ${inningsData.sixes} sixes.`);
  }

  const scoreLine = `${inningsData.runs}/${inningsData.wickets} (${inningsData.overs} ov, RR ${inningsData.runRate})`;
  const summary = `${inningsData.battingTeam} posted ${scoreLine} with ${inningsData.fours} fours and ${inningsData.sixes} sixes.`;

  return { scoreLine, highlights: highlights.slice(0, 3), summary, source: 'grounded' };
}

export function createAIService() {
  return {
    getProviderName() {
      return detectActiveProvider();
    },

    async generateBallCommentary(ball) {
      const fallback = buildGroundedCommentary(ball);
      const provider = detectActiveProvider();
      if (provider === 'grounded') {
        return { commentary: fallback, source: 'grounded' };
      }

      const ballFacts = {
        batter: ball.batter,
        bowler: ball.bowler,
        runsBatter: ball.runsBatter,
        runsExtras: ball.runsExtras,
        runsTotal: ball.runsTotal,
        extraType: ball.extraType,
        isWicket: ball.isWicket,
        wicketType: ball.wicketType,
        fielder: ball.fielder,
        score: `${ball.scoreRuns}/${ball.scoreWickets}`,
        overs: ball.oversDisplay
      };

      const res = await callLLM({
        system:
          'You are a crisp cricket commentator. Write EXACTLY one energetic sentence under 24 words strictly describing this single delivery JSON. NEVER invent stats, career numbers, crowd size, weather, or player history.',
        prompt: `Delivery facts JSON:\n${JSON.stringify(ballFacts)}`,
        maxTokens: 60,
        temperature: 0.4,
        timeoutMs: 3500
      });

      if (!res) return { commentary: fallback, source: 'grounded' };
      const check = verifyAnswerNumbers(res.text, ballFacts);
      if (!check.valid) return { commentary: fallback, source: 'grounded' };

      const oneLine = res.text.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
      return { commentary: oneLine || fallback, source: res.source };
    },

    async moderateChat(text) {
      const raw = String(text || '').trim();
      if (!raw) return { allowed: false, reason: 'Message cannot be empty.', source: 'validator' };
      if (raw.length > 300) {
        return { allowed: false, reason: 'Message exceeds 300 character limit.', source: 'validator' };
      }

      const normalized = normalizeForModeration(raw);
      for (const pattern of ABUSIVE_PATTERNS) {
        if (pattern.test(raw) || pattern.test(normalized)) {
          return {
            allowed: false,
            reason: 'Message violates community guidelines (abusive, hateful, or spam content).',
            source: 'moderation_filter'
          };
        }
      }

      const provider = detectActiveProvider();
      if (provider !== 'grounded') {
        const res = await callLLM({
          system:
            'You are a strict live-sports chat moderator. Reply ONLY with compact JSON: {"abusive": true|false, "reason": "short reason"}. Flag profanity, slurs, harassment, threats, hate speech, or scams. Allow normal cricket banter like "bumrah is fire", "what a shot", "bad over".',
          prompt: `Message: ${JSON.stringify(raw)}`,
          maxTokens: 60,
          temperature: 0,
          timeoutMs: 2500
        });
        if (res?.text) {
          try {
            const match = res.text.match(/\{[\s\S]*\}/);
            if (match) {
              const parsed = JSON.parse(match[0]);
              if (parsed.abusive === true) {
                return {
                  allowed: false,
                  reason: parsed.reason || 'Blocked by AI moderation.',
                  source: res.source
                };
              }
            }
          } catch {
            // Keep safe pass if LLM JSON malformed
          }
        }
      }

      return { allowed: true, reason: null, source: provider === 'grounded' ? 'moderation_filter' : provider };
    },

    async askMatch(question, facts) {
      const q = String(question || '').trim();
      if (!q) {
        return {
          answer: 'Ask any question about the live match — e.g., "Who is the top scorer?"',
          refused: false,
          source: 'grounded',
          citations: []
        };
      }

      // Always run out-of-scope guardrail first before sending to LLM
      for (const pat of OUT_OF_SCOPE_PATTERNS) {
        if (pat.test(q)) {
          const guarded = buildGroundedAnswer(q, facts);
          return { ...guarded, source: 'guardrail' };
        }
      }

      const provider = detectActiveProvider();
      if (provider !== 'grounded') {
        const res = await callLLM({
          system:
            'You are Krikbuzz AI, a strictly grounded cricket match analyst. Answer the user question using ONLY the verified JSON match facts provided. Rules: (1) NEVER invent, guess, or calculate unsupported stats. (2) Every number you write MUST appear in the JSON. (3) If the JSON cannot answer the question, reply: "I cannot answer that from the stored match data." (4) Keep answer concise (1-3 sentences).',
          prompt: `Verified Match Facts JSON:\n${JSON.stringify(facts)}\n\nQuestion: ${q}`,
          maxTokens: 160,
          temperature: 0.1,
          timeoutMs: 5000
        });

        if (res?.text) {
          const check = verifyAnswerNumbers(res.text, facts);
          if (check.valid) {
            const refused = /cannot answer|not in the stored|don't have that/i.test(res.text);
            return {
              answer: res.text.trim(),
              refused,
              source: res.source,
              citations: ['verified_match_facts']
            };
          }
          // Hallucinated number caught by post-generation verifier — fall back to deterministic answer!
        }
      }

      const grounded = buildGroundedAnswer(q, facts);
      return { ...grounded, source: 'grounded' };
    },

    async generateRealBallCommentary(ball, context = {}) {
      const fallbackText =
        String(ball?.text || '').trim() ||
        `${ball?.bowler || 'Bowler'} to ${ball?.batsman || 'Batter'}, ${ball?.outcome || ball?.event || 'play'}.`;

      const provider = detectActiveProvider();
      if (provider === 'grounded') {
        return { text: fallbackText, source: 'grounded' };
      }

      const compact = {
        match: context.matchTitle || '',
        team: context.battingShort || '',
        score: context.scoreLine || '',
        overs: ball?.oversActual || context.overs || '',
        bowler: ball?.bowler || '',
        batsman: ball?.batsman || '',
        outcome: ball?.event || ball?.label || '',
        runs: Number(ball?.runs || 0),
        isWicket: Boolean(ball?.isWicket),
        rawText: fallbackText
      };

      const res = await callLLM({
        system:
          'You are a crisp live cricket TV commentator. Rewrite the delivery event into one vivid 8-18 word commentary line using ONLY the names, score, overs, and outcome in the JSON. Never invent stats or numbers.',
        prompt: JSON.stringify(compact),
        maxTokens: 96,
        temperature: 0.3,
        timeoutMs: 3500
      });

      if (res?.text && verifyAnswerNumbers(res.text, compact).valid) {
        return { text: res.text.trim(), source: res.source };
      }
      return { text: fallbackText, source: 'grounded' };
    },

    async askRealMatch(question, detail, fallbackFn) {
      const q = String(question || '').trim();
      if (!q) {
        return {
          answer: 'Ask any question about the live match — e.g., "Who is the top scorer?"',
          refused: false,
          source: 'grounded',
          citations: []
        };
      }

      for (const pat of OUT_OF_SCOPE_PATTERNS) {
        if (pat.test(q)) {
          const guarded = typeof fallbackFn === 'function' ? fallbackFn(q, detail) : { answer: 'I cannot answer that from the live match data.', refused: true };
          return { ...guarded, source: 'guardrail' };
        }
      }

      const active = detail?.activeInnings || null;
      const facts = {
        title: detail?.title || '',
        status: detail?.status || '',
        statusText: detail?.statusText || '',
        venue: detail?.matchInfo?.venue || '',
        toss: detail?.matchInfo?.toss || '',
        team1: detail?.team1 ? { name: detail.team1.name, short: detail.team1.short, score: detail.team1.score } : null,
        team2: detail?.team2 ? { name: detail.team2.name, short: detail.team2.short, score: detail.team2.score } : null,
        activeInnings: active
          ? {
              battingTeam: active.battingTeam,
              battingShort: active.battingShort,
              runs: active.runs,
              wickets: active.wickets,
              overs: active.overs,
              runRate: active.runRate,
              target: active.target,
              requiredRunRate: active.requiredRunRate,
              remainingBalls: active.remainingBalls,
              striker: active.striker,
              nonStriker: active.nonStriker,
              currentBowler: active.currentBowler
            }
          : null,
        innings: (detail?.innings || []).map((inn) => ({
          battingTeam: inn.battingTeam,
          runs: inn.runs,
          wickets: inn.wickets,
          overs: inn.overs,
          runRate: inn.runRate,
          topBatters: (inn.batsmen || []).slice(0, 5),
          topBowlers: (inn.bowlers || []).slice(0, 4)
        })),
        recentCommentary: (detail?.commentary || []).slice(0, 6).map((c) => ({
          overs: c.oversActual,
          event: c.event,
          text: c.text
        })),
        prediction: detail?.prediction?.available
          ? {
              team1: detail.prediction.team1Name,
              team1Pct: detail.prediction.team1Pct,
              team2: detail.prediction.team2Name,
              team2Pct: detail.prediction.team2Pct,
              drawPct: detail.prediction.drawPct,
              source: detail.prediction.source
            }
          : null
      };

      const provider = detectActiveProvider();
      if (provider !== 'grounded') {
        const res = await callLLM({
          system:
            'You are Krikbuzz Live Analyst. Answer the user question using ONLY the verified live match JSON provided. Rules: (1) NEVER invent, extrapolate, or guess any stat or number. (2) Every number in your answer MUST appear in the JSON. (3) If the JSON does not contain the answer, reply: "I cannot answer that from the live match data." (4) Keep it concise (1-3 sentences).',
          prompt: `Live Match JSON:\n${JSON.stringify(facts)}\n\nQuestion: ${q}`,
          maxTokens: 180,
          temperature: 0.1,
          timeoutMs: 4500
        });

        if (res?.text && verifyAnswerNumbers(res.text, facts).valid) {
          const refused = /cannot answer|not in the live|don't have that/i.test(res.text);
          return {
            answer: res.text.trim(),
            refused,
            source: res.source,
            citations: ['live_match_feed']
          };
        }
      }

      const fallback = typeof fallbackFn === 'function'
        ? fallbackFn(q, detail)
        : { answer: 'I cannot answer that from the live match data.', refused: true, citations: [] };
      return { ...fallback, source: fallback.source || 'grounded' };
    },

    async generateInningsSummary(inningsData) {
      const fallback = buildGroundedInningsSummary(inningsData);
      const provider = detectActiveProvider();
      if (provider === 'grounded') return fallback;

      const compactFacts = {
        team: inningsData.battingTeam,
        runs: inningsData.runs,
        wickets: inningsData.wickets,
        overs: inningsData.overs,
        runRate: inningsData.runRate,
        fours: inningsData.fours,
        sixes: inningsData.sixes,
        extras: inningsData.extras.total,
        topBatters: [...inningsData.batsmen]
          .sort((a, b) => b.runs - a.runs)
          .slice(0, 3)
          .map((b) => ({ name: b.name, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, sr: b.strikeRate })),
        topBowlers: [...inningsData.bowlers]
          .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)
          .slice(0, 3)
          .map((bw) => ({ name: bw.name, wickets: bw.wickets, runs: bw.runs, overs: bw.overs, econ: bw.economy })),
        biggestOver: [...inningsData.overSummaries]
          .sort((a, b) => b.runs - a.runs)
          .slice(0, 1)
          .map((ov) => ({ over: ov.over, bowler: ov.bowler, runs: ov.runs, wickets: ov.wickets }))
      };

      const res = await callLLM({
        system:
          'Summarize this cricket innings strictly from the JSON. Return ONLY JSON: {"summary": "1 sentence", "highlights": ["highlight 1", "highlight 2", "highlight 3"]}. Never invent numbers.',
        prompt: JSON.stringify(compactFacts),
        maxTokens: 200,
        temperature: 0.2,
        timeoutMs: 4500
      });

      if (res?.text) {
        try {
          const match = res.text.match(/\{[\s\S]*\}/);
          if (match) {
            const parsed = JSON.parse(match[0]);
            const combined = `${parsed.summary || ''} ${(parsed.highlights || []).join(' ')}`;
            if (Array.isArray(parsed.highlights) && parsed.highlights.length === 3 && verifyAnswerNumbers(combined, compactFacts).valid) {
              return {
                scoreLine: fallback.scoreLine,
                summary: parsed.summary || fallback.summary,
                highlights: parsed.highlights,
                source: res.source
              };
            }
          }
        } catch {
          // Fall back to grounded summary
        }
      }
      return fallback;
    }
  };
}
