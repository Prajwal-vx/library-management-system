/**
 * Pure citation helpers. These functions never guess bibliographic values:
 * every value placed into a citation must exist on the verified source record.
 */
export const CITATION_STYLES = ['apa', 'mla', 'ieee'];

const FIELD_ALIASES = {
  year: 'publication_year',
  publicationYear: 'publication_year',
  journal_name: 'journal'
};

const normalizeField = (field) => FIELD_ALIASES[field] || field;

const REQUIRED_FIELDS = {
  book: {
    apa: ['authors', 'title', 'publication_year', 'publisher'],
    mla: ['authors', 'title', 'publication_year', 'publisher'],
    ieee: ['authors', 'title', 'publication_year', 'publisher']
  },
  other: {
    apa: ['authors', 'title', 'publication_year', 'publisher'],
    mla: ['authors', 'title', 'publication_year', 'publisher'],
    ieee: ['authors', 'title', 'publication_year', 'publisher']
  },
  article: {
    apa: ['authors', 'title', 'publication_year', 'journal', 'volume'],
    mla: ['authors', 'title', 'publication_year', 'journal', 'pages'],
    ieee: ['authors', 'title', 'publication_year', 'journal', 'volume', 'pages']
  },
  web: {
    apa: ['authors', 'title', 'publication_year', 'url'],
    mla: ['authors', 'title', 'publication_year', 'url'],
    ieee: ['authors', 'title', 'publication_year', 'url']
  }
};

const hasValue = (value) => {
  if (value === undefined || value === null) return false;
  return String(value).trim().length > 0;
};

function splitAuthors(value) {
  return String(value)
    .split(/;|\|/)
    .map((author) => author.trim())
    .filter(Boolean);
}

function initials(name, style) {
  const parts = name.split(',').map((part) => part.trim()).filter(Boolean);
  if (style === 'mla' || parts.length < 2) return name;
  const [lastName, givenNames = ''] = parts;
  if (style === 'ieee') {
    const letters = givenNames.split(/[\s.-]+/).filter(Boolean).map((part) => `${part[0].toUpperCase()}.`);
    return `${letters.join(' ')} ${lastName}`.trim();
  }
  const firstInitial = givenNames[0] ? `${givenNames[0].toUpperCase()}.` : '';
  return firstInitial ? `${lastName}, ${firstInitial}` : lastName;
}

function joinAuthors(value, style) {
  const authors = splitAuthors(value).map((author) => initials(author, style));
  if (!authors.length) return '';
  if (authors.length === 1) return authors[0];
  const last = authors[authors.length - 1];
  const rest = authors.slice(0, -1);
  if (style === 'apa') return `${rest.join(', ')}, & ${last}`;
  if (style === 'ieee') return `${rest.join(', ')}, ${last}`;
  return `${rest.join(', ')} and ${last}`;
}

function verifiedFieldsFor(source) {
  if (!Array.isArray(source?.verified_fields)) return null;
  return source.verified_fields.map(normalizeField);
}

function canUse(source, field) {
  if (!hasValue(source?.[field])) return false;
  const verified = verifiedFieldsFor(source);
  return !verified || verified.includes(field);
}

function doiSuffix(source) {
  if (!canUse(source, 'doi')) return '';
  const doi = String(source.doi).trim();
  return /^https?:\/\//i.test(doi) ? doi : `https://doi.org/${doi}`;
}

function incomplete(source, style, fields, message) {
  return {
    ok: false,
    status: 'incomplete_metadata',
    code: 'INCOMPLETE_METADATA',
    style,
    citation: null,
    missing_fields: [...new Set(fields)].sort(),
    message: message || `Citation cannot be generated: missing ${[...new Set(fields)].sort().join(', ')}`
  };
}

/**
 * Validate that a source has only verified, present metadata required by a style.
 * Returns { ok: true } or the explicit incomplete_metadata result.
 */
export function validateCitationMetadata(source, style = 'apa') {
  const normalizedStyle = String(style).toLowerCase();
  if (!CITATION_STYLES.includes(normalizedStyle)) {
    return {
      ok: false,
      status: 'invalid_style',
      code: 'INVALID_CITATION_STYLE',
      style: normalizedStyle,
      citation: null,
      missing_fields: [],
      message: `Unsupported citation style: ${style}`
    };
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return incomplete(source, normalizedStyle, ['source'], 'Citation source is not available');
  }

  const type = ['book', 'article', 'web', 'other'].includes(source.source_type) ? source.source_type : 'other';
  const required = [...(REQUIRED_FIELDS[type]?.[normalizedStyle] || [])];

  if (source.metadata_verified !== true) {
    return incomplete(source, normalizedStyle, [...required, 'metadata_verified'], 'Source metadata is not verified');
  }

  const verifiedFields = Array.isArray(source.verified_fields)
    ? source.verified_fields.map(normalizeField)
    : null;

  const missing = [];
  for (const field of required) {
    if (!hasValue(source[field])) missing.push(field);
    else if (verifiedFields && !verifiedFields.includes(field)) missing.push(field);
  }
  if (missing.length) {
    return incomplete(source, normalizedStyle, missing, `Citation cannot be generated: missing or unverified ${missing.join(', ')}`);
  }
  return { ok: true, style: normalizedStyle, type, required };
}

function formatCitation(source, style, type) {
  const authors = joinAuthors(source.authors, style);
  const title = String(source.title).trim();
  const year = String(source.publication_year).trim();

  const withExtras = (base) => {
    const doi = doiSuffix(source);
    const url = canUse(source, 'url') ? String(source.url).trim() : '';
    const additions = [doi, url && doi !== url ? url : ''].filter(Boolean);
    return additions.length ? `${base} ${additions.join(' ')}` : base;
  };

  if (type === 'article') {
    const journal = String(source.journal).trim();
    const volume = canUse(source, 'volume') ? String(source.volume).trim() : '';
    const issue = canUse(source, 'issue') ? String(source.issue).trim() : '';
    const pages = canUse(source, 'pages') ? String(source.pages).trim() : '';

    if (style === 'apa') {
      const container = `${journal}${volume ? `, ${volume}` : ''}${issue ? `(${issue})` : ''}${pages ? `, ${pages}` : ''}.`;
      return withExtras(`${authors} (${year}). ${title}. ${container}`);
    }
    if (style === 'mla') {
      return withExtras(`${authors}. "${title}." ${journal}${volume ? `, vol. ${volume}` : ''}${issue ? `, no. ${issue}` : ''}${pages ? `, pp. ${pages}` : ''}, ${year}.`);
    }
    return withExtras(`${authors}, "${title}," ${journal}${volume ? `, vol. ${volume}` : ''}${issue ? `, no. ${issue}` : ''}${pages ? `, pp. ${pages}` : ''}, ${year}.`);
  }

  if (type === 'web') {
    const url = canUse(source, 'url') ? String(source.url).trim() : '';
    const doi = doiSuffix(source);
    const extra = doi ? ` ${doi}` : '';
    if (style === 'apa') return `${authors} (${year}). ${title}. ${url}${extra}`;
    if (style === 'mla') return `${authors}. "${title}." ${url}${extra}, ${year}.`;
    return `${authors}, "${title}," ${url}${extra}, ${year}.`;
  }

  const publisher = String(source.publisher).trim();
  if (style === 'apa') return withExtras(`${authors} (${year}). ${title}. ${publisher}.`);
  if (style === 'mla') return withExtras(`${authors}. ${title}. ${publisher}, ${year}.`);
  return withExtras(`${authors}, ${title}, ${publisher}, ${year}.`);
}

/**
 * Pure course-progress aggregation (kept here so tests need no database drivers).
 */
export function summarizeReadingProgress(rows = []) {
  const total = rows.length;
  const completed = rows.filter((row) => row.progress_status === 'completed').length;
  const inProgress = rows.filter((row) => row.progress_status === 'in_progress').length;
  return {
    total,
    completed,
    in_progress: inProgress,
    available: rows.filter((row) => row.is_available).length,
    completion_percent: total ? Math.round((completed / total) * 100) : 0
  };
}

/**
 * Pure inter-library lending policy evaluation.
 * Denies anything not explicitly permitted by an active policy and active consortium memberships.
 */
export function evaluateSharingPolicy({
  policies = [],
  memberships = [],
  ownerInstitutionId,
  requesterInstitutionId,
  loanDays,
  items = 1,
  at = new Date(),
  wantsTransfer = false
} = {}) {
  const deny = (reason, extra = {}) => ({ allowed: false, reason, policy_id: null, ...extra });
  const ownerId = Number(ownerInstitutionId);
  const requesterId = Number(requesterInstitutionId);
  const days = Number(loanDays);
  const count = Number(items);

  if (!Number.isInteger(ownerId) || !Number.isInteger(requesterId) || ownerId < 1 || requesterId < 1) {
    return deny('invalid_institutions');
  }
  if (ownerId === requesterId) return deny('same_institution');
  if (!Number.isInteger(days) || days < 1) return deny('invalid_loan_period');
  if (!Number.isInteger(count) || count < 1) return deny('invalid_item_count');

  const now = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(now.getTime())) return deny('invalid_date');

  const isActive = (membership) =>
    membership?.status === 'active' &&
    (!membership.expires_at || new Date(membership.expires_at) >= now);
  const hasMembership = (institutionId, consortiumName) =>
    memberships.some(
      (membership) =>
        Number(membership.institution_id) === institutionId &&
        membership.consortium_name === consortiumName &&
        isActive(membership)
    );

  const applicable = policies.filter(
    (policy) =>
      policy?.status === 'active' &&
      Number(policy.institution_id) === ownerId &&
      (!policy.allowed_institution_id || Number(policy.allowed_institution_id) === requesterId)
  );
  if (!applicable.length) return deny('no_active_policy');

  const consortiumPolicies = applicable.filter((policy) => policy.consortium_name);
  const openPolicies = applicable.filter((policy) => !policy.consortium_name);
  const authorizedConsortiumPolicies = consortiumPolicies.filter(
    (policy) => hasMembership(ownerId, policy.consortium_name) && hasMembership(requesterId, policy.consortium_name)
  );
  const candidates = [...openPolicies, ...authorizedConsortiumPolicies];
  if (!candidates.length) {
    return deny(consortiumPolicies.length ? 'institution_not_authorized' : 'no_active_policy');
  }

  const withCaps = candidates.map((policy) => ({
    policy,
    effectiveLoanDays: Math.min(days, Number(policy.max_loan_days))
  }));
  const withinLoan = withCaps.filter((entry) => days <= Number(entry.policy.max_loan_days));
  if (!withinLoan.length) {
    const smallestCap = Math.min(...withCaps.map((entry) => Number(entry.policy.max_loan_days)));
    return deny('loan_period_exceeded', { max_loan_days: smallestCap, policy_id: withCaps[0].policy.id ?? null });
  }
  const withinItems = withinLoan.filter((entry) => count <= Number(entry.policy.max_items));
  if (!withinItems.length) {
    const smallestCap = Math.min(...withinLoan.map((entry) => Number(entry.policy.max_items)));
    return deny('item_limit_exceeded', { max_items: smallestCap, policy_id: withinLoan[0].policy.id ?? null });
  }

  const chosen = withinItems.sort(
    (a, b) => a.effectiveLoanDays - b.effectiveLoanDays || Number(a.policy.id || 0) - Number(b.policy.id || 0)
  )[0];
  if (wantsTransfer && !chosen.policy.allows_transfers) {
    return deny('transfers_not_allowed', { policy_id: chosen.policy.id ?? null });
  }

  return {
    allowed: true,
    reason: 'allowed',
    policy_id: chosen.policy.id ?? null,
    max_loan_days: Number(chosen.policy.max_loan_days),
    max_items: Number(chosen.policy.max_items),
    effective_loan_days: chosen.effectiveLoanDays,
    allows_transfers: Boolean(chosen.policy.allows_transfers),
    requires_verification: Boolean(chosen.policy.requires_verification)
  };
}

/**
 * Build a citation from verified metadata only.
 * Returns { ok: true, style, status: 'ok', citation, used_fields }
 * or an explicit { ok: false, status: 'incomplete_metadata', missing_fields } result.
 */
export function buildCitation(source, style = 'apa') {
  const check = validateCitationMetadata(source, style);
  if (!check.ok) return check;
  const usedFields = new Set([
    'authors',
    'title',
    'publication_year',
    ...REQUIRED_FIELDS[check.type][check.style]
  ]);
  if (canUse(source, 'doi')) usedFields.add('doi');
  if (canUse(source, 'url')) usedFields.add('url');
  if (check.type === 'article') {
    if (canUse(source, 'volume')) usedFields.add('volume');
    if (canUse(source, 'issue')) usedFields.add('issue');
    if (canUse(source, 'pages')) usedFields.add('pages');
  }
  return {
    ok: true,
    status: 'ok',
    style: check.style,
    citation: formatCitation(source, check.style, check.type),
    used_fields: [...usedFields]
  };
}
