const HSCICDN = (path) =>
  `https://img1.hscicdn.com/image/upload/f_auto,t_ds_square_w_160,q_80/lsci${path}`;

// Real official internet CDN logo URLs (never stored locally in repo!)
const TEAM_LOGO_MAP = {
  // International teams (ESPNcricinfo official crests + crisp high-res flags)
  india: HSCICDN('/db/PICTURES/CMS/381800/381895.png'),
  'india women': HSCICDN('/db/PICTURES/CMS/381800/381895.png'),
  ind: HSCICDN('/db/PICTURES/CMS/381800/381895.png'),
  'ind-w': HSCICDN('/db/PICTURES/CMS/381800/381895.png'),

  australia: HSCICDN('/db/PICTURES/CMS/340400/340493.png'),
  'australia women': HSCICDN('/db/PICTURES/CMS/340400/340493.png'),
  aus: HSCICDN('/db/PICTURES/CMS/340400/340493.png'),

  'new zealand': HSCICDN('/db/PICTURES/CMS/340500/340505.png'),
  'new zealand women': HSCICDN('/db/PICTURES/CMS/340500/340505.png'),
  nz: HSCICDN('/db/PICTURES/CMS/340500/340505.png'),

  'south africa': HSCICDN('/db/PICTURES/CMS/382700/382733.png'),
  'south africa women': HSCICDN('/db/PICTURES/CMS/382700/382733.png'),
  sa: HSCICDN('/db/PICTURES/CMS/382700/382733.png'),
  rsa: HSCICDN('/db/PICTURES/CMS/382700/382733.png'),

  england: HSCICDN('/db/PICTURES/CMS/419200/419236.png'),
  'england women': HSCICDN('/db/PICTURES/CMS/419200/419236.png'),
  eng: HSCICDN('/db/PICTURES/CMS/419200/419236.png'),

  'sri lanka': 'https://flagcdn.com/w160/lk.png',
  'sri lanka women': 'https://flagcdn.com/w160/lk.png',
  sl: 'https://flagcdn.com/w160/lk.png',
  pakistan: 'https://flagcdn.com/w160/pk.png',
  'pakistan women': 'https://flagcdn.com/w160/pk.png',
  pak: 'https://flagcdn.com/w160/pk.png',
  bangladesh: 'https://flagcdn.com/w160/bd.png',
  ban: 'https://flagcdn.com/w160/bd.png',
  afghanistan: 'https://flagcdn.com/w160/af.png',
  afg: 'https://flagcdn.com/w160/af.png',
  ireland: 'https://flagcdn.com/w160/ie.png',
  ire: 'https://flagcdn.com/w160/ie.png',
  zimbabwe: 'https://flagcdn.com/w160/zw.png',
  zim: 'https://flagcdn.com/w160/zw.png',
  scotland: 'https://flagcdn.com/w160/gb-sct.png',
  sco: 'https://flagcdn.com/w160/gb-sct.png',
  netherlands: 'https://flagcdn.com/w160/nl.png',
  ned: 'https://flagcdn.com/w160/nl.png',
  nepal: 'https://flagcdn.com/w160/np.png',
  nep: 'https://flagcdn.com/w160/np.png',
  usa: 'https://flagcdn.com/w160/us.png',
  'united states': 'https://flagcdn.com/w160/us.png',
  uae: 'https://flagcdn.com/w160/ae.png',
  oman: 'https://flagcdn.com/w160/om.png',
  namibia: 'https://flagcdn.com/w160/na.png',
  canada: 'https://flagcdn.com/w160/ca.png',

  // BBL franchises (official ESPNcricinfo PNG logos)
  'sydney sixers': HSCICDN('/db/PICTURES/CMS/313400/313471.logo.png'),
  sixers: HSCICDN('/db/PICTURES/CMS/313400/313471.logo.png'),
  ss: HSCICDN('/db/PICTURES/CMS/313400/313471.logo.png'),

  'brisbane heat': HSCICDN('/db/PICTURES/CMS/313400/313466.logo.png'),
  heat: HSCICDN('/db/PICTURES/CMS/313400/313466.logo.png'),
  bh: HSCICDN('/db/PICTURES/CMS/313400/313466.logo.png'),

  'perth scorchers': HSCICDN('/db/PICTURES/CMS/313400/313468.logo.png'),
  scorchers: HSCICDN('/db/PICTURES/CMS/313400/313468.logo.png'),
  ps: HSCICDN('/db/PICTURES/CMS/313400/313468.logo.png'),

  'melbourne stars': HSCICDN('/db/PICTURES/CMS/313400/313470.logo.png'),
  stars: HSCICDN('/db/PICTURES/CMS/313400/313470.logo.png'),
  ms: HSCICDN('/db/PICTURES/CMS/313400/313470.logo.png'),

  'sydney thunder': HSCICDN('/db/PICTURES/CMS/313400/313472.logo.png'),
  thunder: HSCICDN('/db/PICTURES/CMS/313400/313472.logo.png'),
  st: HSCICDN('/db/PICTURES/CMS/313400/313472.logo.png'),

  'melbourne renegades': HSCICDN('/db/PICTURES/CMS/313400/313469.logo.png'),
  renegades: HSCICDN('/db/PICTURES/CMS/313400/313469.logo.png'),
  mr: HSCICDN('/db/PICTURES/CMS/313400/313469.logo.png'),

  'adelaide strikers': HSCICDN('/db/PICTURES/CMS/313400/313465.logo.png'),
  strikers: HSCICDN('/db/PICTURES/CMS/313400/313465.logo.png'),

  'hobart hurricanes': HSCICDN('/db/PICTURES/CMS/313400/313467.logo.png'),
  hurricanes: HSCICDN('/db/PICTURES/CMS/313400/313467.logo.png'),

  // ISPL live franchises (official ESPNcricinfo PNG logos)
  'ahmedabad lions': HSCICDN('/db/PICTURES/CMS/411600/411622.png'),
  'falcon risers hyderabad': HSCICDN('/db/PICTURES/CMS/396000/396014.png'),
  'bengaluru strikers': HSCICDN('/db/PICTURES/CMS/411600/411624.png'),
  'srinagar ke veer': HSCICDN('/db/PICTURES/CMS/396000/396017.png')
};

export function resolveTeamLogoUrl({ logoUrl, name, short } = {}) {
  const cleanLogoUrl = String(logoUrl || '').trim();
  if (cleanLogoUrl && /^https?:\/\//i.test(cleanLogoUrl)) return cleanLogoUrl;
  const n = String(name || '').trim().toLowerCase();
  const s = String(short || '').trim().toLowerCase();
  if (n && TEAM_LOGO_MAP[n]) return TEAM_LOGO_MAP[n];
  if (s && TEAM_LOGO_MAP[s]) return TEAM_LOGO_MAP[s];
  // Partial match (e.g. "India Under-19s" -> "india")
  for (const key of Object.keys(TEAM_LOGO_MAP)) {
    if (key.length >= 5 && n.includes(key)) return TEAM_LOGO_MAP[key];
  }
  return '';
}

export function getLogoScaleKind(url = '') {
  const u = String(url || '');
  if (/flagcdn\.com/i.test(u)) return 'flag';
  if (/espncdn\.com|hscicdn\.com/i.test(u)) return 'crest';
  return 'default';
}
