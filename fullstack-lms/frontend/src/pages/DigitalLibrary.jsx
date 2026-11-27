import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  KeyRound,
  LibraryBig,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  X
} from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import {
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  Spinner,
  StatCard,
  StatusBadge
} from '../components/ui.jsx';
import { formatDate, formatDateTime, titleCase } from '../utils/format.js';

const TYPES = ['ebook', 'journal', 'research_paper', 'document'];
const EMPTY_RESOURCE = {
  title: '',
  resource_type: 'ebook',
  author: '',
  identifier: '',
  description: '',
  external_reference: '',
  published_year: ''
};
const EMPTY_LICENSE = {
  license_type: 'subscription',
  starts_at: '',
  expires_at: '',
  max_concurrent: '1',
  allowed_tiers: '',
  requires_viewer: true,
  is_active: true,
  terms_url: ''
};
const EMPTY_GRANT = { member_id: '', user_id: '', target_role: 'member', expires_at: '', notes: '' };

function extractRows(response) {
  const data = unwrap(response);
  const pagination = response?.pagination || data?.pagination || {};
  if (Array.isArray(data)) return { rows: data, pagination };
  if (Array.isArray(data?.rows)) return { rows: data.rows, pagination };
  return { rows: [], pagination };
}

function typeIcon(type) {
  if (type === 'ebook') return BookOpen;
  if (type === 'journal' || type === 'research_paper') return FileText;
  return LibraryBig;
}

function accessBadge(access) {
  if (!access) return <span className="text-xs text-ink-400">—</span>;
  if (access.allowed) return <StatusBadge status="active" label="Access allowed" />;
  return <span className="badge bg-red-100 text-red-700">{titleCase(access.code || 'denied')}</span>;
}

export default function DigitalLibrary() {
  const { isStaff } = useAuth();
  const { notify } = useToast();

  const [resources, setResources] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ q: '', resource_type: 'all', status: 'all', expiring: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [detailId, setDetailId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [viewer, setViewer] = useState(null);
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_RESOURCE);
  const [createErrors, setCreateErrors] = useState({});
  const [creating, setCreating] = useState(false);

  const [licenseOpen, setLicenseOpen] = useState(false);
  const [licenseForm, setLicenseForm] = useState(EMPTY_LICENSE);
  const [savingLicense, setSavingLicense] = useState(false);

  const [grantOpen, setGrantOpen] = useState(false);
  const [grantForm, setGrantForm] = useState(EMPTY_GRANT);
  const [grantErrors, setGrantErrors] = useState({});
  const [savingGrant, setSavingGrant] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api('/digital-resources', {
        params: {
          q: filters.q || undefined,
          resource_type: filters.resource_type === 'all' ? undefined : filters.resource_type,
          status: filters.status === 'all' ? undefined : filters.status,
          expiring: filters.expiring ? 'true' : undefined,
          page,
          limit: 20
        }
      });
      const result = extractRows(response);
      setResources(result.rows);
      setPagination(result.pagination);
    } catch (requestError) {
      setError(requestError.message);
      setResources([]);
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  const loadDetail = useCallback(async (id) => {
    setDetailLoading(true);
    try {
      const data = unwrap(await api(`/digital-resources/${id}`));
      setDetail(data);
    } catch (requestError) {
      notify(requestError.message, 'error');
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (detailId) loadDetail(detailId);
  }, [detailId, loadDetail]);

  const openResource = (row) => {
    setDetailId(row.id);
    setViewer(null);
    setViewerError('');
  };

  const closeDetail = () => {
    setDetailId(null);
    setDetail(null);
    setViewer(null);
    setViewerError('');
  };

  const submitCreate = async (event) => {
    event.preventDefault();
    const errors = {};
    if (!createForm.title.trim()) errors.title = 'A title is required.';
    if (createForm.published_year && !/^\d{4}$/.test(createForm.published_year)) errors.published_year = 'Enter a four-digit year.';
    setCreateErrors(errors);
    if (Object.keys(errors).length) return;

    setCreating(true);
    try {
      const created = unwrap(await api('/digital-resources', {
        method: 'POST',
        body: {
          title: createForm.title.trim(),
          resource_type: createForm.resource_type,
          author: createForm.author.trim() || null,
          identifier: createForm.identifier.trim() || null,
          description: createForm.description.trim() || null,
          external_reference: createForm.external_reference.trim() || null,
          published_year: createForm.published_year ? Number(createForm.published_year) : null
        }
      }));
      setCreateOpen(false);
      setCreateForm(EMPTY_RESOURCE);
      setCreateErrors({});
      notify(`Resource #${created?.id ?? ''} created.`, 'success');
      await load();
      openResource(created);
    } catch (requestError) {
      const fieldErrors = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setCreateErrors({ ...fieldErrors, form: requestError.message });
    } finally {
      setCreating(false);
    }
  };

  const submitLicense = async (event) => {
    event.preventDefault();
    setSavingLicense(true);
    try {
      const tiers = licenseForm.allowed_tiers
        .split(',')
        .map((tier) => tier.trim())
        .filter(Boolean);
      await api(`/digital-resources/${detailId}/license`, {
        method: 'POST',
        body: {
          license_type: licenseForm.license_type,
          starts_at: licenseForm.starts_at ? `${licenseForm.starts_at}T00:00:00Z` : null,
          expires_at: licenseForm.expires_at ? `${licenseForm.expires_at}T23:59:59Z` : null,
          max_concurrent: Number(licenseForm.max_concurrent) || 1,
          allowed_tiers: tiers,
          requires_viewer: licenseForm.requires_viewer,
          is_active: licenseForm.is_active,
          terms_url: licenseForm.terms_url.trim() || null
        }
      });
      setLicenseOpen(false);
      notify('Licence saved.', 'success');
      await Promise.all([loadDetail(detailId), load()]);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSavingLicense(false);
    }
  };

  const submitGrant = async (event) => {
    event.preventDefault();
    const errors = {};
    if (!grantForm.member_id && !grantForm.user_id && grantForm.target_role === 'none') {
      errors.target = 'Choose a member, a user, or a role.';
    }
    setGrantErrors(errors);
    if (Object.keys(errors).length) return;

    setSavingGrant(true);
    try {
      const body = { notes: grantForm.notes.trim() || null };
      if (grantForm.member_id) body.member_id = Number(grantForm.member_id);
      if (grantForm.user_id) body.user_id = Number(grantForm.user_id);
      if (grantForm.target_role && grantForm.target_role !== 'none') body.target_role = grantForm.target_role;
      if (grantForm.expires_at) body.expires_at = new Date(grantForm.expires_at).toISOString();
      await api(`/digital-resources/${detailId}/access`, { method: 'POST', body });
      setGrantOpen(false);
      setGrantForm(EMPTY_GRANT);
      setGrantErrors({});
      notify('Access grant created.', 'success');
      await loadDetail(detailId);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSavingGrant(false);
    }
  };

  const openViewer = async () => {
    if (!detailId) return;
    setViewerLoading(true);
    setViewerError('');
    try {
      const descriptor = unwrap(await api(`/digital-resources/${detailId}/viewer`));
      setViewer(descriptor);
    } catch (requestError) {
      setViewerError(requestError.message);
    } finally {
      setViewerLoading(false);
    }
  };

  const closeViewer = async () => {
    if (!viewer?.session_id) return;
    setViewerLoading(true);
    try {
      await api(`/digital-resources/sessions/${viewer.session_id}/close`, { method: 'POST' });
      setViewer(null);
      notify('Viewer session closed.', 'success');
      await loadDetail(detailId);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setViewerLoading(false);
    }
  };

  const expiringCount = resources.filter((row) => row.expires_at && new Date(String(row.expires_at).replace(' ', 'T')) < new Date(Date.now() + 30 * 86_400_000)).length;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Digital resources"
        title="Digital library"
        description="Catalogue legally licensed ebooks, journals, papers and documents. Membership tiers, licence expiry and concurrent viewer limits are enforced on the server. This app stores metadata only — no binary files or DRM."
        actions={
          <button type="button" className="btn-secondary min-h-11" onClick={load}>
            <RefreshCw size={16} aria-hidden="true" /> Refresh
          </button>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Resources" value={pagination.total || 0} icon={LibraryBig} />
        <StatCard label="Ebooks" value={resources.filter((row) => row.resource_type === 'ebook').length} icon={BookOpen} tone="blue" hint="On this page" />
        <StatCard label="Expiring soon" value={expiringCount} icon={CalendarClock} tone="amber" hint="Within 30 days" />
        <StatCard label="Content storage" value="External" icon={ShieldCheck} tone="green" hint="Metadata-only catalogue" />
      </div>

      <section className="surface-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-ink-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <LibraryBig size={18} className="text-brand-700" aria-hidden="true" />
            <h2 className="text-base font-bold text-ink-900">Licensed catalogue</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="relative">
              <span className="sr-only">Search resources</span>
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
              <input
                type="search"
                className="field-input min-h-10 pl-9"
                placeholder="Title, author, identifier"
                value={filters.q}
                onChange={(event) => { setFilters((current) => ({ ...current, q: event.target.value })); setPage(1); }}
              />
            </label>
            <select
              aria-label="Filter by type"
              className="field-input min-h-10 w-auto"
              value={filters.resource_type}
              onChange={(event) => { setFilters((current) => ({ ...current, resource_type: event.target.value })); setPage(1); }}
            >
              <option value="all">All types</option>
              {TYPES.map((type) => <option key={type} value={type}>{titleCase(type)}</option>)}
            </select>
            <select
              aria-label="Filter by status"
              className="field-input min-h-10 w-auto"
              value={filters.status}
              onChange={(event) => { setFilters((current) => ({ ...current, status: event.target.value })); setPage(1); }}
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
            {isStaff && (
              <button
                type="button"
                className="btn-primary min-h-10"
                onClick={() => { setCreateForm(EMPTY_RESOURCE); setCreateErrors({}); setCreateOpen(true); }}
              >
                <Plus size={16} aria-hidden="true" /> Add resource
              </button>
            )}
          </div>
        </div>
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <DataTable
            loading={loading}
            rows={resources}
            onRowClick={openResource}
            columns={[
              {
                label: 'Resource',
                key: 'title',
                render: (row) => {
                  const Icon = typeIcon(row.resource_type);
                  return (
                    <div className="flex items-center gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
                        <Icon size={17} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-ink-900">{row.title}</p>
                        <p className="text-xs text-ink-500">{row.author || 'Unknown author'}</p>
                      </div>
                    </div>
                  );
                }
              },
              { label: 'Type', key: 'resource_type', render: (row) => titleCase(row.resource_type) },
              { label: 'Licence', key: 'license_type', render: (row) => row.license_id ? titleCase(row.license_type) : 'Not configured' },
              { label: 'Expires', key: 'expires_at', render: (row) => formatDate(row.expires_at) },
              { label: 'Status', key: 'status', render: (row) => <StatusBadge status={row.status} /> }
            ]}
            emptyTitle="No digital resources"
            emptyDescription="Licensed titles added by staff will appear here."
            emptyIcon={LibraryBig}
          />
        )}
        <Pagination page={pagination.page || page} limit={pagination.limit || 20} total={pagination.total || 0} onPageChange={setPage} />
      </section>

      {detailId && (
        <section className="surface-card mt-6 p-5">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-ink-900">{detail?.title || `Resource #${detailId}`}</h2>
                {detail && <StatusBadge status={detail.status} />}
              </div>
              <p className="mt-1 text-xs text-ink-500">
                {detail?.author || 'Unknown author'} · {detail ? titleCase(detail.resource_type) : '—'}
                {detail?.publisher ? ` · ${detail.publisher}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary min-h-10" onClick={closeDetail}>
                <X size={16} aria-hidden="true" /> Close
              </button>
              {isStaff && (
                <>
                  <button
                    type="button"
                    className="btn-secondary min-h-10"
                    onClick={() => {
                      const license = detail?.license;
                      setLicenseForm({
                        ...EMPTY_LICENSE,
                        license_type: license?.license_type || 'subscription',
                        starts_at: license?.starts_at ? String(license.starts_at).slice(0, 10) : '',
                        expires_at: license?.expires_at ? String(license.expires_at).slice(0, 10) : '',
                        max_concurrent: String(license?.max_concurrent ?? 1),
                        allowed_tiers: Array.isArray(license?.allowed_tiers) ? license.allowed_tiers.join(', ') : '',
                        requires_viewer: license?.requires_viewer !== false,
                        is_active: license?.is_active !== false,
                        terms_url: license?.terms_url || ''
                      });
                      setLicenseOpen(true);
                    }}
                  >
                    <KeyRound size={16} aria-hidden="true" /> Licence
                  </button>
                  <button
                    type="button"
                    className="btn-secondary min-h-10"
                    onClick={() => { setGrantForm(EMPTY_GRANT); setGrantErrors({}); setGrantOpen(true); }}
                  >
                    <ShieldCheck size={16} aria-hidden="true" /> Grant access
                  </button>
                </>
              )}
              <button type="button" className="btn-primary min-h-10" onClick={openViewer} disabled={viewerLoading}>
                {viewerLoading ? <Spinner size={16} /> : <Eye size={16} aria-hidden="true" />} Open viewer
              </button>
            </div>
          </div>

          {detailLoading ? (
            <div className="p-5"><Spinner /></div>
          ) : detail ? (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-3">
                <div className="rounded-xl border border-ink-200 p-4">
                  <h3 className="text-sm font-bold text-ink-900">Catalogue metadata</h3>
                  <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                    <div><dt className="text-xs text-ink-500">Identifier</dt><dd className="font-medium text-ink-800">{detail.identifier || '—'}</dd></div>
                    <div><dt className="text-xs text-ink-500">Language</dt><dd className="font-medium text-ink-800">{detail.language || '—'}</dd></div>
                    <div><dt className="text-xs text-ink-500">Published</dt><dd className="font-medium text-ink-800">{detail.published_year || '—'}</dd></div>
                    <div><dt className="text-xs text-ink-500">Category</dt><dd className="font-medium text-ink-800">{detail.category_name || '—'}</dd></div>
                  </dl>
                  {detail.description && <p className="mt-3 text-sm leading-relaxed text-ink-600">{detail.description}</p>}
                  {detail.external_reference && (
                    <p className="mt-3 break-all text-xs text-ink-500">Vendor reference: <code>{detail.external_reference}</code></p>
                  )}
                </div>
                <div className="rounded-xl border border-ink-200 p-4">
                  <h3 className="text-sm font-bold text-ink-900">Licence and access</h3>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {accessBadge(detail.access)}
                    {detail.access?.code && <span className="text-xs text-ink-500">{titleCase(detail.access.code)}</span>}
                  </div>
                  <p className="mt-3 text-sm text-ink-700">
                    {detail.license
                      ? `${titleCase(detail.license.license_type)} licence, expires ${formatDate(detail.license.expires_at)}, max ${detail.license.max_concurrent} concurrent viewer${Number(detail.license.max_concurrent) === 1 ? '' : 's'}.`
                      : 'No licence has been configured for this resource yet.'}
                  </p>
                  {detail.license?.terms_url && (
                    <a className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline" href={detail.license.terms_url} target="_blank" rel="noreferrer">
                      Licence terms <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  )}
                  {detail.license?.allowed_tiers?.length > 0 && (
                    <p className="mt-2 text-xs text-ink-500">
                      Allowed tiers: {detail.license.allowed_tiers.map((tier) => titleCase(tier)).join(', ')}
                    </p>
                  )}
                  {isStaff && detail.grants?.length > 0 && (
                    <p className="mt-2 text-xs text-ink-500">Active grants on file: {detail.grants.length}</p>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-ink-200 p-4">
                <h3 className="text-sm font-bold text-ink-900">Secure viewer session</h3>
                {viewerError && <p className="mt-3 text-sm font-medium text-red-600" role="alert">{viewerError}</p>}
                {viewer ? (
                  <div className="mt-3 space-y-3">
                    <p className="text-sm font-semibold text-emerald-800">Session #{viewer.session_id} is open until {formatDateTime(viewer.expires_at)}.</p>
                    <div className="rounded-lg bg-ink-50 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Viewer token</p>
                      <code className="mt-1 block break-all text-xs text-ink-800">{viewer.token}</code>
                    </div>
                    <p className="text-xs text-ink-500">
                      Viewer route: <code>{viewer.viewer_url}</code>
                    </p>
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                      {viewer.notice}
                    </div>
                    <p className="text-xs text-ink-500">Mode: {viewer.mode} · Content delivery: {viewer.content_delivery}</p>
                    <button type="button" className="btn-secondary min-h-11" onClick={closeViewer} disabled={viewerLoading}>
                      <X size={16} aria-hidden="true" /> Close viewer session
                    </button>
                  </div>
                ) : (
                  <div className="mt-3">
                    <p className="text-sm leading-relaxed text-ink-600">
                      Opening the viewer issues a short-lived, server-issued token and returns safe catalogue metadata only. No file path, binary content or DRM is provided by this application.
                    </p>
                    <button type="button" className="btn-primary mt-4 min-h-11" onClick={openViewer} disabled={viewerLoading}>
                      {viewerLoading ? <Spinner size={16} /> : <Eye size={16} aria-hidden="true" />} Issue viewer token
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <EmptyState icon={LibraryBig} title="Resource unavailable" description="Select a resource from the catalogue to view its details." />
          )}
        </section>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add digital resource"
        description="Record catalogue metadata only. Licensed content must live in an external, authorised store."
        size="lg"
      >
        <form onSubmit={submitCreate} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title" htmlFor="dr-title" error={createErrors.title} required>
              <input id="dr-title" className="field-input min-h-11" value={createForm.title} onChange={(event) => setCreateForm((current) => ({ ...current, title: event.target.value }))} />
            </Field>
            <Field label="Type" htmlFor="dr-type">
              <select id="dr-type" className="field-input min-h-11" value={createForm.resource_type} onChange={(event) => setCreateForm((current) => ({ ...current, resource_type: event.target.value }))}>
                {TYPES.map((type) => <option key={type} value={type}>{titleCase(type)}</option>)}
              </select>
            </Field>
            <Field label="Author" htmlFor="dr-author">
              <input id="dr-author" className="field-input min-h-11" value={createForm.author} onChange={(event) => setCreateForm((current) => ({ ...current, author: event.target.value }))} />
            </Field>
            <Field label="Identifier (DOI/ISSN/ISBN)" htmlFor="dr-identifier">
              <input id="dr-identifier" className="field-input min-h-11" value={createForm.identifier} onChange={(event) => setCreateForm((current) => ({ ...current, identifier: event.target.value }))} />
            </Field>
            <Field label="Published year" htmlFor="dr-year" error={createErrors.published_year}>
              <input id="dr-year" type="number" min="1500" max="2100" className="field-input min-h-11" value={createForm.published_year} onChange={(event) => setCreateForm((current) => ({ ...current, published_year: event.target.value }))} />
            </Field>
            <Field label="External vendor reference" htmlFor="dr-reference" hint="Catalogue key only, never a local file path.">
              <input id="dr-reference" className="field-input min-h-11" value={createForm.external_reference} onChange={(event) => setCreateForm((current) => ({ ...current, external_reference: event.target.value }))} />
            </Field>
          </div>
          <Field label="Description" htmlFor="dr-description">
            <textarea id="dr-description" className="field-input min-h-24" value={createForm.description} onChange={(event) => setCreateForm((current) => ({ ...current, description: event.target.value }))} />
          </Field>
          {createErrors.form && <p className="text-sm font-medium text-red-600" role="alert">{createErrors.form}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary min-h-11" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary min-h-11" disabled={creating}>
              {creating ? <Spinner size={16} /> : <Plus size={16} aria-hidden="true" />} Add resource
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={licenseOpen} onClose={() => setLicenseOpen(false)} title="Edit licence" description="Expiry, tier restrictions and the concurrent viewer limit are enforced on every access check.">
        <form onSubmit={submitLicense} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Licence type" htmlFor="lic-type">
              <select id="lic-type" className="field-input min-h-11" value={licenseForm.license_type} onChange={(event) => setLicenseForm((current) => ({ ...current, license_type: event.target.value }))}>
                <option value="subscription">Subscription</option>
                <option value="perpetual">Perpetual</option>
                <option value="institutional">Institutional</option>
              </select>
            </Field>
            <Field label="Max concurrent viewers" htmlFor="lic-concurrent">
              <input id="lic-concurrent" type="number" min="1" max="100" className="field-input min-h-11" value={licenseForm.max_concurrent} onChange={(event) => setLicenseForm((current) => ({ ...current, max_concurrent: event.target.value }))} />
            </Field>
            <Field label="Starts at" htmlFor="lic-start">
              <input id="lic-start" type="date" className="field-input min-h-11" value={licenseForm.starts_at} onChange={(event) => setLicenseForm((current) => ({ ...current, starts_at: event.target.value }))} />
            </Field>
            <Field label="Expires at" htmlFor="lic-expiry">
              <input id="lic-expiry" type="date" className="field-input min-h-11" value={licenseForm.expires_at} onChange={(event) => setLicenseForm((current) => ({ ...current, expires_at: event.target.value }))} />
            </Field>
          </div>
          <Field label="Allowed tiers" htmlFor="lic-tiers" hint="Comma-separated. Leave blank to use the default staff, faculty and member tiers.">
            <input id="lic-tiers" className="field-input min-h-11" value={licenseForm.allowed_tiers} onChange={(event) => setLicenseForm((current) => ({ ...current, allowed_tiers: event.target.value }))} placeholder="gold, platinum" />
          </Field>
          <Field label="Terms URL" htmlFor="lic-terms">
            <input id="lic-terms" className="field-input min-h-11" value={licenseForm.terms_url} onChange={(event) => setLicenseForm((current) => ({ ...current, terms_url: event.target.value }))} placeholder="https://…" />
          </Field>
          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2 text-sm text-ink-700">
              <input type="checkbox" checked={licenseForm.is_active} onChange={(event) => setLicenseForm((current) => ({ ...current, is_active: event.target.checked }))} /> Active licence
            </label>
            <label className="flex items-center gap-2 text-sm text-ink-700">
              <input type="checkbox" checked={licenseForm.requires_viewer} onChange={(event) => setLicenseForm((current) => ({ ...current, requires_viewer: event.target.checked }))} /> Require secure viewer
            </label>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary min-h-11" onClick={() => setLicenseOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary min-h-11" disabled={savingLicense}>
              {savingLicense ? <Spinner size={16} /> : <KeyRound size={16} aria-hidden="true" />} Save licence
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={grantOpen} onClose={() => setGrantOpen(false)} title="Grant digital access" description="Scope access to one member, one user, or a role. Grants are checked alongside licence rules.">
        <form onSubmit={submitGrant} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Member ID" htmlFor="grant-member">
              <input id="grant-member" type="number" min="1" className="field-input min-h-11" value={grantForm.member_id} onChange={(event) => setGrantForm((current) => ({ ...current, member_id: event.target.value }))} />
            </Field>
            <Field label="User ID" htmlFor="grant-user">
              <input id="grant-user" type="number" min="1" className="field-input min-h-11" value={grantForm.user_id} onChange={(event) => setGrantForm((current) => ({ ...current, user_id: event.target.value }))} />
            </Field>
            <Field label="Role" htmlFor="grant-role">
              <select id="grant-role" className="field-input min-h-11" value={grantForm.target_role} onChange={(event) => setGrantForm((current) => ({ ...current, target_role: event.target.value }))}>
                <option value="none">No role</option>
                <option value="all">All roles</option>
                <option value="admin">Admin</option>
                <option value="librarian">Librarian</option>
                <option value="faculty">Faculty</option>
                <option value="member">Member</option>
              </select>
            </Field>
            <Field label="Grant expiry" htmlFor="grant-expiry">
              <input id="grant-expiry" type="datetime-local" className="field-input min-h-11" value={grantForm.expires_at} onChange={(event) => setGrantForm((current) => ({ ...current, expires_at: event.target.value }))} />
            </Field>
          </div>
          <Field label="Notes" htmlFor="grant-notes">
            <textarea id="grant-notes" className="field-input min-h-24" value={grantForm.notes} onChange={(event) => setGrantForm((current) => ({ ...current, notes: event.target.value }))} />
          </Field>
          {grantErrors.target && <p className="text-sm font-medium text-red-600" role="alert">{grantErrors.target}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary min-h-11" onClick={() => setGrantOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary min-h-11" disabled={savingGrant}>
              {savingGrant ? <Spinner size={16} /> : <ShieldCheck size={16} aria-hidden="true" />} Create grant
            </button>
          </div>
        </form>
      </Modal>

      <p className="mt-6 flex items-center gap-2 text-xs text-ink-500">
        <Download size={14} aria-hidden="true" />
        This catalogue manages licence metadata and viewer sessions only; document delivery requires an external licensed store.
      </p>
    </div>
  );
}
