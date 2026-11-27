import test from 'node:test';
import assert from 'node:assert/strict';
import { nextTicketStatus } from '../src/services/helpdesk.service.js';

test('helpdesk follows open -> assigned -> resolved -> closed', () => {
  assert.equal(nextTicketStatus('open', 'assign', 'librarian'), 'assigned');
  assert.equal(nextTicketStatus('assigned', 'resolve', 'admin'), 'resolved');
  assert.equal(nextTicketStatus('resolved', 'close', 'member'), 'closed');
});

test('members can confirm a resolution but cannot resolve a ticket', () => {
  assert.equal(nextTicketStatus('resolved', 'close', 'member'), 'closed');
  assert.throws(
    () => nextTicketStatus('assigned', 'resolve', 'member'),
    /Only library staff can resolve/
  );
  assert.throws(
    () => nextTicketStatus('open', 'assign', 'member'),
    /Only library staff can assign/
  );
});

test('invalid status transitions are rejected', () => {
  assert.throws(() => nextTicketStatus('open', 'resolve', 'librarian'), /Cannot resolve/);
  assert.throws(() => nextTicketStatus('assigned', 'close', 'librarian'), /Cannot close/);
  assert.throws(() => nextTicketStatus('closed', 'assign', 'admin'), /Cannot assign/);
});

test('reopen returns a resolved or closed ticket to assigned', () => {
  assert.equal(nextTicketStatus('resolved', 'reopen', 'member'), 'assigned');
  assert.equal(nextTicketStatus('closed', 'reopen', 'admin'), 'assigned');
  assert.throws(() => nextTicketStatus('assigned', 'reopen', 'librarian'), /Cannot reopen/);
});

test('unknown actions are rejected', () => {
  assert.throws(() => nextTicketStatus('open', 'archive', 'admin'), /Unknown ticket action/);
});
