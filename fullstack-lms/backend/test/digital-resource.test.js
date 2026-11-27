import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDigitalAccess } from '../src/services/digital-resource.service.js';

const NOW = new Date('2026-01-15T10:00:00Z');

const resource = (overrides = {}) => ({
  id: 7,
  title: 'Licensed Journal Bundle',
  status: 'active',
  ...overrides
});

const license = (overrides = {}) => ({
  id: 3,
  is_active: true,
  license_type: 'subscription',
  starts_at: '2025-01-01',
  expires_at: '2027-12-31',
  allowed_tiers: ['gold', 'platinum'],
  max_concurrent: 2,
  requires_viewer: true,
  ...overrides
});

const grants = (tier = 'gold') => [{ id: 9, status: 'active', tier }];

test('evaluateDigitalAccess allows an eligible member below the concurrent limit', () => {
  const result = evaluateDigitalAccess(resource(), license(), grants(), [{ id: 1 }], NOW);
  assert.equal(result.allowed, true);
  assert.equal(result.code, null);
  assert.equal(result.concurrent.active, 1);
  assert.equal(result.concurrent.limit, 2);
  assert.deepEqual(result.allowedTiers, ['gold', 'platinum']);
});

test('evaluateDigitalAccess denies access after the licence expires', () => {
  const result = evaluateDigitalAccess(
    resource(),
    license({ expires_at: '2025-01-01' }),
    grants(),
    [],
    NOW
  );
  assert.equal(result.allowed, false);
  assert.equal(result.code, 'LICENSE_EXPIRED');
});

test('evaluateDigitalAccess denies a membership tier not covered by the licence', () => {
  const result = evaluateDigitalAccess(resource(), license(), grants('new'), [], NOW);
  assert.equal(result.allowed, false);
  assert.equal(result.code, 'MEMBERSHIP_TIER_NOT_ALLOWED');
  assert.deepEqual(result.userTiers, ['new']);
});

test('evaluateDigitalAccess denies access when the concurrent viewer limit is reached', () => {
  const result = evaluateDigitalAccess(
    resource(),
    license({ max_concurrent: 2 }),
    grants(),
    [{ id: 1, expires_at: '2026-02-01' }, { id: 2, expires_at: '2026-02-01' }],
    NOW
  );
  assert.equal(result.allowed, false);
  assert.equal(result.code, 'CONCURRENT_LIMIT_REACHED');
  assert.equal(result.concurrent.active, 2);
});

test('evaluateDigitalAccess denies revoked grants, inactive licences and archived resources', () => {
  const revoked = evaluateDigitalAccess(
    resource(),
    license(),
    [{ status: 'revoked', tier: 'gold' }],
    [],
    NOW
  );
  assert.equal(revoked.code, 'NO_ACCESS_GRANT');

  const inactive = evaluateDigitalAccess(
    resource(),
    license({ is_active: false }),
    grants(),
    [],
    NOW
  );
  assert.equal(inactive.code, 'LICENSE_INACTIVE');

  const archived = evaluateDigitalAccess(
    resource({ status: 'archived' }),
    license(),
    grants(),
    [],
    NOW
  );
  assert.equal(archived.code, 'RESOURCE_ARCHIVED');
});
