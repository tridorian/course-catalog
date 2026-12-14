import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_BODY_BYTES = 16 * 1024;
const MAX_PROMPT_CHARS = 500;
const ONE_HOUR_MS = 60 * 60 * 1000;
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

const THEME_SYSTEM_INSTRUCTION = `You are an expert web designer and design tokens generator.
Generate a custom CSS theme palette in JSON format matching the user's stylistic description.
Return raw JSON only, no markdown blocks, no code blocks, no text wrapper.
Ensure high readability and contrast (minimum 4.5:1 text-to-background contrast ratio).
Specify these exact keys with hex values or standard rgba strings, plus a music configuration:
{
  "theme-name": "A short, cool, and creative name for this theme based on the prompt (e.g. 'Cyberpunk Oasis', 'Ethereal Forest', 'Midnight Neon')",
  "bg-base": "hex color for general page background",
  "bg-gradient": "linear-gradient CSS string (e.g. 'linear-gradient(135deg, #050805 0%, #020402 100%)' using bg-base and a slightly darker or lighter shade)",
  "bg-pattern": "one of: grid, dots, stripes, waves, circuit, none",
  "bg-panel": "hex color for card panels",
  "bg-muted": "hex color for code block background",
  "bg-elevated": "hex color for hover states",
  "text-main": "high-contrast hex color for primary text",
  "text-muted": "high-contrast hex color for secondary text",
  "border-main": "hex color for primary borders",
  "border-subtle": "hex color for dividers",
  "accent-bg": "hex color for primary brand background",
  "accent-fg": "hex color for text ON accent background (black or white)",
  "accent-text": "hex color for accent text (must be readable on bg-panel)",
  "accent-muted": "rgba string with 0.08 opacity matching accent-bg",
  "accent-border": "rgba string with 0.25 opacity matching accent-bg",
  "shadow-accent": "box shadow string, e.g. '0 0 15px rgba(..., 0.2)'",
  "swatches": ["bg-base", "accent-bg", "text-main"],
  "music": {
    "scale": "one of: major pentatonic, minor pentatonic, dorian, phrygian, mixolydian",
    "tempo": 240,
    "waveform": "one of: sine, triangle, sawtooth, square",
    "pattern": [0, 2, 4, 7, 9, 7],
    "instrument": "one of: bell, synth, pad, chiptune",
    "droneType": "one of: sawtooth, triangle, sine",
    "density": 0.5
  }
}`;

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

const DEFAULT_THEME_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
const DEFAULT_IMAGE_MODELS = ['gemini-2.5-flash-image', 'imagen-3.0-fast-generate-001', 'imagen-3.0-generate-002'];
const DEFAULT_MUSIC_MODELS = ['lyria-3-clip-preview', 'lyria-002'];
const DISCOVERY_CACHE_MS = 6 * ONE_HOUR_MS;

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

  function isModelRetirementError(status, errText = '') {
    if (status === 404 || status === 410) return true;
    if (status === 400) {
      return /not found|deprecated|retired|no longer available|unsupported model|not supported by the interactions api/i.test(errText);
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

    const locs = location === 'global' ? ['global'] : [location, 'global'];
    const discoveredNames = new Set();
    await Promise.all(
      locs.map(async (loc) => {
        const host = loc === 'global' ? 'aiplatform.googleapis.com' : `${loc}-aiplatform.googleapis.com`;
        const url = `https://${host}/v1beta1/publishers/google/models?pageSize=200`;
        try {
          const res = await fetchImpl(url, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
              'x-goog-user-project': projectId,
            },
            signal: AbortSignal.timeout(5000),
          });
          if (!res.ok) return;
          const data = await res.json();
          const list = data.publisherModels || data.models || [];
          for (const entry of list) {
            const shortName = String(entry?.name || '').split('/').pop();
            if (shortName) discoveredNames.add(shortName);
          }
        } catch {
          // Discovery is best-effort; static defaults remain active
        }
      }),
    );

    const names = [...discoveredNames];
    const result = {
      theme: names
        .filter((n) => /^gemini-[\d.]+-flash(?:-lite|-preview)?$/.test(n))
        .sort(compareModelVersionsDesc),
      image: names
        .filter(
          (n) =>
            /^gemini-[\d.]+-(?:flash|pro)(?:-lite)?-image(?:-preview)?$/.test(n) ||
            /^gemini-nano-banana-[\d.]+(?:-[a-z0-9-]+)?$/.test(n) ||
            /^imagen-[\d.]+(?:-fast)?-generate-\d+$/.test(n),
        )
        .sort(compareModelVersionsDesc),
      music: names
        .filter((n) => /^lyria-[\d.]+(?:-[a-z0-9-]+)?$/.test(n) && !n.includes('realtime'))
        .sort(compareModelVersionsDesc),
    };

    discoveryCache = { models: result, expiresAt: now + DISCOVERY_CACHE_MS };
    return result;
  }

  async function resolveCandidates(capability, overrides, defaults) {
    const discovered = await discoverVertexModels();
    const merged = [...overrides, ...(discovered[capability] || []), ...defaults];
    return [...new Set(merged)];
  }

  async function callVertexJson(url, body, timeoutMs = 30_000) {
    const token = await getAdcTokenImpl();
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'x-goog-user-project': projectId,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const errText = await res.text();
      const err = createHttpError(res.status, 'VERTEX_AI_ERROR', `Vertex AI error (${res.status}): ${errText}`);
      err.isRetirement = isModelRetirementError(res.status, errText);
      throw err;
    }
    return res.json();
  }

  function callVertex(model, loc, action, body, timeoutMs = 30_000) {
    const host = loc === 'global' ? 'aiplatform.googleapis.com' : `${loc}-aiplatform.googleapis.com`;
    const url = `https://${host}/v1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(loc)}/publishers/google/models/${model}:${action}`;
    return callVertexJson(url, body, timeoutMs);
  }

  function callVertexInteraction(model, loc, body, timeoutMs = 30_000) {
    const host = loc === 'global' ? 'aiplatform.googleapis.com' : `${loc}-aiplatform.googleapis.com`;
    const url = `https://${host}/v1beta1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(loc)}/interactions`;
    return callVertexJson(url, { model, ...body }, timeoutMs);
  }

  async function callVertexWithFallback(capability, models, invokeFn, preferredLocations = null) {
    const now = nowFn();
    const cached = workingModelCache.get(capability);
    if (cached && cached.expiresAt > now) {
      try {
        const data = await invokeFn(cached.model, cached.loc);
        return { data, model: cached.model };
      } catch (err) {
        if (!err.isRetirement) throw err;
        workingModelCache.delete(capability);
      }
    }

    const locations =
      preferredLocations || (location === 'global' ? ['global'] : [location, 'global']);
    let lastErr = null;
    for (const model of models) {
      for (const loc of locations) {
        try {
          const data = await invokeFn(model, loc);
          workingModelCache.set(capability, { model, loc, expiresAt: now + ONE_HOUR_MS });
          return { data, model };
        } catch (err) {
          if (!err.isRetirement) throw err;
          lastErr = err;
        }
      }
    }
    throw lastErr || createHttpError(503, 'NO_AVAILABLE_MODEL', `No available Vertex AI model for ${capability}.`);
  }

  async function handleGenerateTheme(prompt) {
    const models = await resolveCandidates('theme', themeOverrides, DEFAULT_THEME_MODELS);
    const body = {
      contents: [{ role: 'user', parts: [{ text: `Generate a theme for: ${prompt}` }] }],
      systemInstruction: { parts: [{ text: THEME_SYSTEM_INSTRUCTION }] },
      generationConfig: {
        temperature: 0.7,
        responseMimeType: 'application/json',
      },
    };
    const { data, model } = await callVertexWithFallback('theme', models, (m, loc) =>
      callVertex(m, loc, 'generateContent', body),
    );
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = text.trim().replace(/^```(?:json)?\n?/i, '').replace(/```$/i, '').trim();
    return { payload: JSON.parse(cleaned), model };
  }

  async function handleGenerateImage(prompt) {
    const models = await resolveCandidates('image', imageOverrides, DEFAULT_IMAGE_MODELS);
    const imgPrompt = `A subtle, premium, seamless and tileable abstract repeating background pattern/texture overlay for a web app dashboard. Theme/Style: ${prompt}. Purely visual pattern of abstract shapes, geometry, lines or textures. ABSOLUTELY NO text, NO words, NO letters, NO numbers, NO typography, NO labels. Extremely clean, low contrast, elegant, decorative only.`;

    const { data, model } = await callVertexWithFallback('image', models, (m, loc) => {
      if (m.startsWith('gemini-')) {
        return callVertex(m, loc, 'generateContent', {
          contents: [{ role: 'user', parts: [{ text: imgPrompt }] }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
        });
      }
      return callVertex(m, loc, 'predict', {
        instances: [{ prompt: imgPrompt }],
        parameters: {
          sampleCount: 1,
          aspectRatio: '1:1',
          outputOptions: { mimeType: 'image/jpeg' },
        },
      });
    });

    const pred = data.predictions?.[0];
    if (pred?.bytesBase64Encoded) {
      const mimeType = pred.mimeType || 'image/jpeg';
      return { payload: { imageDataUrl: `data:${mimeType};base64,${pred.bytesBase64Encoded}` }, model };
    }
    const imagePart = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (imagePart?.inlineData?.data) {
      const mimeType = imagePart.inlineData.mimeType || 'image/png';
      return { payload: { imageDataUrl: `data:${mimeType};base64,${imagePart.inlineData.data}` }, model };
    }
    throw createHttpError(502, 'EMPTY_IMAGE', 'No image data returned from Vertex AI.');
  }

  async function handleGenerateMusic(prompt) {
    const models = await resolveCandidates('music', musicOverrides, DEFAULT_MUSIC_MODELS);
    const musicPrompt = `Seamless looping instrumental background music track, no spoken vocals. Genre, style, instrumentation, and mood matching: ${prompt}`;
    const preferredLocs = location === 'global' ? ['global'] : ['global', location];

    const { data, model } = await callVertexWithFallback(
      'music',
      models,
      (m, loc) => {
        if (m.startsWith('lyria-002')) {
          return callVertex(m, loc, 'predict', {
            instances: [{ prompt: musicPrompt }],
            parameters: { sample_count: 1 },
          });
        }
        return callVertexInteraction(m, loc, {
          input: musicPrompt,
          store: false,
        });
      },
      preferredLocs,
    );

    const audioOut = data.outputs?.find((o) => o?.type === 'audio' && o?.data);
    if (audioOut?.data) {
      const mimeType = audioOut.mime_type || audioOut.mimeType || 'audio/mpeg';
      return { payload: { audioDataUrl: `data:${mimeType};base64,${audioOut.data}` }, model };
    }
    const pred = data.predictions?.[0];
    const predB64 = pred?.bytesBase64Encoded || pred?.audioContent;
    if (predB64) {
      const mimeType = pred.mimeType || 'audio/wav';
      return { payload: { audioDataUrl: `data:${mimeType};base64,${predB64}` }, model };
    }
    const part = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (part?.inlineData?.data) {
      const mimeType = part.inlineData.mimeType || 'audio/mpeg';
      return { payload: { audioDataUrl: `data:${mimeType};base64,${part.inlineData.data}` }, model };
    }
    throw createHttpError(503, 'MUSIC_UNAVAILABLE', 'No audio data returned from Vertex AI Lyria.');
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
            resolveCandidates('theme', themeOverrides, DEFAULT_THEME_MODELS),
            resolveCandidates('image', imageOverrides, DEFAULT_IMAGE_MODELS),
            resolveCandidates('music', musicOverrides, DEFAULT_MUSIC_MODELS),
          ]);
          sendJson(res, 200, { theme, image, music });
        } catch (err) {
          sendJson(res, err.statusCode || 500, { error: err.errorCode || 'INTERNAL_ERROR', message: err.message });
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
