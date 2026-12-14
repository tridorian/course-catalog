// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServerHandler } from '../../../server/index.js';

describe('zero-key Vertex AI server (server/index.js)', () => {
  let tmpDist;
  let server;
  let baseUrl;
  let vertexCalls;
  let tokenMap;
  let userCap;

  async function startServer(overrides = {}) {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    const handler = createServerHandler({
      distDir: tmpDist,
      projectId: 'tridorian-taylor-sandbox',
      location: 'us-central1',
      allowedDomains: 'tridorian.com',
      googleClientId: 'expected-client-id',
      maxReqPerUserHour: userCap,
      maxReqGlobalHour: 20,
      enableDiscovery: false,
      imageModels: 'imagen-3.0-fast-generate-001',
      musicModels: 'lyria-002',
      verifyToken: async (tok) => {
        const info = tokenMap[tok];
        if (!info) {
          const err = new Error('Invalid token');
          err.statusCode = 401;
          err.errorCode = 'INVALID_TOKEN';
          throw err;
        }
        return info;
      },
      getAdcToken: async () => 'mock-adc-token',
      fetchImpl: async (url, init) => {
        vertexCalls.push({ url, init });
        if (url.includes('gemini-2.5-flash:generateContent')) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          'theme-name': 'Tridorian Emerald',
                          'bg-base': '#0a1410',
                          'accent-bg': '#26d07b',
                          'text-main': '#ffffff',
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('imagen-3.0-fast-generate-001:predict')) {
          return new Response(
            JSON.stringify({
              predictions: [{ bytesBase64Encoded: 'aW1nZGF0YQ==', mimeType: 'image/jpeg' }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('lyria-002:predict')) {
          return new Response(
            JSON.stringify({
              predictions: [{ bytesBase64Encoded: 'YXVkaW9kYXRh', mimeType: 'audio/wav' }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not Found', { status: 404 });
      },
      ...overrides,
    });
    server = http.createServer(handler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  }

  beforeEach(async () => {
    tmpDist = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-server-test-'));
    await fs.writeFile(path.join(tmpDist, 'index.html'), '<!doctype html><html><body>SPA</body></html>');
    await fs.writeFile(path.join(tmpDist, 'data.json'), '{"ok":true}');
    vertexCalls = [];
    userCap = 12;
    tokenMap = {
      'valid-tridorian': {
        email: 'taylor@tridorian.com',
        email_verified: true,
        aud: 'expected-client-id',
        expires_in: 3600,
      },
      'external-gmail': {
        email: 'someone@gmail.com',
        email_verified: true,
        aud: 'expected-client-id',
        expires_in: 3600,
      },
      'unverified-tridorian': {
        email: 'taylor@tridorian.com',
        email_verified: false,
        aud: 'expected-client-id',
        expires_in: 3600,
      },
      'wrong-aud': {
        email: 'taylor@tridorian.com',
        email_verified: true,
        aud: 'other-client-id',
        expires_in: 3600,
      },
    };
    await startServer();
  });

  afterEach(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
    await fs.rm(tmpDist, { recursive: true, force: true });
  });

  it('serves /healthz, static files, SPA fallback, and blocks path traversal', async () => {
    const hz = await fetch(`${baseUrl}/healthz`);
    expect(hz.status).toBe(200);
    expect(await hz.json()).toEqual({ status: 'ok' });

    const jsonRes = await fetch(`${baseUrl}/data.json`);
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get('cache-control')).toContain('no-cache');

    const spaRes = await fetch(`${baseUrl}/courses/intro`);
    expect(spaRes.status).toBe(200);
    expect(await spaRes.text()).toContain('SPA');

    const travRes = await fetch(`${baseUrl}/..%2F..%2Fetc%2Fpasswd`);
    expect(travRes.status).toBe(403);
  });

  it('rejects unauthenticated requests with 401 AUTH_REQUIRED', async () => {
    const res = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'forest' }),
    });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('AUTH_REQUIRED');
  });

  it('rejects non-tridorian domains, unverified emails, and wrong client audience with 403', async () => {
    const ext = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer external-gmail' },
      body: JSON.stringify({ prompt: 'forest' }),
    });
    expect(ext.status).toBe(403);
    expect((await ext.json()).error).toBe('DOMAIN_FORBIDDEN');

    const unv = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer unverified-tridorian' },
      body: JSON.stringify({ prompt: 'forest' }),
    });
    expect(unv.status).toBe(403);
    expect((await unv.json()).error).toBe('EMAIL_UNVERIFIED');

    const aud = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-aud' },
      body: JSON.stringify({ prompt: 'forest' }),
    });
    expect(aud.status).toBe(403);
    expect((await aud.json()).error).toBe('INVALID_AUDIENCE');
  });

  it('rejects oversized prompts (>500 chars) and blocks /api/sync-catalog', async () => {
    const big = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'a'.repeat(501) }),
    });
    expect(big.status).toBe(400);

    const syncRes = await fetch(`${baseUrl}/api/sync-catalog`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({}),
    });
    expect(syncRes.status).toBe(404);
  });

  it('calls Vertex AI gemini-2.5-flash, imagen-3.0-fast, and lyria-002 with ADC token and zero API keys', async () => {
    const themeRes = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'emerald dark' }),
    });
    expect(themeRes.status).toBe(200);
    expect((await themeRes.json())['theme-name']).toBe('Tridorian Emerald');

    const imgRes = await fetch(`${baseUrl}/api/generate-image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'emerald dark' }),
    });
    expect(imgRes.status).toBe(200);
    expect((await imgRes.json()).imageDataUrl).toBe('data:image/jpeg;base64,aW1nZGF0YQ==');

    const musicRes = await fetch(`${baseUrl}/api/generate-music`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'emerald dark' }),
    });
    expect(musicRes.status).toBe(200);
    expect((await musicRes.json()).audioDataUrl).toBe('data:audio/wav;base64,YXVkaW9kYXRh');

    expect(vertexCalls.length).toBe(3);
    for (const call of vertexCalls) {
      expect(call.url).toContain('aiplatform.googleapis.com');
      expect(call.url).not.toContain('key=');
      expect(call.init.headers.Authorization).toBe('Bearer mock-adc-token');
    }
  });

  it('enforces per-user hourly rate limit with 429 and Retry-After', async () => {
    userCap = 2;
    await startServer({ maxReqPerUserHour: 2 });

    for (let i = 0; i < 2; i += 1) {
      const okRes = await fetch(`${baseUrl}/api/generate-theme`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
        body: JSON.stringify({ prompt: `theme ${i}` }),
      });
      expect(okRes.status).toBe(200);
    }

    const limited = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'theme 3' }),
    });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('falls back to secondary model on 404 retirement, caches winner, and stops immediately on 429', async () => {
    const calledUrls = [];
    await startServer({
      themeModels: 'gemini-2.5-flash,gemini-2.5-flash-lite',
      fetchImpl: async (url) => {
        calledUrls.push(url);
        if (url.includes('gemini-2.5-flash:')) {
          return new Response(JSON.stringify({ error: { message: 'Model retired' } }), { status: 404 });
        }
        if (url.includes('gemini-2.5-flash-lite:')) {
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: JSON.stringify({ 'theme-name': 'Fallback Mint' }) }] } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not Found', { status: 404 });
      },
    });

    const first = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'mint' }),
    });
    expect(first.status).toBe(200);
    expect(first.headers.get('x-vertex-model')).toBe('gemini-2.5-flash-lite');
    expect((await first.json())['theme-name']).toBe('Fallback Mint');
    expect(calledUrls.length).toBe(3); // primary us-central1 (404), primary global (404), fallback us-central1 (200)

    const second = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'mint 2' }),
    });
    expect(second.status).toBe(200);
    expect(calledUrls.length).toBe(4); // cached winner used directly in 1 call

    const nonRetireUrls = [];
    await startServer({
      themeModels: 'gemini-2.5-flash,gemini-2.5-flash-lite',
      fetchImpl: async (url) => {
        nonRetireUrls.push(url);
        return new Response('Quota exceeded', { status: 429 });
      },
    });
    const rateErr = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'mint 3' }),
    });
    expect(rateErr.status).toBe(429);
    expect(nonRetireUrls.length).toBe(1);
  });

  it('discovers newest Vertex AI models dynamically via publishers/google/models and uses Interactions API for Lyria 3+', async () => {
    const calls = [];
    await startServer({
      enableDiscovery: true,
      themeModels: '',
      imageModels: '',
      musicModels: '',
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        if (init?.method === 'GET' && url.includes('/v1beta1/publishers/google/models')) {
          return new Response(
            JSON.stringify({
              publisherModels: [
                { name: 'publishers/google/models/gemini-2.5-flash' },
                { name: 'publishers/google/models/gemini-4.0-flash' },
                { name: 'publishers/google/models/gemini-2.5-flash-tts' },
                { name: 'publishers/google/models/imageclassification-proprietary-vit' },
                { name: 'publishers/google/models/gemini-4.0-flash-image' },
                { name: 'publishers/google/models/lyria-realtime' },
                { name: 'publishers/google/models/lyria-4-clip-preview' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('gemini-4.0-flash:generateContent')) {
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: JSON.stringify({ 'theme-name': 'Dynamic v4' }) }] } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('gemini-4.0-flash-image:generateContent')) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [{ inlineData: { mimeType: 'image/png', data: 'ZHluYW1pY2ltZw==' } }],
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/v1beta1/projects/') && url.endsWith('/interactions')) {
          return new Response(
            JSON.stringify({
              status: 'completed',
              outputs: [{ type: 'audio', mime_type: 'audio/mpeg', data: 'ZHluYW1pY2F1ZGlv' }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not Found', { status: 404 });
      },
    });

    const unauthModels = await fetch(`${baseUrl}/api/models`);
    expect(unauthModels.status).toBe(401);

    const modelsRes = await fetch(`${baseUrl}/api/models`, {
      headers: { Authorization: 'Bearer valid-tridorian' },
    });
    expect(modelsRes.status).toBe(200);
    const modelsJson = await modelsRes.json();
    expect(modelsJson.theme[0]).toBe('gemini-4.0-flash');
    expect(modelsJson.image[0]).toBe('gemini-4.0-flash-image');
    expect(modelsJson.music[0]).toBe('lyria-4-clip-preview');
    expect(modelsJson.theme).not.toContain('gemini-2.5-flash-tts');
    expect(modelsJson.image).not.toContain('imageclassification-proprietary-vit');
    expect(modelsJson.music).not.toContain('lyria-realtime');

    const themeRes = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'future' }),
    });
    expect(themeRes.status).toBe(200);
    expect(themeRes.headers.get('x-vertex-model')).toBe('gemini-4.0-flash');

    const imgRes = await fetch(`${baseUrl}/api/generate-image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'future' }),
    });
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get('x-vertex-model')).toBe('gemini-4.0-flash-image');
    expect((await imgRes.json()).imageDataUrl).toBe('data:image/png;base64,ZHluYW1pY2ltZw==');

    const musicRes = await fetch(`${baseUrl}/api/generate-music`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'future' }),
    });
    expect(musicRes.status).toBe(200);
    expect(musicRes.headers.get('x-vertex-model')).toBe('lyria-4-clip-preview');
    expect((await musicRes.json()).audioDataUrl).toBe('data:audio/mpeg;base64,ZHluYW1pY2F1ZGlv');

    const interactionCall = calls.find((c) => c.url.endsWith('/interactions'));
    expect(interactionCall).toBeTruthy();
    const sentBody = JSON.parse(interactionCall.init.body);
    expect(sentBody.model).toBe('lyria-4-clip-preview');
    expect(sentBody.store).toBe(false);
  });
});
