import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCitation, validateCitationMetadata } from '../src/utils/citations.js';

const completeBook = {
  source_type: 'book',
  authors: 'Doe, Jane; Smith, John',
  title: 'Research Methods',
  publication_year: 2020,
  publisher: 'Academic Press',
  metadata_verified: true,
  verified_fields: ['authors', 'title', 'publication_year', 'publisher']
};

test('APA citation uses only verified metadata present on the source', () => {
  const result = buildCitation(completeBook, 'apa');
  assert.equal(result.ok, true);
  assert.equal(result.status, 'ok');
  assert.equal(result.citation, 'Doe, J., & Smith, J. (2020). Research Methods. Academic Press.');
  assert.ok(result.used_fields.includes('authors'));
  assert.ok(!result.used_fields.includes('pages'));
});

test('catalog source without a publication year is incomplete, not assigned a guessed year', () => {
  const catalogSource = {
    source_type: 'book',
    authors: 'Doe, Jane',
    title: 'Catalog Book',
    publisher: 'Campus Press',
    publication_year: null,
    pages: null,
    metadata_verified: true,
    verified_fields: ['authors', 'title', 'publisher']
  };
  const result = buildCitation(catalogSource, 'apa');
  assert.equal(result.ok, false);
  assert.equal(result.status, 'incomplete_metadata');
  assert.ok(result.missing_fields.includes('publication_year'));
  assert.equal(result.citation, null);
  assert.ok(!/n\.d\.|unknown/i.test(result.message));
});

test('unverified user-entered metadata is refused', () => {
  const result = buildCitation(
    { ...completeBook, metadata_verified: false },
    'apa'
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 'incomplete_metadata');
  assert.ok(result.missing_fields.includes('metadata_verified'));
  assert.equal(result.citation, null);
});

test('field-level verification prevents citing an unverified year', () => {
  const source = {
    ...completeBook,
    verified_fields: ['authors', 'title', 'publisher']
  };
  const result = buildCitation(source, 'ieee');
  assert.equal(result.ok, false);
  assert.ok(result.missing_fields.includes('publication_year'));
  assert.equal(result.citation, null);
});

test('missing page numbers are reported and never fabricated', () => {
  const article = {
    source_type: 'article',
    authors: 'Doe, Jane',
    title: 'Article Title',
    publication_year: 2019,
    journal: 'Journal of Tests',
    volume: '12',
    pages: null,
    metadata_verified: true,
    verified_fields: ['authors', 'title', 'publication_year', 'journal', 'volume']
  };
  const result = buildCitation(article, 'mla');
  assert.equal(result.ok, false);
  assert.equal(result.status, 'incomplete_metadata');
  assert.ok(result.missing_fields.includes('pages'));
  assert.equal(result.citation, null);
});

test('verified page numbers are used verbatim', () => {
  const article = {
    source_type: 'article',
    authors: 'Doe, Jane',
    title: 'Article Title',
    publication_year: 2019,
    journal: 'Journal of Tests',
    volume: '12',
    pages: '10-20',
    metadata_verified: true,
    verified_fields: ['authors', 'title', 'publication_year', 'journal', 'pages']
  };
  const result = buildCitation(article, 'mla');
  assert.equal(result.ok, true);
  assert.match(result.citation, /pp\. 10-20/);
});

test('IEEE formatting preserves verified author names without adding data', () => {
  const result = buildCitation(completeBook, 'ieee');
  assert.equal(result.ok, true);
  assert.equal(result.citation, 'J. Doe, J. Smith, Research Methods, Academic Press, 2020.');
  assert.ok(!result.citation.includes('doi.org'));
});

test('unsupported styles are rejected explicitly', () => {
  const result = validateCitationMetadata(completeBook, 'chicago');
  assert.equal(result.ok, false);
  assert.equal(result.status, 'invalid_style');
  assert.deepEqual(result.missing_fields, []);
});

test('unverified DOI and URL are never appended to an otherwise valid citation', () => {
  const source = {
    ...completeBook,
    doi: '10.1234/example',
    url: 'https://example.test/book',
    verified_fields: ['authors', 'title', 'publication_year', 'publisher']
  };
  const result = buildCitation(source, 'apa');
  assert.equal(result.ok, true);
  assert.ok(!result.citation.includes('10.1234'));
  assert.ok(!result.citation.includes('example.test'));
  assert.ok(!result.used_fields.includes('doi'));
  assert.ok(!result.used_fields.includes('url'));
});

test('a verified DOI is appended and reported as a used field', () => {
  const source = {
    ...completeBook,
    doi: '10.1234/example',
    verified_fields: ['authors', 'title', 'publication_year', 'publisher', 'doi']
  };
  const result = buildCitation(source, 'apa');
  assert.equal(result.ok, true);
  assert.match(result.citation, /https:\/\/doi\.org\/10\.1234\/example/);
  assert.ok(result.used_fields.includes('doi'));
});

test('optional pages are omitted when they are present but unverified', () => {
  const source = {
    source_type: 'article',
    authors: 'Doe, Jane',
    title: 'Article Title',
    publication_year: 2019,
    journal: 'Journal of Tests',
    volume: '12',
    pages: '10-20',
    metadata_verified: true,
    verified_fields: ['authors', 'title', 'publication_year', 'journal', 'volume']
  };
  const result = buildCitation(source, 'apa');
  assert.equal(result.ok, true);
  assert.ok(!result.citation.includes('10-20'));
  assert.ok(!result.used_fields.includes('pages'));
});
