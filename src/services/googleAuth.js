/**
 * Google Identity Services (GIS) wrapper for OAuth2 flow.
 */

const SESSION_KEY = 'tridorian_user_session';

let tokenClient;
let accessToken = null;
let inFlightSignIn = null;

function readStoredSession() {
  if (typeof window === 'undefined') return null;
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const raw = storage?.getItem(SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // Ignore malformed storage entries
    }
  }
  return null;
}

function persistRefreshedToken(newToken, expiresInSec = 3600) {
  if (typeof window === 'undefined' || !newToken) return;
  const expiresAt = Date.now() + Math.max(60, Number(expiresInSec) || 3600) * 1000;
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const raw = storage?.getItem(SESSION_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        parsed.token = newToken;
        parsed.tokenExpiresAt = expiresAt;
        storage.setItem(SESSION_KEY, JSON.stringify(parsed));
      }
    } catch {
      // Ignore storage quota/serialization errors
    }
  }
}

export const initGoogleAuth = (clientId) => {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = () => {
      try {
        tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: 'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile openid',
          callback: (response) => {
            if (response.error !== undefined) {
              reject(response);
              return;
            }
            accessToken = response.access_token;
            persistRefreshedToken(accessToken, response.expires_in);
            resolve(response);
          },
        });
        resolve(true);
      } catch (err) {
        reject(err);
      }
    };
    script.onerror = reject;
    document.body.appendChild(script);
  });
};

export const isAuthReady = () => Boolean(tokenClient);

export const signIn = () => {
  if (!tokenClient) return Promise.reject('Auth not initialized');
  if (inFlightSignIn) return inFlightSignIn;

  let settled = false;
  const promise = new Promise((resolve, reject) => {
    tokenClient.callback = (response) => {
      settled = true;
      inFlightSignIn = null;
      if (response.error !== undefined) {
        reject(response);
        return;
      }
      accessToken = response.access_token;
      persistRefreshedToken(accessToken, response.expires_in);
      resolve(response);
    };

    const savedEmail = readStoredSession()?.user?.email;
    const reqOpts = accessToken
      ? { prompt: '' }
      : savedEmail
        ? { prompt: '', hint: savedEmail }
        : { prompt: 'select_account' };

    try {
      tokenClient.requestAccessToken(reqOpts);
    } catch (err) {
      settled = true;
      inFlightSignIn = null;
      reject(err);
    }
  });

  if (!settled) {
    inFlightSignIn = promise;
  }
  return promise;
};

export const signOut = () => {
  inFlightSignIn = null;
  if (accessToken) {
    if (typeof window !== 'undefined' && window.google?.accounts?.oauth2?.revoke) {
      window.google.accounts.oauth2.revoke(accessToken, () => {
        accessToken = null;
      });
    }
  }
  accessToken = null;
};

export const getAccessToken = () => {
  if (typeof window !== 'undefined') {
    const mock = window.sessionStorage.getItem('mockToken') ||
                 new URLSearchParams(window.location.search).get('mockToken');
    if (mock) return mock;

    if (!accessToken) {
      const parsed = readStoredSession();
      if (parsed?.token) return parsed.token;
    }
  }
  return accessToken;
};
