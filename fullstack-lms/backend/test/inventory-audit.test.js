import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeScanLines, MAX_SCAN_BATCH } from '../src/services/inventory-audit.service.js';

const inventory = () => [
  {
    copy_id: 101,
    book_id: 1,
    barcode: 'BK-001',
    title: 'Clean Code',
    shelf_id: 4,
    category_id: 2,
    status: 'available'
  },
  {
    copy_id: 102,
    book_id: 2,
    barcode: 'BK-002',
    title: 'Design Patterns',
    shelf_id: 4,
    category_id: 3,
    status: 'available'
  }
];

const scan = (overrides = {}) => ({
  id: 1,
  barcode: 'BK-001',
  shelf_id: 4,
  category_id: 2,
  ...overrides
});

test('analyzeScanLines reports catalogued copies that were not scanned as missing', () => {
  const result = analyzeScanLines([], inventory());
  const missing = result.findings.filter((finding) => finding.type === 'missing');
  assert.equal(missing.length, 2);
  assert.ok(missing.some((finding) => finding.key === 'missing:101'));
  assert.equal(result.summary.missing, 2);
  assert.equal(result.scannedCount, 0);
  assert.equal(result.inventoryCount, 2);
});

test('analyzeScanLines reports a copy found on the wrong shelf as misplaced', () => {
  const result = analyzeScanLines([scan({ shelf_id: 9 })], inventory());
  const misplaced = result.findings.find((finding) => finding.type === 'misplaced');
  assert.ok(misplaced);
  assert.equal(misplaced.copyId, 101);
  assert.equal(misplaced.key, 'misplaced:101');
  assert.equal(misplaced.expected.shelfId, 4);
  assert.equal(misplaced.observed.shelfId, 9);
});

test('analyzeScanLines reports the same barcode scanned more than once as duplicate', () => {
  const result = analyzeScanLines(
    [scan({ id: 1 }), scan({ id: 2 })],
    inventory()
  );
  const duplicates = result.findings.filter((finding) => finding.type === 'duplicate');
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].barcode, 'BK-001');
  assert.equal(duplicates[0].observed.occurrences, 2);
  assert.deepEqual(duplicates[0].observed.scanLineIds, [1, 2]);
  assert.equal(result.summary.duplicate, 1);
});

test('analyzeScanLines reports an incorrect category separately from shelf placement', () => {
  const result = analyzeScanLines([scan({ category_id: 99 })], inventory());
  const wrongCategory = result.findings.find((finding) => finding.type === 'wrong_category');
  assert.ok(wrongCategory);
  assert.equal(wrongCategory.copyId, 101);
  assert.equal(wrongCategory.key, 'wrong_category:101');
  assert.equal(wrongCategory.expected.categoryId, 2);
  assert.equal(wrongCategory.observed.categoryId, 99);
  assert.equal(result.findings.some((finding) => finding.type === 'misplaced'), false);
});

test('analyzeScanLines flags unknown barcodes and keeps a capped batch size', () => {
  const result = analyzeScanLines([scan({ barcode: 'UNKNOWN-1' })], inventory());
  assert.equal(result.findings.filter((finding) => finding.type === 'unrecognized').length, 1);
  assert.equal(result.summary.missing, 2);
  assert.equal(MAX_SCAN_BATCH, 500);
});
