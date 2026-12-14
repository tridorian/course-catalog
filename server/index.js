import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_BODY_BYTES = 16 * 1024;
const MAX_PROMPT_CHARS = 500;
const ONE_HOUR_MS = 60 * 60 * 1000;
const DISCOVERY_CACHE_MS = 6 * ONE_HOUR_MS;
const TOKEN_CACHE_MAX_MS = 60 * 1000;
const METADATA_TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const THEME_SYSTEM_INSTRUCTION = `You are an expert web designer, art director, and design tokens generator.
Generate a custom CSS theme palette, a creative evocative theme title, a tailored background pattern prompt, and an ambient soundtrack prompt matching the user's stylistic description.
Ensure high readability and contrast (minimum 4.5:1 text-to-background contrast ratio).
Never copy the user's prompt verbatim as the theme-name; invent a vivid 2-3 word title (e.g. 'Neon Kyoto Rain', 'Obsidian Espresso', 'Emerald Horizon').
Return hex values or standard rgba strings matching the schema.`;

const THEME_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    'theme-name': {
      type: 'string',
      description: "Creative, evocative 2-3 word theme title (e.g. 'Neon Kyoto Rain', 'Obsidian Espresso', 'Midnight Coral'). Never echo the user prompt verbatim.",
    },
    'image-prompt': {
      type: 'string',
      description: 'Art-directed prompt for a subtle, seamless tileable abstract geometric/textured background matching bg-base and accent-bg, with zero text, letters, numbers, or logos.',
    },
    'music-prompt': {
      type: 'string',
      description: 'Detailed 30-second seamless looping instrumental ambient focus soundtrack prompt specifying genre, tempo BPM, mood, and strictly generic instrument names (e.g. warm analog synth pads, soft electric piano chords, gentle rain texture). Never include brand names, artist names, song titles, or fictional character names. Strictly instrumental with no vocals.',
    },
    'bg-base': {
      type: 'string',
      description: 'Solid 6-digit hex color with a single # prefix for the page background (e.g. #0a0f1d). Never use double ##.',
    },
    'bg-gradient': {
      type: 'string',
      description: "Valid CSS linear-gradient(...) or radial-gradient(...) using single-# hex or rgba colors matching bg-base (or 'none').",
    },
    'bg-pattern': { type: 'string', enum: ['grid', 'dots', 'stripes', 'waves', 'circuit', 'none'] },
    'bg-panel': {
      type: 'string',
      description: 'Solid 6-digit hex color with a single # prefix for card/panel surfaces (e.g. #14203a).',
    },
    'bg-muted': {
      type: 'string',
      description: 'Solid 6-digit hex color with a single # prefix for secondary/muted surfaces (e.g. #1a2a4c).',
    },
    'bg-elevated': {
      type: 'string',
      description: 'Solid 6-digit hex color with a single # prefix for elevated/hover surfaces (e.g. #1f335c).',
    },
    'text-main': {
      type: 'string',
      description: 'High-contrast solid 6-digit hex color with a single # prefix for primary text (>= 7:1 contrast against bg-panel).',
    },
    'text-muted': {
      type: 'string',
      description: 'Readable solid 6-digit hex color with a single # prefix for secondary text (>= 4.5:1 contrast against bg-panel).',
    },
    'border-main': {
      type: 'string',
      description: 'Solid 6-digit hex color with a single # prefix for primary borders.',
    },
    'border-subtle': {
      type: 'string',
      description: 'Solid 6-digit hex color with a single # prefix for subtle divider borders.',
    },
    'accent-bg': {
      type: 'string',
      description: 'Vibrant 6-digit hex color with a single # prefix for primary buttons and active accents (e.g. #38bdf8).',
    },
    'accent-fg': {
      type: 'string',
      description: 'High-contrast 6-digit hex color with a single # prefix for text on accent-bg (#000000 or #ffffff).',
    },
    'accent-text': {
      type: 'string',
      description: 'Readable 6-digit hex color with a single # prefix for accent text on bg-panel.',
    },
    'accent-muted': {
      type: 'string',
      description: 'Translucent CSS rgba(r, g, b, 0.12) tint matching accent-bg (never an opaque hex color).',
    },
    'accent-border': {
      type: 'string',
      description: 'Translucent CSS rgba(r, g, b, 0.3) border color matching accent-bg.',
    },
    'shadow-accent': {
      type: 'string',
      description: 'Valid CSS box-shadow value with offsets and blur (e.g. 0 0 15px rgba(56, 189, 248, 0.25)).',
    },
    swatches: {
      type: 'array',
      description: 'Exactly 3 solid 6-digit hex colors with single # prefixes: [bg-base, accent-bg, text-main].',
      items: { type: 'string' },
    },
    music: {
      type: 'object',
      properties: {
        scale: { type: 'string' },
        tempo: { type: 'number' },
        waveform: { type: 'string' },
        pattern: { type: 'array', items: { type: 'number' } },
        instrument: { type: 'string' },
        droneType: { type: 'string' },
        density: { type: 'number' },
      },
      required: ['scale', 'tempo', 'waveform', 'pattern', 'instrument', 'droneType', 'density'],
    },
  },
  required: [
    'theme-name',
    'image-prompt',
    'music-prompt',
    'bg-base',
    'bg-gradient',
    'bg-pattern',
    'bg-panel',
    'bg-muted',
    'bg-elevated',
    'text-main',
    'text-muted',
    'border-main',
    'border-subtle',
    'accent-bg',
    'accent-fg',
    'accent-text',
    'accent-muted',
    'accent-border',
    'shadow-accent',
    'swatches',
    'music',
  ],
};

function parseModelList(raw) {
  return String(raw || '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
}

function compareModelVersionsDesc(a, b) {
  const numsA = (a.match(/\d+/g) || []).map(Number);
  const numsB = (b.match(/\d+/g) || []).map(Number);
  const len = Math.max(numsA.length, numsB.length);
  for (let i = 0; i < len; i += 1) {
    const va = numsA[i] ?? 0;
    const vb = numsB[i] ?? 0;
    if (va !== vb) return vb - va;
  }
  const penalty = (name) =>
    (name.includes('preview') ? 1 : 0) + (name.includes('lite') ? 2 : 0);
  const pa = penalty(a);
  const pb = penalty(b);
  if (pa !== pb) return pa - pb;
  return a.localeCompare(b);
}

function normalizeHexColor(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  const hexBody = trimmed.replace(/^#+\s*/, '');
  if (/^[0-9a-fA-F]{3}$/.test(hexBody)) {
    const expanded = hexBody
      .split('')
      .map((c) => c + c)
      .join('')
      .toLowerCase();
    return `#${expanded}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(hexBody)) {
    return `#${hexBody.toLowerCase()}`;
  }
  const rgbMatch = trimmed.match(
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/i,
  );
  if (rgbMatch) {
    const toHex = (n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
    return `#${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`;
  }
  return fallback;
}

function hexToRgba(hex, alpha) {
  const clean = normalizeHexColor(hex, '#26d07c').slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function parseRgbaAlpha(value) {
  if (typeof value !== 'string') return null;
  const match = value
    .trim()
    .match(/^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*([\d.]+)\s*\)$/i);
  if (!match) return null;
  const alpha = Number(match[4]);
  return Number.isFinite(alpha) ? { alpha, formatted: `rgba(${match[1]}, ${match[2]}, ${match[3]}, ${alpha})` } : null;
}

function normalizeThemePayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const normalized = { ...raw };
  const hexDefaults = {
    'bg-base': '#080c08',
    'bg-panel': '#0d180f',
    'bg-muted': '#122517',
    'bg-elevated': '#1a3321',
    'text-main': '#f0fdf4',
    'text-muted': '#86efac',
    'border-main': '#1f3d25',
    'border-subtle': '#132817',
    'accent-bg': '#26d07c',
    'accent-fg': '#04120b',
    'accent-text': '#4ade80',
  };

  for (const [key, fallback] of Object.entries(hexDefaults)) {
    normalized[key] = normalizeHexColor(normalized[key], fallback);
  }

  const accentBg = normalized['accent-bg'];

  if (typeof normalized['bg-gradient'] === 'string') {
    const grad = normalized['bg-gradient'].trim().replace(/##+([0-9a-fA-F]{3,6})/g, '#$1');
    normalized['bg-gradient'] = /^(linear-gradient|radial-gradient|conic-gradient)\(/i.test(grad) || grad === 'none'
      ? grad
      : 'none';
  } else {
    normalized['bg-gradient'] = 'none';
  }

  const mutedRgba = parseRgbaAlpha(normalized['accent-muted']);
  normalized['accent-muted'] = mutedRgba && mutedRgba.alpha > 0 && mutedRgba.alpha <= 0.35
    ? mutedRgba.formatted
    : hexToRgba(accentBg, 0.12);

  const borderRgba = parseRgbaAlpha(normalized['accent-border']);
  normalized['accent-border'] = borderRgba && borderRgba.alpha > 0 && borderRgba.alpha <= 0.6
    ? borderRgba.formatted
    : hexToRgba(accentBg, 0.3);

  const defaultShadow = `0 0 15px ${hexToRgba(accentBg, 0.25)}`;
  if (typeof normalized['shadow-accent'] === 'string') {
    const shadow = normalized['shadow-accent'].trim().replace(/##+([0-9a-fA-F]{3,6})/g, '#$1');
    if (/^-?\d/.test(shadow)) {
      normalized['shadow-accent'] = shadow;
    } else if (/^(rgba?\(|#[0-9a-fA-F]{3,6}$)/i.test(shadow)) {
      normalized['shadow-accent'] = `0 0 15px ${shadow}`;
    } else {
      normalized['shadow-accent'] = defaultShadow;
    }
  } else {
    normalized['shadow-accent'] = defaultShadow;
  }

  const rawSwatches = Array.isArray(normalized.swatches) ? normalized.swatches : [];
  const cleanSwatches = [];
  for (const entry of rawSwatches) {
    const hex = normalizeHexColor(entry, '');
    if (hex && !cleanSwatches.includes(hex)) {
      cleanSwatches.push(hex);
    }
    if (cleanSwatches.length >= 3) break;
  }
  normalized.swatches =
    cleanSwatches.length === 3
      ? cleanSwatches
      : [normalized['bg-base'], accentBg, normalized['text-main']];

  return normalized;
}

function compareThemeModelsDesc(a, b) {
  const tierRank = (name) => {
    if (/^gemini-([3-9]|[1-9]\d+)(?:\.\d+)?-flash-lite(?:-preview)?$/.test(name)) return 0;
    if (/^gemini-([3-9]|[1-9]\d+)(?:\.\d+)?-flash(?:-preview)?$/.test(name)) return 1;
    if (/^gemini-([4-9]|[1-9]\d+)(?:\.\d+)?-hydrogen(?:-preview)?$/.test(name)) return 2;
    if (/^gemini-([4-9]|[1-9]\d+)(?:\.\d+)?-neon(?:-preview)?$/.test(name)) return 3;
    return 4;
  };
  const ta = tierRank(a);
  const tb = tierRank(b);
  if (ta !== tb) return ta - tb;
  return compareModelVersionsDesc(a, b);
}

function compareImageModelsDesc(a, b) {
  const rankA = a.includes('nano-banana') ? 0 : 1;
  const rankB = b.includes('nano-banana') ? 0 : 1;
  if (rankA !== rankB) return rankA - rankB;
  return compareModelVersionsDesc(a, b);
}

function compareMusicModelsDesc(a, b) {
  const numsA = (a.match(/\d+/g) || []).map(Number);
  const numsB = (b.match(/\d+/g) || []).map(Number);
  const len = Math.max(numsA.length, numsB.length);
  for (let i = 0; i < len; i += 1) {
    const va = numsA[i] ?? 0;
    const vb = numsB[i] ?? 0;
    if (va !== vb) return vb - va;
  }
  const tierRank = (name) => (name.includes('clip') ? 0 : name.includes('pro') ? 2 : 1);
  const ta = tierRank(a);
  const tb = tierRank(b);
  if (ta !== tb) return ta - tb;
  return compareModelVersionsDesc(a, b);
}

function extractInteractionParts(data) {
  const parts = [];
  if (Array.isArray(data?.outputs)) {
    parts.push(...data.outputs);
  }
  if (Array.isArray(data?.steps)) {
    for (const step of data.steps) {
      if (Array.isArray(step?.content)) {
        parts.push(...step.content);
      }
    }
  }
  return parts;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('Invalid JSON object');
          err.statusCode = 400;
          reject(err);
          return;
        }
        resolve(parsed);
      } catch {
        const err = new Error('Invalid JSON');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function createHttpError(statusCode, error, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.errorCode = error;
  return err;
}

export function createServerHandler(options = {}) {
  const distDir = path.resolve(options.distDir || path.resolve(__dirname, '../dist'));
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const projectId =
    options.projectId ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCP_PROJECT ||
    'tridorian-taylor-sandbox';
  const location = options.location || process.env.LOCATION || 'us-central1';
  const rawDomains =
    options.allowedDomains !== undefined
      ? options.allowedDomains
      : (process.env.ALLOWED_DOMAINS ?? 'tridorian.com');
  const allowedDomains = String(rawDomains)
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  const googleClientId =
    options.googleClientId !== undefined
      ? options.googleClientId
      : (process.env.GOOGLE_CLIENT_ID || '').trim();
  const maxReqPerUserHour =
    Number(options.maxReqPerUserHour ?? process.env.MAX_REQ_PER_USER_HOUR) || 12;
  const maxReqGlobalHour =
    Number(options.maxReqGlobalHour ?? process.env.MAX_REQ_GLOBAL_HOUR) || 40;
  const enableDiscovery = options.enableDiscovery !== false;
  const themeOverrides = parseModelList(options.themeModels ?? process.env.VERTEX_THEME_MODELS);
  const imageOverrides = parseModelList(options.imageModels ?? process.env.VERTEX_IMAGE_MODELS);
  const musicOverrides = parseModelList(options.musicModels ?? process.env.VERTEX_MUSIC_MODELS);
  const nowFn = options.nowFn || Date.now;

  const userTokenCache = new Map();
  let adcCache = { token: '', expiresAt: 0 };
  let discoveryCache = { models: null, expiresAt: 0 };
  const workingModelCache = new Map();
  const globalTimestamps = [];
  const userTimestamps = new Map();

  async function defaultVerifyToken(accessToken) {
    const url = `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`;
    const res = await fetchImpl(url, { method: 'GET' });
    if (!res.ok) {
      throw createHttpError(401, 'INVALID_TOKEN', 'Invalid or expired Google access token.');
    }
    const info = await res.json();
    if (!info.email) {
      const userInfoRes = await fetchImpl('https://www.googleapis.com/oauth2/v3/userinfo', {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (userInfoRes.ok) {
        const ui = await userInfoRes.json();
        info.email = ui.email;
        if (ui.email_verified !== undefined) {
          info.email_verified = ui.email_verified;
        }
      }
    }
    return info;
  }

  const verifyTokenImpl = options.verifyToken || defaultVerifyToken;

  async function authenticateCaller(req) {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const accessToken = match ? match[1].trim() : '';
    if (!accessToken) {
      throw createHttpError(
        401,
        'AUTH_REQUIRED',
        'Sign in with your @tridorian.com Google account to generate AI themes.',
      );
    }

    const now = nowFn();
    const cached = userTokenCache.get(accessToken);
    let info;
    if (cached && cached.expiresAt > now) {
      info = cached.info;
    } else {
      info = await verifyTokenImpl(accessToken);
      if (!info || typeof info !== 'object') {
        throw createHttpError(401, 'INVALID_TOKEN', 'Invalid Google access token.');
      }
      const expiresInMs = Math.max(0, Number(info.expires_in || 60) * 1000);
      const ttlMs = Math.min(TOKEN_CACHE_MAX_MS, expiresInMs || TOKEN_CACHE_MAX_MS);
      if (ttlMs > 0) {
        userTokenCache.set(accessToken, { info, expiresAt: now + ttlMs });
      }
    }

    const verified = info.email_verified === true || info.email_verified === 'true';
    const email = typeof info.email === 'string' ? info.email.trim().toLowerCase() : '';
    if (!verified || !email || !email.includes('@')) {
      throw createHttpError(
        403,
        'EMAIL_UNVERIFIED',
        'A verified Google account email is required.',
      );
    }

    if (googleClientId) {
      const aud = String(info.aud || '');
      const azp = String(info.azp || '');
      if (aud !== googleClientId && azp !== googleClientId) {
        throw createHttpError(
          403,
          'INVALID_AUDIENCE',
          'Token was not issued for this application.',
        );
      }
    }

    const domain = email.split('@').pop();
    if (allowedDomains.length === 0 || !allowedDomains.includes(domain)) {
      throw createHttpError(
        403,
        'DOMAIN_FORBIDDEN',
        `Access is restricted to authorized accounts (${allowedDomains.join(', ') || 'none'}).`,
      );
    }

    return email;
  }

  function pruneAndCheckRateLimit(email) {
    const now = nowFn();
    const cutoff = now - ONE_HOUR_MS;

    while (globalTimestamps.length > 0 && globalTimestamps[0] <= cutoff) {
      globalTimestamps.shift();
    }
    if (globalTimestamps.length >= maxReqGlobalHour) {
      const retrySec = Math.max(1, Math.ceil((globalTimestamps[0] + ONE_HOUR_MS - now) / 1000));
      return retrySec;
    }

    const userList = (userTimestamps.get(email) || []).filter((ts) => ts > cutoff);
    if (userList.length >= maxReqPerUserHour) {
      userTimestamps.set(email, userList);
      const retrySec = Math.max(1, Math.ceil((userList[0] + ONE_HOUR_MS - now) / 1000));
      return retrySec;
    }

    globalTimestamps.push(now);
    userList.push(now);
    userTimestamps.set(email, userList);
    return 0;
  }

  async function defaultGetAdcToken() {
    const now = nowFn();
    if (adcCache.token && adcCache.expiresAt - 60_000 > now) {
      return adcCache.token;
    }
    const res = await fetchImpl(METADATA_TOKEN_URL, {
      method: 'GET',
      headers: { 'Metadata-Flavor': 'Google' },
    });
    if (!res.ok) {
      throw createHttpError(500, 'ADC_UNAVAILABLE', 'Failed to obtain Vertex AI ADC token.');
    }
    const data = await res.json();
    const expiresInMs = Math.max(60, Number(data.expires_in || 3600)) * 1000;
    adcCache = { token: data.access_token, expiresAt: now + expiresInMs };
    return adcCache.token;
  }

  const getAdcTokenImpl = options.getAdcToken || defaultGetAdcToken;

  function isModelIncompatibleError(status, errText = '') {
    if (status === 404 || status === 410) return true;
    if (status === 400) {
      return /not found|deprecated|retired|no longer available|unsupported model|not supported by the interactions api/i.test(
        errText,
      );
    }
    return false;
  }

  async function discoverVertexModels() {
    if (!enableDiscovery) {
      return { theme: [], image: [], music: [] };
    }
    const now = nowFn();
    if (discoveryCache.models && discoveryCache.expiresAt > now) {
      return discoveryCache.models;
    }

    const empty = { theme: [], image: [], music: [] };
    let token;
    try {
      token = await getAdcTokenImpl();
    } catch {
      return empty;
    }

    const locs = location === 'global' ? ['global'] : ['global', location];
    const discoveredNames = new Set();
    await Promise.all(
      locs.map(async (loc) => {
        const host = loc === 'global' ? 'aiplatform.googleapis.com' : `${loc}-aiplatform.googleapis.com`;
        let pageToken = '';
        for (let page = 0; page < 5; page += 1) {
          const url = `https://${host}/v1beta1/publishers/google/models?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
          try {
            const res = await fetchImpl(url, {
              method: 'GET',
              headers: {
                Authorization: `Bearer ${token}`,
                'x-goog-user-project': projectId,
              },
              signal: AbortSignal.timeout(5000),
            });
            if (!res.ok) break;
            const data = await res.json();
            const list = data.publisherModels || data.models || [];
            for (const entry of list) {
              const shortName = String(entry?.name || '').split('/').pop();
              if (shortName) discoveredNames.add(shortName);
            }
            pageToken = data.nextPageToken || '';
            if (!pageToken) break;
          } catch {
            // Best-effort discovery
            break;
          }
        }
      }),
    );

    const names = [...discoveredNames];
    const result = {
      theme: names
        .filter(
          (n) =>
            /^gemini-([4-9]|[1-9]\d+)(?:\.\d+)?-(?:hydrogen|neon|carbon)(?:-preview)?$/.test(n) ||
            /^gemini-([3-9]|[1-9]\d+)(?:\.\d+)?-flash(?:-lite)?(?:-preview)?$/.test(n),
        )
        .sort(compareThemeModelsDesc),
      image: names
        .filter(
          (n) =>
            /^gemini-nano-banana-[\d.]+(?:-[a-z0-9-]+)?$/.test(n) ||
            /^gemini-([3-9]|[1-9]\d+)(?:\.\d+)?-(?:flash(?:-lite)?|pro)-image(?:-preview)?$/.test(n),
        )
        .sort(compareImageModelsDesc),
      music: names
        .filter((n) => /^lyria-([3-9]|[1-9]\d+)(?:\.\d+)?(?:-[a-z0-9-]+)?$/.test(n) && !n.includes('realtime'))
        .sort(compareMusicModelsDesc),
    };

    discoveryCache = { models: result, expiresAt: now + DISCOVERY_CACHE_MS };
    return result;
  }

  async function resolveCandidates(capability, overrides) {
    const discovered = await discoverVertexModels();
    return [...new Set([...overrides, ...(discovered[capability] || [])])];
  }

  async function callVertexInteraction(model, loc, body, timeoutMs = 30_000) {
    const token = await getAdcTokenImpl();
    const host = loc === 'global' ? 'aiplatform.googleapis.com' : `${loc}-aiplatform.googleapis.com`;
    const url = `https://${host}/v1beta1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(loc)}/interactions`;
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'x-goog-user-project': projectId,
      },
      body: JSON.stringify({ model, ...body, store: false }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const errText = await res.text();
      const err = createHttpError(
        res.status,
        'VERTEX_AI_ERROR',
        `Vertex AI Interactions error (${res.status}): ${errText}`,
      );
      err.isIncompatible = isModelIncompatibleError(res.status, errText);
      throw err;
    }
    return res.json();
  }

  async function callInteractionWithFallback(capability, overrides, body, timeoutMs = 30_000) {
    const models = await resolveCandidates(capability, overrides);
    if (models.length === 0) {
      throw createHttpError(
        503,
        'NO_AVAILABLE_MODEL',
        `No compatible Vertex AI Interactions model discovered for ${capability}.`,
      );
    }

    const now = nowFn();
    const cached = workingModelCache.get(capability);
    if (cached && cached.expiresAt > now) {
      try {
        const data = await callVertexInteraction(cached.model, cached.loc, body, timeoutMs);
        return { data, model: cached.model };
      } catch (err) {
        if (!err.isIncompatible) throw err;
        workingModelCache.delete(capability);
      }
    }

    const locations = location === 'global' ? ['global'] : ['global', location];
    let lastErr = null;
    for (const model of models) {
      for (const loc of locations) {
        try {
          const data = await callVertexInteraction(model, loc, body, timeoutMs);
          workingModelCache.set(capability, { model, loc, expiresAt: now + ONE_HOUR_MS });
          return { data, model };
        } catch (err) {
          if (!err.isIncompatible) throw err;
          lastErr = err;
        }
      }
    }
    throw (
      lastErr ||
      createHttpError(503, 'NO_AVAILABLE_MODEL', `No available Vertex AI model for ${capability}.`)
    );
  }

  async function handleGenerateTheme(prompt) {
    const { data, model } = await callInteractionWithFallback('theme', themeOverrides, {
      input: `Generate a theme for: ${prompt}`,
      system_instruction: THEME_SYSTEM_INSTRUCTION,
      response_mime_type: 'application/json',
      response_format: THEME_RESPONSE_SCHEMA,
    });
    const parts = extractInteractionParts(data);
    const textPart = parts.find((p) => p?.type === 'text' && typeof p.text === 'string');
    const rawText = textPart?.text || '';
    const cleaned = rawText.trim().replace(/^```(?:json)?\n?/i, '').replace(/```$/i, '').trim();
    if (!cleaned) {
      throw createHttpError(502, 'EMPTY_THEME', 'No theme JSON returned from Interactions API.');
    }
    return { payload: normalizeThemePayload(JSON.parse(cleaned)), model };
  }

  async function handleGenerateImage(prompt) {
    const imgPrompt = `A subtle, premium, seamless and tileable abstract repeating background pattern/texture overlay for a web app dashboard. Theme/Style: ${prompt}. Purely visual pattern of abstract shapes, geometry, lines or textures. ABSOLUTELY NO text, NO words, NO letters, NO numbers, NO typography, NO labels. Extremely clean, low contrast, elegant, decorative only.`;
    const { data, model } = await callInteractionWithFallback('image', imageOverrides, {
      input: imgPrompt,
      response_modalities: ['image'],
      generation_config: {
        image_config: {
          aspect_ratio: '16:9',
        },
      },
    });
    const parts = extractInteractionParts(data);
    const imgPart = parts.find((p) => p?.type === 'image' && p?.data);
    if (!imgPart?.data) {
      throw createHttpError(502, 'EMPTY_IMAGE', 'No image data returned from Interactions API.');
    }
    const mimeType = imgPart.mime_type || imgPart.mimeType || 'image/png';
    return { payload: { imageDataUrl: `data:${mimeType};base64,${imgPart.data}` }, model };
  }

  async function handleGenerateMusic(prompt) {
    const musicPrompt = `Seamless looping instrumental ambient focus soundtrack, rich harmonic progression, smooth transitions at start and end, strictly instrumental with no spoken vocals. Style & instrumentation: ${prompt}`;
    const safeFallbackPrompt =
      'Seamless 30-second looping instrumental ambient focus soundtrack, warm analog synthesizer pads, soft electric piano chords, gentle rhythmic pulse, 86 BPM, strictly instrumental with no vocals.';
    let result;
    try {
      result = await callInteractionWithFallback(
        'music',
        musicOverrides,
        {
          input: musicPrompt,
        },
        60_000,
      );
    } catch (err) {
      if (err.statusCode === 400 && /recitation|copyright/i.test(err.message)) {
        result = await callInteractionWithFallback(
          'music',
          musicOverrides,
          {
            input: safeFallbackPrompt,
          },
          60_000,
        );
      } else {
        throw err;
      }
    }
    const { data, model } = result;
    const parts = extractInteractionParts(data);
    const audioPart = parts.find((p) => p?.type === 'audio' && p?.data);
    if (!audioPart?.data) {
      throw createHttpError(503, 'MUSIC_UNAVAILABLE', 'No audio data returned from Interactions API.');
    }
    const mimeType = audioPart.mime_type || audioPart.mimeType || 'audio/mpeg';
    return { payload: { audioDataUrl: `data:${mimeType};base64,${audioPart.data}` }, model };
  }

  async function serveStatic(reqPath, res) {
    let decoded;
    try {
      decoded = decodeURIComponent(reqPath);
    } catch {
      sendJson(res, 400, { error: 'BAD_PATH' });
      return;
    }
    if (decoded.includes('\0') || decoded.split(/[\\/]/).includes('..')) {
      sendJson(res, 403, { error: 'FORBIDDEN' });
      return;
    }
    const normalized = path.posix.normalize(decoded);
    const rel = normalized.replace(/^\/+/, '');
    const candidate = path.resolve(distDir, rel || 'index.html');
    const distPrefix = distDir.endsWith(path.sep) ? distDir : `${distDir}${path.sep}`;

    if (candidate !== distDir && !candidate.startsWith(distPrefix)) {
      sendJson(res, 403, { error: 'FORBIDDEN' });
      return;
    }

    let filePath = candidate;
    let stat = await fs.stat(filePath).catch(() => null);
    if (stat?.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      stat = await fs.stat(filePath).catch(() => null);
    }

    if (!stat?.isFile()) {
      filePath = path.join(distDir, 'index.html');
      stat = await fs.stat(filePath).catch(() => null);
      if (!stat?.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = CONTENT_TYPES[ext] || 'application/octet-stream';
    const isDynamic = ext === '.json' || path.basename(filePath) === 'index.html';
    const cacheControl = isDynamic
      ? 'no-cache, must-revalidate'
      : 'public, max-age=31536000, immutable';

    const content = await fs.readFile(filePath);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    });
    res.end(content);
  }

  return async function requestHandler(req, res) {
    const rawUrl = req.url || '/';
    const pathname = rawUrl.split('?')[0];

    if (pathname === '/healthz') {
      sendJson(res, 200, { status: 'ok' });
      return;
    }

    if (pathname.startsWith('/api/')) {
      const endpoint = pathname.slice('/api/'.length);
      if (endpoint === 'models') {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' }, { Allow: 'GET' });
          return;
        }
        try {
          await authenticateCaller(req);
          const [theme, image, music] = await Promise.all([
            resolveCandidates('theme', themeOverrides),
            resolveCandidates('image', imageOverrides),
            resolveCandidates('music', musicOverrides),
          ]);
          sendJson(res, 200, { theme, image, music });
        } catch (err) {
          sendJson(res, err.statusCode || 500, {
            error: err.errorCode || 'INTERNAL_ERROR',
            message: err.message,
          });
        }
        return;
      }

      if (!['generate-theme', 'generate-image', 'generate-music'].includes(endpoint)) {
        sendJson(res, 404, { error: 'NOT_FOUND' });
        return;
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' }, { Allow: 'POST' });
        return;
      }

      try {
        const callerEmail = await authenticateCaller(req);
        const body = await readJsonBody(req);
        const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
        if (!prompt || prompt.length > MAX_PROMPT_CHARS) {
          throw createHttpError(
            400,
            'INVALID_PROMPT',
            `Prompt must be a non-empty string up to ${MAX_PROMPT_CHARS} characters.`,
          );
        }

        const retrySec = pruneAndCheckRateLimit(callerEmail);
        if (retrySec > 0) {
          sendJson(
            res,
            429,
            { error: 'RATE_LIMITED', message: 'Hourly AI theme generation limit reached.' },
            { 'Retry-After': String(retrySec) },
          );
          return;
        }

        if (endpoint === 'generate-theme') {
          const { payload, model } = await handleGenerateTheme(prompt);
          sendJson(res, 200, payload, { 'X-Vertex-Model': model });
          return;
        }
        if (endpoint === 'generate-image') {
          const { payload, model } = await handleGenerateImage(prompt);
          sendJson(res, 200, payload, { 'X-Vertex-Model': model });
          return;
        }
        const { payload, model } = await handleGenerateMusic(prompt);
        sendJson(res, 200, payload, { 'X-Vertex-Model': model });
        return;
      } catch (err) {
        const status = err.statusCode || 500;
        const errorCode = err.errorCode || 'INTERNAL_ERROR';
        sendJson(res, status, { error: errorCode, message: err.message });
        return;
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    try {
      await serveStatic(pathname, res);
    } catch (err) {
      sendJson(res, 500, { error: 'STATIC_SERVE_ERROR', message: err.message });
    }
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const port = Number(process.env.PORT || 8080);
  const server = http.createServer(createServerHandler());
  server.listen(port, '0.0.0.0', () => {
    console.log(`[course-catalog] Server listening on port ${port}`);
  });
}
