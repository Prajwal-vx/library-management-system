import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { escapeCell, toCsv } from '../src/utils/csv.js';
import {
  redactEventRegistration,
  redactGroupMember,
  redactGroupRequest
} from '../src/utils/redact.js';
import { getEvent } from '../src/services/event.service.js';
import { getGroup, listGroups } from '../src/services/group.service.js';
import { invalidateResetTokensForUser } from '../src/models/auth.model.js';
import { registerLimiter, globalLimiter } from '../src/middleware/rate-limit.js';
import app from '../src/app.js';
import { resetLinkFor } from '../src/services/mailer.js';

const backendDir = fileURLToPath(new URL('..', import.meta.url));

test('CSV cells cannot be interpreted as spreadsheet formulas', () => {
  assert.ok(escapeCell('=HYPERLINK("https://evil.example")').startsWith('"\'=HYPERLINK'));
  assert.ok(escapeCell('  +SUM(A1:A5)').startsWith('\''));
  assert.ok(escapeCell('@import').startsWith('\''));
  assert.ok(escapeCell('-1+1').startsWith('\''));
  assert.equal(escapeCell('A clean title'), 'A clean title');
  assert.equal(escapeCell('one,two'), '"one,two"');
  assert.equal(escapeCell('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCell(null), '');
  const csv = toCsv([{ name: '=cmd|calc' }], [{ label: 'Name', key: 'name' }]);
  assert.ok(csv.includes("'=cmd|calc"));
});

test('redaction helpers drop private fields but keep the fields the UI needs', () => {
  const registration = redactEventRegistration({
    id: 1, event_id: 2, user_id: 3, status: 'registered', user_name: 'Ada',
    user_email: 'ada@example.edu', membership_no: 'M-1', notes: 'private'
  });
  assert.equal(registration.user_id, 3);
  assert.equal(registration.status, 'registered');
  assert.equal(registration.user_email, undefined);
  assert.equal(registration.notes, undefined);

  const member = redactGroupMember({
    id: 1, group_id: 2, user_id: 3, role: 'leader', name: 'Ada',
    email: 'ada@example.edu', student_id: 'S-1', phone: '555-0100'
  });
  assert.equal(member.name, 'Ada');
  assert.equal(member.email, undefined);
  assert.equal(member.student_id, undefined);
  assert.equal(member.phone, undefined);

  const request = redactGroupRequest({
    id: 1, group_id: 2, book_id: 3, status: 'pending', requested_by_user_id: 4,
    requester_email: 'ada@example.edu', notes: 'private', borrower_member_id: 9
  });
  assert.equal(request.requested_by_user_id, 4);
  assert.equal(request.requester_email, undefined);
  assert.equal(request.notes, undefined);
});

const eventModel = {
  findEventById: async () => ({ id: 7, title: 'Info session', capacity: 20 }),
  listRegistrations: async () => [
    { id: 1, event_id: 7, user_id: 2, user_name: 'Alice', user_email: 'alice@example.edu', notes: 'a', status: 'registered' },
    { id: 2, event_id: 7, user_id: 9, user_name: 'Bob', user_email: 'bob@example.edu', notes: 'b', status: 'waitlisted' }
  ],
  listAnnouncements: async () => []
};

test('event detail hides other participants from members but not staff', async () => {
  const memberView = await getEvent(7, { id: 9, role: 'member' }, eventModel);
  assert.equal(memberView.registrations.length, 1);
  assert.equal(memberView.registrations[0].user_id, 9);
  assert.equal(memberView.registrations[0].user_name, undefined);
  assert.equal(memberView.registrations[0].notes, undefined);
  assert.equal(memberView.summary.total, 2);

  const staffView = await getEvent(7, { id: 1, role: 'librarian' }, eventModel);
  assert.equal(staffView.registrations.length, 2);
  assert.equal(staffView.registrations[0].user_email, 'alice@example.edu');
});

const groupModel = {
  findById: async (id) => ({ id, name: 'Readers' }),
  findMember: async (id, userId) => (userId === 9 ? { id: 1, group_id: id, user_id: 9, role: 'member' } : null),
  listMembers: async () => [
    { id: 1, group_id: 5, user_id: 9, role: 'leader', name: 'Bob', email: 'bob@example.edu', phone: '555-0100' }
  ],
  listRequestsForGroup: async () => [
    { id: 3, group_id: 5, book_id: 11, status: 'pending', requested_by_user_id: 9,
      requester_name: 'Bob', requester_email: 'bob@example.edu', notes: 'private' }
  ],
  listGroups: async () => [{ id: 5, name: 'Readers' }]
};

test('group detail is limited to members and redacts private fields', async () => {
  await assert.rejects(() => getGroup(5, { id: 4, role: 'member' }, groupModel), /not a member/);

  const memberView = await getGroup(5, { id: 9, role: 'member' }, groupModel);
  assert.equal(memberView.members[0].name, 'Bob');
  assert.equal(memberView.members[0].email, undefined);
  assert.equal(memberView.requests[0].notes, undefined);
  assert.equal(memberView.requests[0].requester_email, undefined);

  const staffView = await getGroup(5, { id: 1, role: 'admin' }, groupModel);
  assert.equal(staffView.members[0].email, 'bob@example.edu');
  assert.equal(staffView.requests[0].notes, 'private');

  const listed = await listGroups(9, { id: 9, role: 'member' }, groupModel);
  assert.equal(listed[0].members[0].phone, undefined);
});

test('a successful reset revokes every outstanding token for the account', async () => {
  const calls = [];
  const connection = {
    execute: async (sql, params) => { calls.push({ sql, params }); }
  };
  await invalidateResetTokensForUser(connection, 42);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /user_id = \?/);
  assert.match(calls[0].sql, /used_at IS NULL/);
  assert.doesNotMatch(calls[0].sql, /WHERE id = \?/);
  assert.deepEqual(calls[0].params, [42]);
});

test('reset links keep the token in the URL fragment', () => {
  const link = resetLinkFor('a/b+c');
  assert.match(link, /\/forgot-password#token=a%2Fb%2Bc$/);
  assert.equal(link.includes('?'), false);
});

test('public registration is rate limited and a global API backstop is installed', async () => {
  assert.equal(typeof registerLimiter, 'function');
  assert.equal(typeof globalLimiter, 'function');
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const statuses = [];
    for (let i = 0; i < 6; i += 1) {
      const response = await fetch(`${base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'x' })
      });
      statuses.push(response.status);
    }
    assert.deepEqual(statuses.slice(0, 5).map((status) => status === 400 || status === 201), [true, true, true, true, true]);
    assert.equal(statuses[5], 429);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('configuration fails closed without an explicit JWT secret', () => {
  const env = { ...process.env };
  delete env.JWT_SECRET;
  const result = spawnSync(process.execPath, ['-e', "import('./src/config/env.js').then(() => process.exit(0)).catch((error) => { console.error(error.message); process.exit(1); })"], {
    cwd: backendDir,
    env,
    encoding: 'utf8'
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Missing required environment variable: JWT_SECRET/);
});

test('production rejects placeholder JWT secrets and requires mail delivery config', () => {
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    JWT_SECRET: 'replace-with-a-long-random-secret',
    DB_USER: 'lms_user',
    DB_PASSWORD: 'not-a-real-password',
    CORS_ORIGIN: 'https://library.example'
  };
  delete env.SMTP_HOST;
  delete env.SMTP_USER;
  delete env.SMTP_PASSWORD;
  delete env.SMTP_FROM;
  delete env.PUBLIC_APP_URL;
  const code = "import('./src/config/env.js').then(() => process.exit(0)).catch((error) => { console.error(error.message); process.exit(1); })";
  const placeholder = spawnSync(process.execPath, ['-e', code], { cwd: backendDir, env, encoding: 'utf8' });
  assert.notEqual(placeholder.status, 0);
  assert.match(placeholder.stderr, /unique JWT_SECRET/);

  const missingMail = spawnSync(process.execPath, ['-e', code], {
    cwd: backendDir,
    env: { ...env, JWT_SECRET: 'a-unique-production-secret-of-at-least-32-characters' },
    encoding: 'utf8'
  });
  assert.notEqual(missingMail.status, 0);
  assert.match(missingMail.stderr, /SMTP_HOST/);
});
