// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServerHandler } from '../../../server/index.js';

describe('zero-key Vertex AI Interactions server (server/index.js)', () => {
  let tmpDist;
  let server;
  let baseUrl;
  let apiCalls;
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
        apiCalls.push({ url, init });
        if (init?.method === 'GET' && url.includes('/v1beta1/publishers/google/models')) {
          if (url.includes('pageToken=page-2')) {
            return new Response(
              JSON.stringify({
                publisherModels: [
                  { name: 'publishers/google/models/lyria-002' },
                  { name: 'publishers/google/models/lyria-realtime' },
                  { name: 'publishers/google/models/lyria-3-pro-preview' },
                  { name: 'publishers/google/models/lyria-3-clip-preview' },
                  { name: 'publishers/google/models/lyria-3.5' },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
          }
          return new Response(
            JSON.stringify({
              nextPageToken: 'page-2',
              publisherModels: [
                { name: 'publishers/google/models/gemini-2.5-flash' },
                { name: 'publishers/google/models/gemini-3.5-flash-lite' },
                { name: 'publishers/google/models/gemini-3.7-flash' },
                { name: 'publishers/google/models/gemini-3.8-flash' },
                { name: 'publishers/google/models/gemini-4-carbon' },
                { name: 'publishers/google/models/gemini-4-neon' },
                { name: 'publishers/google/models/gemini-4-hydrogen' },
                { name: 'publishers/google/models/gemini-3.1-flash-lite-image' },
                { name: 'publishers/google/models/gemini-nano-banana-3' },
                { name: 'publishers/google/models/imageclassification-proprietary-vit' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/v1beta1/projects/') && url.endsWith('/interactions')) {
          const body = JSON.parse(init.body);
          if (
            body.model === 'gemini-3.5-flash-lite' ||
            body.model === 'gemini-4-hydrogen' ||
            body.model === 'gemini-3.8-flash' ||
            body.model === 'gemini-3.7-flash'
          ) {
            return new Response(
              JSON.stringify({
                status: 'completed',
                steps: [
                  { type: 'thought', signature: 'sig' },
                  {
                    type: 'model_output',
                    content: [
                      {
                        type: 'text',
                        text: JSON.stringify({
                          'theme-name': 'Tridorian Emerald',
                          'bg-base': '#0a1410',
                          'accent-bg': '#26d07b',
                          'text-main': '#ffffff',
                        }),
                      },
                    ],
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
          }
          if (body.model === 'gemini-nano-banana-3') {
            return new Response(
              JSON.stringify({
                status: 'completed',
                steps: [
                  {
                    type: 'model_output',
                    content: [{ type: 'image', mime_type: 'image/png', data: 'aW1nZGF0YQ==' }],
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
          }
          if (
            body.model === 'lyria-3.5' ||
            body.model === 'lyria-3-pro-preview' ||
            body.model === 'lyria-3-clip-preview'
          ) {
            return new Response(
              JSON.stringify({
                status: 'completed',
                outputs: [{ type: 'audio', mime_type: 'audio/mpeg', data: 'YXVkaW9kYXRh' }],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
          }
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
    apiCalls = [];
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
    expect((await res.json()).error).toBe('AUTH_REQUIRED');

    const unauthModels = await fetch(`${baseUrl}/api/models`);
    expect(unauthModels.status).toBe(401);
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

  it('discovers >=3 models dynamically (excluding 2.5 / lyria-002 / noise) and runs all 3 modalities via Interactions API', async () => {
    const modelsRes = await fetch(`${baseUrl}/api/models`, {
      headers: { Authorization: 'Bearer valid-tridorian' },
    });
    expect(modelsRes.status).toBe(200);
    const modelsJson = await modelsRes.json();
    expect(modelsJson.theme[0]).toBe('gemini-3.5-flash-lite');
    expect(modelsJson.theme).toEqual([
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-3.7-flash',
      'gemini-4-hydrogen',
      'gemini-4-neon',
      'gemini-4-carbon',
    ]);
    expect(modelsJson.image[0]).toBe('gemini-nano-banana-3');
    expect(modelsJson.image).toContain('gemini-3.1-flash-lite-image');
    expect(modelsJson.music).toEqual(['lyria-3.5', 'lyria-3-clip-preview', 'lyria-3-pro-preview']);
    expect(modelsJson.theme).not.toContain('gemini-2.5-flash');
    expect(modelsJson.music).not.toContain('lyria-002');
    expect(modelsJson.music).not.toContain('lyria-realtime');
    expect(modelsJson.image).not.toContain('imageclassification-proprietary-vit');

    const themeRes = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'emerald dark' }),
    });
    expect(themeRes.status).toBe(200);
    expect(themeRes.headers.get('x-vertex-model')).toBe('gemini-3.5-flash-lite');
    expect((await themeRes.json())['theme-name']).toBe('Tridorian Emerald');
    const themeReq = JSON.parse(
      apiCalls.find((c) => c.url.endsWith('/interactions') && JSON.parse(c.init.body).model === 'gemini-3.5-flash-lite').init.body,
    );
    expect(themeReq.generation_config?.thinking_level).toBeUndefined();
    expect(themeReq.response_format.properties['theme-name'].description).toBeTruthy();
    expect(themeReq.response_format.properties['music-prompt'].description).not.toContain('Rhodes');
    expect(themeReq.response_format.required).toEqual(
      expect.arrayContaining(['theme-name', 'image-prompt', 'music-prompt']),
    );

    const imgRes = await fetch(`${baseUrl}/api/generate-image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'emerald dark' }),
    });
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get('x-vertex-model')).toBe('gemini-nano-banana-3');
    expect((await imgRes.json()).imageDataUrl).toBe('data:image/png;base64,aW1nZGF0YQ==');
    const imgReq = JSON.parse(
      apiCalls.find((c) => c.url.endsWith('/interactions') && JSON.parse(c.init.body).model === 'gemini-nano-banana-3').init.body,
    );
    expect(imgReq.response_modalities).toEqual(['image']);
    expect(imgReq.generation_config?.image_config?.aspect_ratio).toBe('16:9');

    const musicRes = await fetch(`${baseUrl}/api/generate-music`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'emerald dark' }),
    });
    expect(musicRes.status).toBe(200);
    expect(musicRes.headers.get('x-vertex-model')).toBe('lyria-3.5');
    expect((await musicRes.json()).audioDataUrl).toBe('data:audio/mpeg;base64,YXVkaW9kYXRh');

    const interactionCalls = apiCalls.filter((c) => c.url.endsWith('/interactions'));
    expect(interactionCalls.length).toBe(3);
    for (const call of interactionCalls) {
      expect(call.url).toContain('aiplatform.googleapis.com/v1beta1/projects/');
      expect(call.url).not.toContain('key=');
      expect(call.init.headers.Authorization).toBe('Bearer mock-adc-token');
      expect(JSON.parse(call.init.body).store).toBe(false);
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

  it('falls back on Interactions incompatibility, caches winner, and stops immediately on 429', async () => {
    const calledBodies = [];
    await startServer({
      enableDiscovery: false,
      themeModels: 'gemini-3.8-flash,gemini-3.7-flash',
      fetchImpl: async (url, init) => {
        const parsed = JSON.parse(init.body);
        calledBodies.push({ url, model: parsed.model });
        if (parsed.model === 'gemini-3.8-flash') {
          return new Response(
            JSON.stringify({
              error: { message: "Model 'gemini-3.8-flash' is not supported by the Interactions API." },
            }),
            { status: 400 },
          );
        }
        if (parsed.model === 'gemini-3.7-flash') {
          return new Response(
            JSON.stringify({
              status: 'completed',
              outputs: [{ type: 'text', text: JSON.stringify({ 'theme-name': 'Fallback 3.7' }) }],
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
    expect(first.headers.get('x-vertex-model')).toBe('gemini-3.7-flash');
    expect((await first.json())['theme-name']).toBe('Fallback 3.7');
    expect(calledBodies.length).toBe(3); // primary global (400), primary regional (400), fallback global (200)

    const second = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'mint 2' }),
    });
    expect(second.status).toBe(200);
    expect(calledBodies.length).toBe(4); // cached winner called directly

    const rateCalls = [];
    await startServer({
      enableDiscovery: false,
      themeModels: 'gemini-3.8-flash,gemini-3.7-flash',
      fetchImpl: async (url) => {
        rateCalls.push(url);
        return new Response('Quota exceeded', { status: 429 });
      },
    });
    const rateErr = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'mint 3' }),
    });
    expect(rateErr.status).toBe(429);
    expect(rateCalls.length).toBe(1);
  });

  it('ranks lyria-3-clip-preview ahead of lyria-3-pro-preview and retries with generic prompt on recitation 400', async () => {
    const musicPrompts = [];
    await startServer({
      enableDiscovery: true,
      fetchImpl: async (url, init) => {
        if (init?.method === 'GET' && url.includes('/v1beta1/publishers/google/models')) {
          return new Response(
            JSON.stringify({
              publisherModels: [
                { name: 'publishers/google/models/lyria-3-pro-preview' },
                { name: 'publishers/google/models/lyria-3-clip-preview' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        const body = JSON.parse(init.body);
        musicPrompts.push({ model: body.model, input: body.input });
        if (musicPrompts.length === 1) {
          return new Response(
            JSON.stringify({
              error: {
                code: 'recitation',
                message: 'Request blocked due to copyright/recitation content.',
              },
            }),
            { status: 400 },
          );
        }
        return new Response(
          JSON.stringify({
            status: 'completed',
            outputs: [{ type: 'audio', mime_type: 'audio/mpeg', data: 'cmV0cnlvaw==' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const res = await fetch(`${baseUrl}/api/generate-music`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'branded electric keyboard groove' }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('x-vertex-model')).toBe('lyria-3-clip-preview');
    expect((await res.json()).audioDataUrl).toBe('data:audio/mpeg;base64,cmV0cnlvaw==');
    expect(musicPrompts.length).toBe(2);
    expect(musicPrompts[0].model).toBe('lyria-3-clip-preview');
    expect(musicPrompts[1].input).toContain('warm analog synthesizer pads');
  });

  it('normalizes double-hash hex strings, rgba panels, opaque accent-muted, bare shadows, and 5 swatches', async () => {
    await startServer({
      enableDiscovery: false,
      themeModels: 'gemini-3.5-flash-lite',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            status: 'completed',
            outputs: [
              {
                type: 'text',
                text: JSON.stringify({
                  'theme-name': 'Glacial Starlight Night',
                  'bg-base': '##060D1A',
                  'bg-gradient': 'radial-gradient(circle, ##38BDF8 0%, ##060D1A 70%)',
                  'bg-panel': 'rgba(11, 22, 41, 0.88)',
                  'bg-muted': '##10203A',
                  'bg-elevated': '##152A4A',
                  'text-main': '##EBF5FF',
                  'text-muted': '##94B4D6',
                  'border-main': '##1E3A5F',
                  'border-subtle': '##132642',
                  'accent-bg': '##38BDF8',
                  'accent-fg': '##041221',
                  'accent-text': '##7DD3FC',
                  'accent-muted': '#0369a1',
                  'accent-border': '##7DD3FC',
                  'shadow-accent': 'rgba(56, 189, 248, 0.25)',
                  swatches: ['##060D1A', '##0B1629', '##38BDF8', '##7DD3FC', '##EBF5FF'],
                }),
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    const res = await fetch(`${baseUrl}/api/generate-theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-tridorian' },
      body: JSON.stringify({ prompt: 'icy night' }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body['bg-base']).toBe('#060d1a');
    expect(body['bg-panel']).toBe('#0b1629');
    expect(body['accent-bg']).toBe('#38bdf8');
    expect(body['text-main']).toBe('#ebf5ff');
    expect(body['bg-gradient']).toBe('radial-gradient(circle, #38BDF8 0%, #060D1A 70%)');
    expect(body['accent-muted']).toBe('rgba(56, 189, 248, 0.12)');
    expect(body['accent-border']).toBe('rgba(56, 189, 248, 0.3)');
    expect(body['shadow-accent']).toBe('0 0 15px rgba(56, 189, 248, 0.25)');
    expect(body.swatches).toEqual(['#060d1a', '#0b1629', '#38bdf8']);
    expect(JSON.stringify(body)).not.toContain('##');
  });
});
