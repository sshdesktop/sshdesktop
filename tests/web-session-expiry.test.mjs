import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(import.meta.dirname, '..');

function makeStorageMock() {
  const data = new Map();
  return {
    getItem(k) { return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { data.set(k, String(v)); },
    removeItem(k) { data.delete(k); },
    clear() { data.clear(); },
  };
}

test('WebAuthGate re-login race guard: late 401s before fresh authLogin do not wipe fresh session', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-web-session-'));
  const outfile = path.join(tmpDir, 'tauri-bridge.mjs');

  await build({
    entryPoints: [path.join(ROOT, 'src/lib/tauri-bridge.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    logLevel: 'silent',
  });

  const events = [];
  const localStorage = makeStorageMock();
  const sessionStorage = makeStorageMock();

  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent(evt) {
      events.push(evt);
      return true;
    },
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
  };
  globalThis.CustomEvent = globalThis.window.CustomEvent;
  globalThis.localStorage = localStorage;
  globalThis.sessionStorage = sessionStorage;

  let resolveSlowPreLoginReq;
  let fetchMode = 'normal';
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (body.cmd === 'policy_get_mode' && fetchMode === 'hang-prelogin') {
      return await new Promise((resolve) => {
        resolveSlowPreLoginReq = () => resolve({
          ok: false,
          status: 401,
          json: async () => ({ error: 'expired', code: 'SESSION_EXPIRED' }),
        });
      });
    }
    if (body.cmd === 'auth_login') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          result: {
            success: true,
            username: 'admin',
            must_change_password: false,
            expires_in_seconds: 3600,
          },
        }),
      };
    }
    return {
      ok: false,
      status: 401,
      json: async () => ({ error: 'expired', code: 'SESSION_EXPIRED' }),
    };
  };

  try {
    const bridge = await import(pathToFileURL(outfile).href);

    // Seed stored session markers before slow in-flight call finishes
    const seedPayload = JSON.stringify({ username: 'admin', loginAt: Date.now(), expiresAt: Date.now() + 3600_000 });
    localStorage.setItem(bridge.AUTH_STORAGE_KEY, seedPayload);

    // Start a request before fresh login happens
    fetchMode = 'hang-prelogin';
    const slowPreLoginPromise = bridge.safeInvoke('policy_get_mode', {}, undefined, { maxRetries: 0 });

    // Perform fresh login slightly later
    await new Promise((r) => setTimeout(r, 15));
    fetchMode = 'normal';
    const loginRes = await bridge.authLogin('admin', 'SuperSecret!123');
    assert.equal(loginRes.success, true);

    // Update client storage as WebAuthGate does after fresh login
    localStorage.setItem(bridge.AUTH_STORAGE_KEY, JSON.stringify({ username: 'admin', loginAt: Date.now(), expiresAt: Date.now() + 3600_000 }));

    // Now the pre-login request resolves late with 401
    resolveSlowPreLoginReq();
    await assert.rejects(slowPreLoginPromise, /SESSION_EXPIRED/);

    // Stored fresh session and event stream must NOT be wiped by pre-login 401
    assert.ok(bridge.getStoredSession(), 'Fresh stored session must survive pre-login late 401');
    assert.equal(events.length, 0, 'Late pre-login 401 must not emit sshdesktop-session-expired');

    // A genuine post-login 401 AFTER markWebSessionAuthenticated DOES expire the session
    await new Promise((r) => setTimeout(r, 15));
    await assert.rejects(
      bridge.safeInvoke('policy_get_mode', {}, undefined, { maxRetries: 0 }),
      /SESSION_EXPIRED/,
    );
    assert.equal(bridge.getStoredSession(), null, 'Post-login 401 must clear stored session');
    assert.equal(events.length, 1);
    assert.equal(events[0].type, 'sshdesktop-session-expired');
  } finally {
    delete globalThis.fetch;
    delete globalThis.window;
    delete globalThis.CustomEvent;
    delete globalThis.localStorage;
    delete globalThis.sessionStorage;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
