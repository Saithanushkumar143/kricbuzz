import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import postcss from 'postcss';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CLIENT_SRC = path.join(ROOT_DIR, 'client', 'src');
const CLIENT_PUBLIC = path.join(ROOT_DIR, 'client', 'public');
const INDEX_CSS_PATH = path.join(CLIENT_SRC, 'index.css');

let bundleSeq = 0;

const resolveBarePlugin = {
  name: 'resolve-bare-node-modules',
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^(react|react-dom|lucide-react)(\/.*)?$/ }, (args) => ({
      path: import.meta.resolve(args.path),
      external: true
    }));
  }
};

async function loadClientModule(relPath, appendCode = '') {
  const absPath = path.join(ROOT_DIR, relPath);
  const outFile = path.join(os.tmpdir(), `krikbuzz-dom-test-${process.pid}-${Date.now()}-${++bundleSeq}.mjs`);

  const commonOpts = {
    bundle: true,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    define: { 'import.meta.env': '{}' },
    plugins: [resolveBarePlugin],
    outfile: outFile
  };

  try {
    if (appendCode) {
      await build({
        ...commonOpts,
        stdin: {
          contents: `${fs.readFileSync(absPath, 'utf8')}\n${appendCode}`,
          resolveDir: path.dirname(absPath),
          loader: absPath.endsWith('.jsx') ? 'jsx' : 'js'
        }
      });
    } else {
      await build({
        ...commonOpts,
        entryPoints: [absPath]
      });
    }
    return await import(pathToFileURL(outFile).href);
  } finally {
    fs.rmSync(outFile, { force: true });
  }
}

function collectBaseDecls(cssRoot, targetSelector) {
  const decls = {};
  cssRoot.walkRules((rule) => {
    if (rule.parent?.type !== 'root') return;
    if (!rule.selectors?.some((sel) => sel.trim() === targetSelector)) return;
    rule.walkDecls((decl) => {
      decls[decl.prop.toLowerCase()] = decl.value.trim();
    });
  });
  return decls;
}

function isWhiteColor(value) {
  const v = String(value || '').trim().toLowerCase().replace(/\s+/g, '');
  return (
    v === '#fff' ||
    v === '#ffffff' ||
    v === 'white' ||
    v === 'rgb(255,255,255)' ||
    v === 'rgba(255,255,255,1)'
  );
}

function assertNoLegacyLogoStyles(html, context) {
  assert.doesNotMatch(html, /#ffffff\b|#fff\b/i, `${context}: must not render white background (#fff/#ffffff)`);
  assert.doesNotMatch(html, /border-radius\s*:\s*8px(?:\s*[;"'}]|$)/i, `${context}: must not render rectangular border-radius: 8px`);
  assert.doesNotMatch(html, /padding\s*:\s*2px(?:\s*[;"'}]|$)/i, `${context}: must not render padding: 2px`);
  assert.doesNotMatch(html, /object-fit\s*:\s*contain(?:\s*[;"'}]|$)/i, `${context}: must not render object-fit: contain`);
}

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

describe('CSS contract for circular edge-to-edge logo framing', () => {
  const cssText = fs.readFileSync(INDEX_CSS_PATH, 'utf8');
  const cssRoot = postcss.parse(cssText, { from: INDEX_CSS_PATH });

  it('defines circular overflow-hidden framing on logo frames and fallback avatars', () => {
    for (const sel of ['.team-logo-frame', '.series-logo-frame', '.series-avatar', '.mc-flag']) {
      const decls = collectBaseDecls(cssRoot, sel);
      assert.equal(decls['border-radius'], '50%', `${sel} must set border-radius: 50%`);
      assert.equal(decls.overflow, 'hidden', `${sel} must set overflow: hidden`);
    }
  });

  it('enforces zero padding, isolation, and opaque non-white background on logo frames', () => {
    const rootVars = collectBaseDecls(cssRoot, ':root');
    const lightVars = collectBaseDecls(cssRoot, '[data-theme="light"]');
    assert.ok(rootVars['--bg-strip'] && !isWhiteColor(rootVars['--bg-strip']), ':root --bg-strip must be non-white');
    assert.ok(lightVars['--bg-strip'] && !isWhiteColor(lightVars['--bg-strip']), 'light --bg-strip must be non-white');

    for (const sel of ['.team-logo-frame', '.series-logo-frame']) {
      const decls = collectBaseDecls(cssRoot, sel);
      assert.ok(decls.padding === '0' || decls.padding === '0px', `${sel} must set padding: 0`);
      assert.equal(decls.isolation, 'isolate', `${sel} must set isolation: isolate`);
      const bg = decls.background || decls['background-color'] || '';
      assert.ok(bg.length > 0, `${sel} must define a background`);
      assert.ok(!isWhiteColor(bg), `${sel} background must not be white (got "${bg}")`);
      assert.match(bg, /var\(--bg-strip\)/, `${sel} should use var(--bg-strip)`);
    }
  });

  it('enforces edge-to-edge object-fit: cover and source-aware scale rules on logo images', () => {
    for (const sel of ['.team-logo-img', '.series-logo-img']) {
      const decls = collectBaseDecls(cssRoot, sel);
      assert.equal(decls.width, '100%', `${sel} must set width: 100%`);
      assert.equal(decls.height, '100%', `${sel} must set height: 100%`);
      assert.equal(decls['border-radius'], 'inherit', `${sel} must set border-radius: inherit`);
      assert.equal(decls['object-fit'], 'cover', `${sel} must set object-fit: cover`);
    }

    for (const base of ['.team-logo-img', '.series-logo-img']) {
      for (const mod of ['.is-flag', '.is-crest', '.is-default']) {
        const sel = `${base}${mod}`;
        const decls = collectBaseDecls(cssRoot, sel);
        assert.match(decls.transform || '', /^scale\(/i, `${sel} must define transform: scale(...)`);
      }
    }
  });

  it('prevents long team names from squeezing the hero scoreboard logo', () => {
    const decls = collectBaseDecls(cssRoot, '.crex-score-side > div');
    assert.ok(decls['min-width'] === '0' || decls['min-width'] === '0px', '.crex-score-side > div must set min-width: 0');
  });
});

describe('JSX render & usage-site contract', () => {
  const ESPN_LOGO = 'https://a.espncdn.com/combiner/i?img=/i/leaguelogos/cricket/8057.png';
  const HSCICDN_IND = 'https://img1.hscicdn.com/image/upload/f_auto,t_ds_square_w_160,q_80/lsci/db/PICTURES/CMS/381800/381895.png';
  const FLAGCDN_SL = 'https://flagcdn.com/w160/lk.png';
  const GENERIC_LOGO = 'https://example.com/custom-crest.png';

  it('renders TeamLogo with circular frame, scale class, accessibility alt, and clean fallback', async () => {
    const { default: TeamLogo } = await loadClientModule('client/src/components/TeamLogo.jsx');

    const cases = [
      { label: 'espn crest', props: { logoUrl: ESPN_LOGO, name: 'India', short: 'IND' }, expectedClass: 'is-crest', expectedAlt: 'India' },
      { label: 'hscicdn via map', props: { name: 'Australia', short: 'AUS' }, expectedClass: 'is-crest', expectedAlt: 'Australia' },
      { label: 'flagcdn via map', props: { name: 'Sri Lanka', short: 'SL' }, expectedClass: 'is-flag', expectedAlt: 'Sri Lanka' },
      { label: 'flagcdn direct', props: { logoUrl: FLAGCDN_SL, name: 'Sri Lanka', short: 'SL' }, expectedClass: 'is-flag', expectedAlt: 'Sri Lanka' },
      { label: 'default remote', props: { logoUrl: GENERIC_LOGO, name: 'Custom XI', short: 'CXI' }, expectedClass: 'is-default', expectedAlt: 'Custom XI' }
    ];

    for (const c of cases) {
      const html = renderToStaticMarkup(React.createElement(TeamLogo, c.props));
      assert.match(html, /class="[^"]*\bteam-logo-frame\b/, `${c.label}: missing .team-logo-frame`);
      assert.match(html, new RegExp(`class="[^"]*\\bteam-logo-img\\b[^"]*\\b${c.expectedClass}\\b`), `${c.label}: missing .team-logo-img.${c.expectedClass}`);
      assert.match(html, new RegExp(`alt="${c.expectedAlt}"`), `${c.label}: missing alt attribute`);
      assertNoLegacyLogoStyles(html, `TeamLogo (${c.label})`);
    }

    const fallbackHtml = renderToStaticMarkup(React.createElement(TeamLogo, { name: 'Desert Vipers', short: 'DV' }));
    assert.match(fallbackHtml, /class="[^"]*\bmc-flag\b[^"]*\bflag-DEFAULT\b/);
    assert.match(fallbackHtml, /aria-label="Desert Vipers"/);
    assert.match(fallbackHtml, />DV</);
    assert.doesNotMatch(fallbackHtml, /<img\b/i);
    assertNoLegacyLogoStyles(fallbackHtml, 'TeamLogo (fallback)');
  });

  it('renders SeriesLogo across logoUrl, bilateral pair, single fallback, and text avatar', async () => {
    const { default: SeriesLogo } = await loadClientModule('client/src/components/SeriesLogo.jsx');

    const primaryHtml = renderToStaticMarkup(
      React.createElement(SeriesLogo, { logoUrl: ESPN_LOGO, name: 'Indian Premier League', short: 'IPL', size: 32 })
    );
    assert.match(primaryHtml, /class="[^"]*\bseries-logo-frame\b/);
    assert.match(primaryHtml, /aria-hidden="true"/);
    assert.match(primaryHtml, /class="[^"]*\bseries-logo-img\b[^"]*\bis-crest\b/);
    assert.match(primaryHtml, /alt=""/);
    assertNoLegacyLogoStyles(primaryHtml, 'SeriesLogo (logoUrl)');

    const bilateralHtml = renderToStaticMarkup(
      React.createElement(SeriesLogo, {
        logoUrl: '',
        fallbackLogos: [HSCICDN_IND, FLAGCDN_SL],
        name: 'India tour of Sri Lanka',
        short: 'INSL',
        size: 32
      })
    );
    assert.equal((bilateralHtml.match(/\bteam-logo-frame\b/g) || []).length, 2, 'bilateral SeriesLogo must render 2 TeamLogo circles');
    assert.match(bilateralHtml, /\bis-crest\b/);
    assert.match(bilateralHtml, /\bis-flag\b/);
    assertNoLegacyLogoStyles(bilateralHtml, 'SeriesLogo (bilateral)');

    const singleFallbackHtml = renderToStaticMarkup(
      React.createElement(SeriesLogo, {
        logoUrl: '',
        fallbackLogos: [FLAGCDN_SL],
        name: 'Asia Cup',
        short: 'AC',
        size: 30
      })
    );
    assert.match(singleFallbackHtml, /class="[^"]*\bseries-logo-frame\b/);
    assert.match(singleFallbackHtml, /class="[^"]*\bseries-logo-img\b[^"]*\bis-flag\b/);
    assert.match(singleFallbackHtml, /alt=""/);
    assertNoLegacyLogoStyles(singleFallbackHtml, 'SeriesLogo (single fallback)');

    const avatarHtml = renderToStaticMarkup(
      React.createElement(SeriesLogo, {
        logoUrl: '',
        fallbackLogos: [],
        name: 'Ranji Trophy',
        short: 'RAN',
        variant: 'dom',
        size: 30
      })
    );
    assert.match(avatarHtml, /class="[^"]*\bseries-avatar\b[^"]*\bdom\b/);
    assert.match(avatarHtml, />RAN</);
    assert.doesNotMatch(avatarHtml, /<img\b/i);
    assertNoLegacyLogoStyles(avatarHtml, 'SeriesLogo (text fallback)');

    const wsLogoAvatarHtml = renderToStaticMarkup(
      React.createElement(SeriesLogo, {
        logoUrl: '   ',
        fallbackLogos: [],
        name: 'Ranji Trophy',
        short: 'RAN',
        size: 30
      })
    );
    assert.match(wsLogoAvatarHtml, /class="[^"]*\bseries-avatar\b/);
    assert.doesNotMatch(wsLogoAvatarHtml, /<img\b/i);

    const wsLogoFallbackHtml = renderToStaticMarkup(
      React.createElement(SeriesLogo, {
        logoUrl: '   ',
        fallbackLogos: [FLAGCDN_SL],
        name: 'Asia Cup',
        short: 'AC',
        size: 30
      })
    );
    assert.equal((wsLogoFallbackHtml.match(/\bseries-logo-frame\b/g) || []).length, 1);
    assert.ok(wsLogoFallbackHtml.includes(FLAGCDN_SL));

    const wsPairHtml = renderToStaticMarkup(
      React.createElement(SeriesLogo, {
        logoUrl: '',
        fallbackLogos: [FLAGCDN_SL, '   '],
        name: 'India vs Sri Lanka',
        short: 'INSL',
        size: 32
      })
    );
    assert.equal((wsPairHtml.match(/\bseries-logo-frame\b/g) || []).length, 1);
    assert.equal((wsPairHtml.match(/\bteam-logo-frame\b/g) || []).length, 0);

    const dupPairHtml = renderToStaticMarkup(
      React.createElement(SeriesLogo, {
        logoUrl: '',
        fallbackLogos: [HSCICDN_IND, HSCICDN_IND],
        name: 'India vs Sri Lanka',
        short: 'INSL',
        size: 32
      })
    );
    assert.equal((dupPairHtml.match(/\bseries-logo-frame\b/g) || []).length, 1);
    assert.equal((dupPairHtml.match(/\bteam-logo-frame\b/g) || []).length, 0);

    const nonBilateralHtml = renderToStaticMarkup(
      React.createElement(SeriesLogo, {
        logoUrl: '',
        fallbackLogos: [HSCICDN_IND, FLAGCDN_SL],
        name: 'IPL 2026',
        short: 'IPL',
        size: 32
      })
    );
    assert.equal((nonBilateralHtml.match(/\bseries-logo-frame\b/g) || []).length, 1);
    assert.equal((nonBilateralHtml.match(/\bteam-logo-frame\b/g) || []).length, 0);
  });

  it('renders SeriesView resolving teamInfo even when seriesFallbackLogos is []', async () => {
    const { default: SeriesView } = await loadClientModule('client/src/components/SeriesView.jsx');
    const worldData = {
      matches: [
        {
          id: 'm1',
          series: 'India tour of Sri Lanka',
          seriesAbbr: 'INSL',
          seriesLogoUrl: '',
          seriesFallbackLogos: [],
          title: 'India 185/4 * v Sri Lanka',
          status: 'India chose to bat',
          state: 'live',
          format: 'T20I',
          matchLabel: '1st T20I',
          teamInfo: [
            { name: 'India', short: 'IND', logoUrl: HSCICDN_IND, score: '185-4', overs: '18.2', isBatting: true },
            { name: 'Sri Lanka', short: 'SL', logoUrl: '', score: '', isBatting: false }
          ]
        },
        {
          id: 'm2',
          series: 'Big Bash League',
          seriesAbbr: 'BBL',
          seriesLogoUrl: ESPN_LOGO,
          seriesFallbackLogos: [],
          title: 'Sydney Sixers 162/5 v Perth Scorchers',
          status: 'Innings break',
          state: 'live',
          format: 'T20',
          matchLabel: 'Match 12',
          teamInfo: [
            { name: 'Sydney Sixers', short: 'SS', logoUrl: 'https://a.espncdn.com/i/teamlogos/cricket/500/ss.png', score: '162-5' },
            { name: 'Perth Scorchers', short: 'PS', logoUrl: '' }
          ]
        }
      ]
    };

    const html = renderToStaticMarkup(
      React.createElement(SeriesView, { worldData, searchQuery: '', onSelectRealMatch: () => {} })
    );
    assert.match(html, /\bseries-logo-frame\b/);
    assert.match(html, /\bteam-logo-frame\b/);
    assert.match(html, /\bis-crest\b/);
    assert.match(html, /\bis-flag\b/);
    assert.ok(html.includes('https://flagcdn.com/w160/lk.png'), 'SeriesView must resolve Sri Lanka flagcdn URL from teamInfo despite seriesFallbackLogos: []');
    assert.ok(html.includes('a.espncdn.com'), 'SeriesView must render a.espncdn.com URL');
    assert.ok(html.includes('img1.hscicdn.com'), 'SeriesView must render img1.hscicdn.com URL');
    assert.match(html, /alt="India"/);
    assert.match(html, /alt="Sri Lanka"/);
    assertNoLegacyLogoStyles(html, 'SeriesView');

    const edgeHtml = renderToStaticMarkup(
      React.createElement(SeriesView, {
        worldData: {
          matches: [
            {
              id: 'se1',
              series: 'Missing TeamInfo Cup',
              seriesLogoUrl: '',
              seriesFallbackLogos: [],
              title: 'Alpha XI 100/2 v Beta XI',
              status: 'Live',
              state: 'live',
              format: 'T20'
            },
            {
              id: 'se2',
              series: 'India vs Sri Lanka Partial',
              seriesLogoUrl: '',
              seriesFallbackLogos: [],
              title: 'Unknown XI 90/1 v Sri Lanka',
              status: 'Live',
              state: 'live',
              format: 'T20I',
              teamInfo: [{ name: 'Unknown XI', short: 'UNK' }, { name: 'Sri Lanka', short: 'SL', logoUrl: '' }]
            },
            {
              id: 'se3',
              series: 'India vs India A',
              seriesLogoUrl: '',
              seriesFallbackLogos: [],
              title: 'India 150/3 v India A',
              status: 'Live',
              state: 'live',
              format: 'T20',
              teamInfo: [
                { name: 'India', short: 'IND', logoUrl: HSCICDN_IND },
                { name: 'India', short: 'IND', logoUrl: HSCICDN_IND }
              ]
            }
          ]
        },
        searchQuery: '',
        onSelectRealMatch: () => {}
      })
    );
    assert.match(edgeHtml, /\bseries-avatar\b/);
    assert.ok(edgeHtml.includes(FLAGCDN_SL), 'SeriesView partial teamInfo must resolve Sri Lanka flag');
    assert.equal((edgeHtml.match(/\bseries-logo-frame\b/g) || []).length, 2, 'SeriesView must render 1 single-fallback .series-logo-frame each for partial and deduplicated series');
    assertNoLegacyLogoStyles(edgeHtml, 'SeriesView (edge cases)');
  });

  it('renders MatchesDirectoryView merging teamInfo across matches when seriesFallbackLogos is []', async () => {
    const { default: MatchesDirectoryView } = await loadClientModule('client/src/components/MatchesDirectoryView.jsx');
    const worldData = {
      liveConnected: true,
      matches: [
        {
          id: 'd1',
          series: 'India tour of Sri Lanka',
          seriesLogoUrl: '',
          seriesFallbackLogos: [],
          title: 'India 120/2 * v Team X',
          status: 'Live',
          state: 'live',
          format: 'T20I',
          teamInfo: [{ name: 'India', short: 'IND', logoUrl: HSCICDN_IND, score: '120-2', isBatting: true }]
        },
        {
          id: 'd2',
          series: 'India tour of Sri Lanka',
          seriesLogoUrl: '',
          seriesFallbackLogos: [],
          title: 'Sri Lanka 98/3 * v Team Y',
          status: 'Live',
          state: 'live',
          format: 'T20I',
          teamInfo: [{ name: 'Sri Lanka', short: 'SL', logoUrl: '', score: '98-3', isBatting: true }]
        },
        {
          id: 'd3',
          series: 'Big Bash League',
          seriesLogoUrl: ESPN_LOGO,
          seriesFallbackLogos: [],
          title: 'Sydney Sixers 140/4 * v Brisbane Heat',
          status: 'Live',
          state: 'live',
          format: 'T20',
          teamInfo: [
            { name: 'Sydney Sixers', short: 'SS', logoUrl: 'https://a.espncdn.com/i/teamlogos/cricket/500/ss.png', score: '140-4', isBatting: true },
            { name: 'Brisbane Heat', short: 'BH', logoUrl: '' }
          ]
        }
      ]
    };

    const html = renderToStaticMarkup(
      React.createElement(MatchesDirectoryView, {
        worldData,
        worldLoading: false,
        activeTab: 'all',
        searchQuery: '',
        onSelectRealMatch: () => {},
        onRefresh: () => {},
        pushAlerts: { enabled: false }
      })
    );
    assert.match(html, /\bseries-logo-frame\b/);
    assert.match(html, /\bteam-logo-frame\b/);
    assert.match(html, /\bis-crest\b/);
    assert.match(html, /\bis-flag\b/);
    assert.ok(html.includes('https://flagcdn.com/w160/lk.png'), 'MatchesDirectoryView must resolve and merge Sri Lanka flagcdn URL across series matches');
    assert.ok(html.includes('a.espncdn.com'));
    assert.ok(html.includes('img1.hscicdn.com'));
    assert.match(html, /alt="India"/);
    assert.match(html, /alt="Sri Lanka"/);
    assertNoLegacyLogoStyles(html, 'MatchesDirectoryView');

    const edgeHtml = renderToStaticMarkup(
      React.createElement(MatchesDirectoryView, {
        worldData: {
          liveConnected: true,
          matches: [
            {
              id: 'me1',
              series: 'Missing TeamInfo Trophy',
              seriesLogoUrl: '',
              seriesFallbackLogos: [],
              title: 'Alpha XI 100/2 v Beta XI',
              status: 'Live',
              state: 'live',
              format: 'T20'
            },
            {
              id: 'me2',
              series: 'India vs Sri Lanka Partial',
              seriesLogoUrl: '',
              seriesFallbackLogos: [],
              title: 'Unknown XI 90/1 v Sri Lanka',
              status: 'Live',
              state: 'live',
              format: 'T20I',
              teamInfo: [{ name: 'Unknown XI', short: 'UNK' }, { name: 'Sri Lanka', short: 'SL', logoUrl: '' }]
            },
            {
              id: 'me3',
              series: 'India vs India A',
              seriesLogoUrl: '',
              seriesFallbackLogos: [],
              title: 'India 150/3 v India A',
              status: 'Live',
              state: 'live',
              format: 'T20',
              teamInfo: [
                { name: 'India', short: 'IND', logoUrl: HSCICDN_IND },
                { name: 'India', short: 'IND', logoUrl: HSCICDN_IND }
              ]
            }
          ]
        },
        worldLoading: false,
        activeTab: 'all',
        searchQuery: '',
        onSelectRealMatch: () => {},
        onRefresh: () => {},
        pushAlerts: { enabled: false }
      })
    );
    assert.match(edgeHtml, /\bseries-avatar\b/);
    assert.ok(edgeHtml.includes(FLAGCDN_SL), 'MatchesDirectoryView partial teamInfo must resolve Sri Lanka flag');
    assert.equal((edgeHtml.match(/\bseries-logo-frame\b/g) || []).length, 2, 'MatchesDirectoryView must render 1 single-fallback .series-logo-frame each for partial and deduplicated series');
    assertNoLegacyLogoStyles(edgeHtml, 'MatchesDirectoryView (edge cases)');
  });

  it('renders LiveMatchCrexView hero and limitedDetails team logos cleanly', async () => {
    const { default: LiveMatchCrexView } = await loadClientModule('client/src/components/LiveMatchCrexView.jsx');

    const baseDetail = {
      matchId: 'lm1',
      title: 'India vs Sri Lanka',
      venue: 'Colombo',
      seriesName: 'India tour of Sri Lanka',
      status: 'India need 24 runs',
      state: 'live',
      team1: { name: 'India', short: 'IND', logoUrl: HSCICDN_IND },
      team2: { name: 'Sri Lanka', short: 'SL', logoUrl: FLAGCDN_SL },
      activeInnings: {
        battingTeam: 'India',
        battingShort: 'IND',
        battingLogo: 'https://a.espncdn.com/i/teamlogos/cricket/500/ind.png',
        bowlingTeam: 'Sri Lanka',
        bowlingShort: 'SL',
        bowlingLogo: FLAGCDN_SL,
        runs: 156,
        wickets: 4,
        overs: '17.4',
        runRate: 8.83,
        target: 180,
        remainingBalls: 14,
        requiredRunRate: 10.28
      },
      innings: [
        { runs: 156, wickets: 4 },
        { runs: 179, wickets: 7 }
      ],
      batters: [],
      bowlers: [],
      recentOvers: [],
      commentary: []
    };

    const fullHtml = renderToStaticMarkup(
      React.createElement(LiveMatchCrexView, {
        subTab: 'live',
        onChangeSubTab: () => {},
        realDetail: { ...baseDetail, limitedDetails: false },
        realLoading: false,
        realError: '',
        lastPollSec: 3,
        onRefreshReal: () => {}
      })
    );
    assert.match(fullHtml, /\bteam-logo-frame\b/);
    assert.match(fullHtml, /width:46px;height:46px/);
    assert.match(fullHtml, /\bteam-logo-img\b[^"]*\bis-crest\b/);
    assert.match(fullHtml, /alt="India"/);
    assertNoLegacyLogoStyles(fullHtml, 'LiveMatchCrexView (full)');

    const limitedHtml = renderToStaticMarkup(
      React.createElement(LiveMatchCrexView, {
        subTab: 'live',
        onChangeSubTab: () => {},
        realDetail: { ...baseDetail, limitedDetails: true },
        realLoading: false,
        realError: '',
        lastPollSec: 5,
        onRefreshReal: () => {}
      })
    );
    assert.match(limitedHtml, /width:46px;height:46px/);
    assert.match(limitedHtml, /width:30px;height:30px/);
    assert.match(limitedHtml, /\bis-crest\b/);
    assert.match(limitedHtml, /\bis-flag\b/);
    assert.match(limitedHtml, /alt="India"/);
    assert.match(limitedHtml, /alt="Sri Lanka"/);
    assertNoLegacyLogoStyles(limitedHtml, 'LiveMatchCrexView (limitedDetails)');
  });
});

describe('Remote-only URL & repository hygiene invariant', () => {
  it('uses https:// remote URLs for every entry in TEAM_LOGO_MAP and classifies scale kinds', async () => {
    const mod = await loadClientModule('client/src/teamLogos.js', 'export { TEAM_LOGO_MAP as __TEAM_LOGO_MAP };');
    const logoMap = mod.TEAM_LOGO_MAP || mod.__TEAM_LOGO_MAP;
    assert.ok(logoMap && Object.keys(logoMap).length > 0, 'TEAM_LOGO_MAP must not be empty');

    for (const [key, url] of Object.entries(logoMap)) {
      assert.equal(typeof url, 'string', `TEAM_LOGO_MAP[${key}] must be a string`);
      assert.ok(url.startsWith('https://'), `TEAM_LOGO_MAP[${key}] must use https:// (got "${url}")`);
    }

    assert.equal(typeof mod.getLogoScaleKind, 'function', 'getLogoScaleKind must be exported from teamLogos.js');
    assert.equal(mod.getLogoScaleKind('https://flagcdn.com/w160/lk.png'), 'flag');
    assert.equal(mod.getLogoScaleKind('https://a.espncdn.com/i/teamlogos/cricket/500/ind.png'), 'crest');
    assert.equal(mod.getLogoScaleKind('https://img1.hscicdn.com/image/upload/lsci/db/1.png'), 'crest');
    assert.equal(mod.getLogoScaleKind('https://example.com/logo.png'), 'default');
    assert.equal(mod.getLogoScaleKind(''), 'default');

    assert.equal(
      mod.resolveTeamLogoUrl({ logoUrl: '  https://flagcdn.com/w160/lk.png  ', name: 'Sri Lanka' }),
      'https://flagcdn.com/w160/lk.png'
    );
    assert.equal(
      mod.resolveTeamLogoUrl({ logoUrl: '   ', name: '  SrI LaNkA  ' }),
      'https://flagcdn.com/w160/lk.png'
    );
    assert.equal(
      mod.resolveTeamLogoUrl({ short: '  iNd  ' }),
      logoMap.india
    );
  });

  it('contains no local image files under client/src or client/public (except client/public/icon.svg)', () => {
    const disallowedExt = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.ico']);
    const allowedIcon = path.normalize(path.join(CLIENT_PUBLIC, 'icon.svg'));

    for (const dir of [CLIENT_SRC, CLIENT_PUBLIC]) {
      for (const filePath of walkFiles(dir)) {
        const ext = path.extname(filePath).toLowerCase();
        assert.ok(!disallowedExt.has(ext), `Disallowed local image file found in repo: ${path.relative(ROOT_DIR, filePath)}`);
        if (ext === '.svg') {
          assert.equal(
            path.normalize(filePath),
            allowedIcon,
            `Unexpected SVG image file in repo: ${path.relative(ROOT_DIR, filePath)}`
          );
        }
      }
    }
  });
});
