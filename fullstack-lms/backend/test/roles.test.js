import test from 'node:test';
import assert from 'node:assert/strict';
import {
  requireAcademic,
  requireAdmin,
  requireFaculty,
  requireMemberOrFaculty,
  requireStaff,
  requireStaffOrFaculty,
  isAcademicRole,
  isStaffRole
} from '../src/middleware/roles.js';

function invoke(middleware, role) {
  return new Promise((resolve) => {
    middleware({ user: { role } }, {}, (error) => resolve(error));
  });
}

test('staff roles keep staff-only access', async () => {
  assert.equal(await invoke(requireStaff, 'admin'), undefined);
  assert.equal(await invoke(requireStaff, 'librarian'), undefined);
  assert.ok(await invoke(requireStaff, 'faculty'));
  assert.ok(await invoke(requireStaff, 'member'));
});

test('faculty can reach academic modules but not admin-only modules', async () => {
  assert.equal(await invoke(requireAcademic, 'faculty'), undefined);
  assert.equal(await invoke(requireStaffOrFaculty, 'faculty'), undefined);
  assert.ok(await invoke(requireAdmin, 'faculty'));
  assert.equal(await invoke(requireFaculty, 'faculty'), undefined);
});

test('staff, members, and faculty can reach learner workspaces', async () => {
  for (const role of ['admin', 'librarian', 'faculty', 'member']) {
    assert.equal(await invoke(requireMemberOrFaculty, role), undefined, `${role} should have learner access`);
  }
});

test('role predicates classify advanced roles correctly', () => {
  assert.equal(isStaffRole('librarian'), true);
  assert.equal(isStaffRole('faculty'), false);
  assert.equal(isAcademicRole('faculty'), true);
  assert.equal(isAcademicRole('member'), false);
});
