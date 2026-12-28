// Sign-ups closed (INVITE_ONLY=1) and the only way in an invite code from the admin screen: the
// people list and the invite routes ported from server.js, on a directory of its own.
import { env, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/directory.js';
import { softPasskey } from './contract/soft-passkey.js';
import { ORIGIN } from './helpers.js';

function client(app) {
  return (path, { method = 'GET', body, cookie } = {}) => app.handle(new Request(ORIGIN + path, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(method !== 'GET' ? { 'sec-fetch-site': 'same-origin' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
}
async function signUp(send, name, code) {
  const pk = await softPasskey({ origin: ORIGIN });
  const o = await send('/api/register/options', { method: 'POST', body: { name, ...(code ? { code } : {}) } });
  if (o.status !== 200) return { status: o.status, body: await o.json() };
  const { cid, options } = await o.json();
  const r = await send('/api/register/verify', { method: 'POST', body: { cid, credential: await pk.attestation(options.challenge) } });
  const cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).filter(c => !/=$/.test(c)).join('; ');
  return { status: r.status, cookie, body: await r.json() };
}

describe('invites with sign-ups closed', () => {
  it('the owner makes a code, a friend signs up with it once, nobody gets in without one', async () => {
    const stub = env.DIRECTORY.get(env.DIRECTORY.idFromName('invites-test'));
    await runInDurableObject(stub, async (_obj, state) => {
      // First deploy: sign-ups open just long enough for the owner.
      const open = client(createApp({ sql: state.storage.sql, env: { ...env, INVITE_ONLY: '0' } }));
      const owner = await signUp(open, 'Jules');
      expect(owner.status).toBe(200);

      // Then closed, as wrangler.jsonc has it.
      const send = client(createApp({ sql: state.storage.sql, env: { ...env, INVITE_ONLY: '1' } }));
      expect((await signUp(send, 'Stranger')).body.code).toBe('invite');

      const made = await (await send('/api/admin/invites/new', { method: 'POST', cookie: owner.cookie, body: { note: 'Maxime' } })).json();
      expect(made.invite.code).toMatch(/^[0-9A-F]{16}$/);
      const listed = await (await send('/api/admin/invites', { cookie: owner.cookie })).json();
      expect(listed.invite_only).toBe(true);
      expect(listed.invites.map(i => i.code)).toContain(made.invite.code);

      const friend = await signUp(send, 'Maxime', made.invite.code.toLowerCase().toUpperCase());
      expect(friend.status).toBe(200);
      expect((await signUp(send, 'Third', made.invite.code)).body.code).toBe('invite');

      const people = await (await send('/api/admin/users', { cookie: owner.cookie })).json();
      expect(people.users.map(u => [u.name, u.admin, u.invitedBy])).toEqual([['Jules', true, null], ['Maxime', false, made.invite.code]]);
      const used = (await (await send('/api/admin/invites', { cookie: owner.cookie })).json()).invites[0];
      expect(used.usedByName).toBe('Maxime');
      expect((await send('/api/admin/invites/revoke', { method: 'POST', cookie: owner.cookie, body: { code: made.invite.code } })).status).toBe(400);

      // The friend is not an admin; nobody signed out gets the list.
      expect((await send('/api/admin/invites/new', { method: 'POST', cookie: friend.cookie, body: {} })).status).toBe(403);
      expect((await send('/api/admin/users')).status).toBe(401);
      // The activity log section loads without an error: empty, and marked off.
      expect(await (await send('/api/admin/audit?limit=50&cat=', { cookie: owner.cookie })).json()).toMatchObject({ events: [], enabled: false });

      // An unused code can be taken back.
      const spare = (await (await send('/api/admin/invites/new', { method: 'POST', cookie: owner.cookie, body: {} })).json()).invite.code;
      expect((await send('/api/admin/invites/revoke', { method: 'POST', cookie: owner.cookie, body: { code: spare } })).status).toBe(200);
      expect((await signUp(send, 'Late', spare)).body.code).toBe('invite');
    });
  });
});
