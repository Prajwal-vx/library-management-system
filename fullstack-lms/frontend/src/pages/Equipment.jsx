import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  ClipboardList,
  Laptop,
  Package,
  Plus,
  RotateCcw,
  Tags,
  Wrench
} from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { ErrorState, Field, PageHeader, SearchField, Spinner, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatDate, formatDateTime, titleCase } from '../utils/format.js';

const EMPTY_CATEGORY = { name: '', description: '', icon: '' };
const EMPTY_ASSET = {
  asset_tag: '',
  category_id: '',
  name: '',
  model: '',
  serial_number: '',
  condition_grade: 'good',
  status: 'available',
  location: '',
  notes: '',
  acquired_at: ''
};
const EMPTY_ISSUE = { user_id: '', member_id: '', due_at: '', issue_condition: 'good', notes: '' };
const EMPTY_RETURN = { return_condition: 'good', notes: '' };

const TABS = [
  { id: 'assets', label: 'Assets' },
  { id: 'loans', label: 'Loans' },
  { id: 'overdue', label: 'Overdue' }
];

const ASSET_STATUSES = ['available', 'issued', 'maintenance', 'retired', 'lost'];
const LOAN_STATUSES = ['active', 'returned', 'overdue', 'lost', 'cancelled'];

export default function Equipment() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [tab, setTab] = useState('assets');
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ q: '', status: '', category_id: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [categories, setCategories] = useState([]);
  const [overdue, setOverdue] = useState([]);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [categoryForm, setCategoryForm] = useState(EMPTY_CATEGORY);
  const [assetOpen, setAssetOpen] = useState(false);
  const [assetForm, setAssetForm] = useState(EMPTY_ASSET);
  const [issueTarget, setIssueTarget] = useState(null);
  const [issueForm, setIssueForm] = useState(EMPTY_ISSUE);
  const [returnTarget, setReturnTarget] = useState(null);
  const [returnForm, setReturnForm] = useState(EMPTY_RETURN);
  const [historyTarget, setHistoryTarget] = useState(null);
  const [historyRows, setHistoryRows] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const loadCategories = useCallback(async () => {
    try {
      setCategories(unwrap(await api('/equipment/categories', { params: { limit: 100 } })) || []);
    } catch {
      setCategories([]);
    }
  }, []);

  const loadOverdue = useCallback(async () => {
    if (!isStaff) {
      setOverdue([]);
      return;
    }
    try {
      setOverdue(unwrap(await api('/equipment/overdue')) || []);
    } catch {
      setOverdue([]);
    }
  }, [isStaff]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const path = { assets: '/equipment/assets', loans: '/equipment/loans', overdue: '/equipment/overdue' }[tab];
    try {
      if (tab === 'overdue') {
        setRows(overdue);
        setPagination({ page: 1, limit: overdue.length || 20, total: overdue.length });
        return;
      }
      const response = await api(path, {
        params: {
          q: debouncedQuery,
          status: filters.status,
          category_id: tab === 'assets' ? filters.category_id : undefined,
          page,
          limit: 20
        }
      });
      setRows(unwrap(response) || []);
      setPagination(response.pagination || { page, limit: 20, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [tab, debouncedQuery, filters.status, filters.category_id, page, overdue]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadCategories();
    loadOverdue();
  }, [loadCategories, loadOverdue]);

  const reloadAll = async () => {
    await Promise.all([load(), loadCategories(), loadOverdue()]);
  };

  const openCategory = () => {
    setCategoryForm(EMPTY_CATEGORY);
    setCategoryOpen(true);
  };

  const submitCategory = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api('/equipment/categories', {
        method: 'POST',
        body: {
          name: categoryForm.name.trim(),
          description: categoryForm.description.trim() || null,
          icon: categoryForm.icon.trim() || null
        }
      });
      notify('Equipment category added.', 'success');
      setCategoryOpen(false);
      await reloadAll();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const openAsset = () => {
    setAssetForm({ ...EMPTY_ASSET, category_id: categories[0]?.id || '' });
    setAssetOpen(true);
  };

  const submitAsset = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api('/equipment/assets', {
        method: 'POST',
        body: {
          asset_tag: assetForm.asset_tag.trim(),
          category_id: Number(assetForm.category_id),
          name: assetForm.name.trim(),
          model: assetForm.model.trim() || null,
          serial_number: assetForm.serial_number.trim() || null,
          condition_grade: assetForm.condition_grade,
          status: assetForm.status,
          location: assetForm.location.trim() || null,
          notes: assetForm.notes.trim() || null,
          acquired_at: assetForm.acquired_at || null
        }
      });
      notify('Equipment asset added.', 'success');
      setAssetOpen(false);
      await reloadAll();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const openIssue = (row) => {
    setIssueTarget(row);
    setIssueForm({ ...EMPTY_ISSUE, issue_condition: row.condition_grade || 'good' });
  };

  const submitIssue = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api(`/equipment/assets/${issueTarget.id}/issue`, {
        method: 'POST',
        body: {
          user_id: issueForm.user_id ? Number(issueForm.user_id) : null,
          member_id: issueForm.member_id ? Number(issueForm.member_id) : null,
          due_at: issueForm.due_at || null,
          issue_condition: issueForm.issue_condition,
          notes: issueForm.notes.trim() || null
        }
      });
      notify('Equipment issued.', 'success');
      setIssueTarget(null);
      await reloadAll();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const submitReturn = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api(`/equipment/loans/${returnTarget.id}/return`, {
        method: 'POST',
        body: {
          return_condition: returnForm.return_condition,
          notes: returnForm.notes.trim() || null
        }
      });
      notify('Equipment returned.', 'success');
      setReturnTarget(null);
      await reloadAll();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const openHistory = async (row) => {
    setHistoryTarget(row);
    setHistoryRows([]);
    try {
      setHistoryRows(unwrap(await api(`/equipment/assets/${row.id}/history`)) || []);
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  };

  const columns = useMemo(() => {
    if (tab === 'loans' || tab === 'overdue') {
      return [
        {
          key: 'asset',
          label: 'Asset',
          render: (row) => (
            <div className="min-w-0">
              <p className="font-bold text-ink-900">{row.asset_name}</p>
              <p className="font-mono text-xs text-ink-500">{row.asset_tag}</p>
            </div>
          )
        },
        {
          key: 'borrower',
          label: 'Borrower',
          render: (row) => (
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink-800">{row.borrower_name}</p>
              <p className="text-xs text-ink-500">{row.borrower_email}</p>
            </div>
          )
        },
        { key: 'issued_at', label: 'Issued', render: (row) => formatDateTime(row.issued_at) },
        { key: 'due_at', label: 'Due', render: (row) => formatDateTime(row.due_at) },
        {
          key: 'state',
          label: 'State',
          render: (row) => <StatusBadge status={row.due_state || row.status} />
        },
        {
          key: 'fee',
          label: 'Est. fee',
          render: (row) => (Number(row.estimated_fee) > 0 ? `$${Number(row.estimated_fee).toFixed(2)}` : '—')
        },
        ...(isStaff && tab !== 'overdue'
          ? [
              {
                key: 'actions',
                label: 'Actions',
                headerClassName: 'text-right',
                className: 'text-right',
                render: (row) =>
                  row.status === 'active' ? (
                    <button
                      type="button"
                      className="btn-secondary min-h-9 px-3"
                      onClick={() => {
                        setReturnTarget(row);
                        setReturnForm(EMPTY_RETURN);
                      }}
                    >
                      <RotateCcw size={15} aria-hidden="true" />
                      Return
                    </button>
                  ) : (
                    '—'
                  )
              }
            ]
          : [])
      ];
    }
    return [
      {
        key: 'asset',
        label: 'Asset',
        render: (row) => (
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-bold text-ink-900">{row.name}</p>
              {row.model && <span className="text-xs text-ink-500">{row.model}</span>}
            </div>
            <p className="font-mono text-xs text-ink-500">{row.asset_tag}</p>
            {row.serial_number && <p className="text-xs text-ink-400">S/N {row.serial_number}</p>}
          </div>
        )
      },
      { key: 'category_name', label: 'Category', render: (row) => row.category_name || '—' },
      { key: 'condition_grade', label: 'Condition', render: (row) => <StatusBadge status={row.condition_grade} /> },
      { key: 'status', label: 'Availability', render: (row) => <StatusBadge status={row.status} /> },
      { key: 'location', label: 'Location', render: (row) => row.location || '—' },
      {
        key: 'due',
        label: 'Current due',
        render: (row) => (row.active_due_at ? formatDateTime(row.active_due_at) : '—')
      },
      {
        key: 'actions',
        label: 'Actions',
        headerClassName: 'text-right',
        className: 'text-right',
        render: (row) => (
          <div className="flex justify-end gap-1">
            <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => openHistory(row)} title="Borrowing history">
              <ClipboardList size={17} aria-hidden="true" />
            </button>
            {isStaff && row.status === 'available' && (
              <button
                type="button"
                className="btn-secondary min-h-9 px-3 text-xs"
                onClick={() => openIssue(row)}
              >
                Issue
              </button>
            )}
          </div>
        )
      }
    ];
  }, [tab, isStaff]);

  const availableCount = rows.filter((row) => row.status === 'available').length;
  const activeLoanCount = rows.filter((row) => row.status === 'active').length;

  return (
    <div>
      <PageHeader
        eyebrow="Learning resources"
        title="Equipment lending"
        description="Track laptops, tablets, calculators, projectors and accessories from issue to return."
        actions={
          isStaff && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary" onClick={openCategory}>
                <Tags size={17} aria-hidden="true" />
                New category
              </button>
              <button type="button" className="btn-primary" onClick={openAsset}>
                <Plus size={17} aria-hidden="true" />
                Add asset
              </button>
            </div>
          )
        }
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Assets" value={pagination.total || 0} icon={Box} tone="brand" />
        <StatCard label="Available on page" value={availableCount} icon={Package} tone="green" />
        <StatCard label="Active loans on page" value={activeLoanCount} icon={Laptop} tone="blue" />
        <StatCard label="Overdue" value={overdue.length} icon={AlertTriangle} tone="red" />
      </div>

      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Equipment sections">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => {
              setTab(item.id);
              setPage(1);
            }}
            className={`min-h-10 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === item.id
                ? 'bg-brand-700 text-white'
                : 'border border-ink-200 bg-white text-ink-700 hover:bg-ink-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {isStaff && tab === 'assets' && (
        <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Categories</p>
          <div className="flex flex-wrap gap-2">
            {categories.map((category) => (
              <span key={category.id} className="badge bg-brand-50 text-brand-800">
                {category.name}
              </span>
            ))}
            {!categories.length && <span className="text-xs text-ink-500">No categories yet.</span>}
          </div>
        </div>
      )}

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        {tab !== 'overdue' && (
          <SearchField
            value={filters.q}
            onChange={(value) => {
              setFilters((current) => ({ ...current, q: value }));
              setPage(1);
            }}
            placeholder={tab === 'assets' ? 'Search assets or tags' : 'Search asset or borrower'}
            className="sm:max-w-xs"
          />
        )}
        {tab !== 'overdue' && (
          <select
            className="field-input sm:w-48"
            aria-label="Filter by status"
            value={filters.status}
            onChange={(event) => {
              setFilters((current) => ({ ...current, status: event.target.value }));
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {(tab === 'assets' ? ASSET_STATUSES : LOAN_STATUSES).map((status) => (
              <option key={status} value={status}>
                {titleCase(status)}
              </option>
            ))}
          </select>
        )}
        {tab === 'assets' && (
          <select
            className="field-input sm:w-48"
            aria-label="Filter by category"
            value={filters.category_id}
            onChange={(event) => {
              setFilters((current) => ({ ...current, category_id: event.target.value }));
              setPage(1);
            }}
          >
            <option value="">All categories</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        )}
        {tab === 'overdue' && (
          <p className="flex items-center gap-2 text-sm text-ink-600">
            <Wrench size={16} aria-hidden="true" />
            Active loans past their grace period.
          </p>
        )}
      </div>

      <div className="surface-card overflow-hidden">
        {error && tab !== 'overdue' ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={rows}
              loading={loading}
              emptyTitle={
                { assets: 'No equipment assets', loans: 'No loans found', overdue: 'Nothing overdue' }[tab]
              }
              emptyDescription={
                tab === 'overdue'
                  ? 'Great — every active loan is within its due date.'
                  : 'Adjust the filters or add a record to get started.'
              }
              emptyIcon={tab === 'overdue' ? AlertTriangle : Laptop}
            />
            {!loading && tab !== 'overdue' && (
              <Pagination
                page={pagination.page || page}
                limit={pagination.limit || 20}
                total={pagination.total || 0}
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </div>

      <Modal open={categoryOpen} onClose={() => setCategoryOpen(false)} title="New equipment category" size="md">
        <form onSubmit={submitCategory} className="space-y-4">
          <Field label="Name" htmlFor="category-name" required>
            <input
              id="category-name"
              className="field-input"
              value={categoryForm.name}
              onChange={(event) => setCategoryForm({ ...categoryForm, name: event.target.value })}
            />
          </Field>
          <Field label="Description" htmlFor="category-description">
            <textarea
              id="category-description"
              rows={3}
              className="field-input resize-y"
              value={categoryForm.description}
              onChange={(event) => setCategoryForm({ ...categoryForm, description: event.target.value })}
            />
          </Field>
          <Field label="Icon name" htmlFor="category-icon" hint="Optional lucide icon identifier.">
            <input
              id="category-icon"
              className="field-input"
              value={categoryForm.icon}
              onChange={(event) => setCategoryForm({ ...categoryForm, icon: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setCategoryOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Add category
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={assetOpen} onClose={() => setAssetOpen(false)} title="Add equipment asset" size="lg">
        <form onSubmit={submitAsset} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Asset tag" htmlFor="asset-tag" required>
              <input
                id="asset-tag"
                className="field-input"
                value={assetForm.asset_tag}
                onChange={(event) => setAssetForm({ ...assetForm, asset_tag: event.target.value })}
              />
            </Field>
            <Field label="Category" htmlFor="asset-category" required>
              <select
                id="asset-category"
                className="field-input"
                value={assetForm.category_id}
                onChange={(event) => setAssetForm({ ...assetForm, category_id: event.target.value })}
              >
                <option value="">Select a category</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Name" htmlFor="asset-name" required>
              <input
                id="asset-name"
                className="field-input"
                value={assetForm.name}
                onChange={(event) => setAssetForm({ ...assetForm, name: event.target.value })}
              />
            </Field>
            <Field label="Model" htmlFor="asset-model">
              <input
                id="asset-model"
                className="field-input"
                value={assetForm.model}
                onChange={(event) => setAssetForm({ ...assetForm, model: event.target.value })}
              />
            </Field>
            <Field label="Serial number" htmlFor="asset-serial">
              <input
                id="asset-serial"
                className="field-input"
                value={assetForm.serial_number}
                onChange={(event) => setAssetForm({ ...assetForm, serial_number: event.target.value })}
              />
            </Field>
            <Field label="Location" htmlFor="asset-location">
              <input
                id="asset-location"
                className="field-input"
                value={assetForm.location}
                onChange={(event) => setAssetForm({ ...assetForm, location: event.target.value })}
              />
            </Field>
            <Field label="Condition" htmlFor="asset-condition">
              <select
                id="asset-condition"
                className="field-input"
                value={assetForm.condition_grade}
                onChange={(event) => setAssetForm({ ...assetForm, condition_grade: event.target.value })}
              >
                {['new', 'good', 'worn', 'damaged'].map((grade) => (
                  <option key={grade} value={grade}>
                    {titleCase(grade)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Status" htmlFor="asset-status">
              <select
                id="asset-status"
                className="field-input"
                value={assetForm.status}
                onChange={(event) => setAssetForm({ ...assetForm, status: event.target.value })}
              >
                {['available', 'maintenance', 'retired'].map((status) => (
                  <option key={status} value={status}>
                    {titleCase(status)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Acquired at" htmlFor="asset-acquired">
              <input
                id="asset-acquired"
                type="date"
                className="field-input"
                value={assetForm.acquired_at}
                onChange={(event) => setAssetForm({ ...assetForm, acquired_at: event.target.value })}
              />
            </Field>
          </div>
          <Field label="Notes" htmlFor="asset-notes">
            <textarea
              id="asset-notes"
              rows={2}
              className="field-input resize-y"
              value={assetForm.notes}
              onChange={(event) => setAssetForm({ ...assetForm, notes: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setAssetOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Add asset
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(issueTarget)}
        onClose={() => setIssueTarget(null)}
        title="Issue equipment"
        description={issueTarget ? `${issueTarget.name} · ${issueTarget.asset_tag}` : undefined}
        size="md"
      >
        <form onSubmit={submitIssue} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Borrower user ID" htmlFor="issue-user" hint="Use this or the member ID.">
              <input
                id="issue-user"
                type="number"
                min="1"
                className="field-input"
                value={issueForm.user_id}
                onChange={(event) => setIssueForm({ ...issueForm, user_id: event.target.value })}
              />
            </Field>
            <Field label="Member ID" htmlFor="issue-member">
              <input
                id="issue-member"
                type="number"
                min="1"
                className="field-input"
                value={issueForm.member_id}
                onChange={(event) => setIssueForm({ ...issueForm, member_id: event.target.value })}
              />
            </Field>
            <Field label="Due at" htmlFor="issue-due" hint="Leave blank for the standard equipment loan period.">
              <input
                id="issue-due"
                type="datetime-local"
                className="field-input"
                value={issueForm.due_at}
                onChange={(event) => setIssueForm({ ...issueForm, due_at: event.target.value })}
              />
            </Field>
            <Field label="Issue condition" htmlFor="issue-condition">
              <select
                id="issue-condition"
                className="field-input"
                value={issueForm.issue_condition}
                onChange={(event) => setIssueForm({ ...issueForm, issue_condition: event.target.value })}
              >
                {['new', 'good', 'worn', 'damaged'].map((grade) => (
                  <option key={grade} value={grade}>
                    {titleCase(grade)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Notes" htmlFor="issue-notes">
            <textarea
              id="issue-notes"
              rows={2}
              className="field-input resize-y"
              value={issueForm.notes}
              onChange={(event) => setIssueForm({ ...issueForm, notes: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setIssueTarget(null)}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={saving || (!issueForm.user_id && !issueForm.member_id)}
            >
              {saving && <Spinner size={16} />}
              Issue asset
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(returnTarget)}
        onClose={() => setReturnTarget(null)}
        title="Return equipment"
        description={returnTarget ? `${returnTarget.asset_name} · ${returnTarget.asset_tag}` : undefined}
        size="md"
      >
        <form onSubmit={submitReturn} className="space-y-4">
          <Field label="Return condition" htmlFor="return-condition">
            <select
              id="return-condition"
              className="field-input"
              value={returnForm.return_condition}
              onChange={(event) => setReturnForm({ ...returnForm, return_condition: event.target.value })}
            >
              {['new', 'good', 'worn', 'damaged'].map((grade) => (
                <option key={grade} value={grade}>
                  {titleCase(grade)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Notes" htmlFor="return-notes">
            <textarea
              id="return-notes"
              rows={3}
              className="field-input resize-y"
              value={returnForm.notes}
              onChange={(event) => setReturnForm({ ...returnForm, notes: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setReturnTarget(null)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Record return
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title="Borrowing history"
        description={historyTarget ? `${historyTarget.name} · ${historyTarget.asset_tag}` : undefined}
        size="lg"
      >
        <DataTable
          columns={[
            { key: 'borrower_name', label: 'Borrower' },
            { key: 'issued_at', label: 'Issued', render: (row) => formatDateTime(row.issued_at) },
            { key: 'due_at', label: 'Due', render: (row) => formatDateTime(row.due_at) },
            { key: 'returned_at', label: 'Returned', render: (row) => formatDate(row.returned_at) },
            { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
            { key: 'days_late', label: 'Days late' }
          ]}
          rows={historyRows}
          loading={false}
          emptyTitle="No borrowing history"
          emptyDescription="This asset has not been issued yet."
          emptyIcon={ClipboardList}
          dense
        />
      </Modal>
    </div>
  );
}
