import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookPlus,
  ClipboardCheck,
  Download,
  PackageCheck,
  Plus,
  ShoppingBag,
  Truck,
  Wallet
} from 'lucide-react';
import { api, downloadCsv, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import { EmptyState, ErrorState, Field, PageHeader, SearchField, Spinner, StatCard, StatusBadge } from '../components/ui.jsx';
import { formatCurrency, formatDate, formatDateTime, titleCase } from '../utils/format.js';

const EMPTY_SUGGESTION = {
  title: '',
  author: '',
  isbn: '',
  publisher: '',
  reason: '',
  estimated_price: '',
  quantity: 1,
  request_id: ''
};
const EMPTY_SUPPLIER = {
  name: '',
  contact_name: '',
  email: '',
  phone: '',
  address: '',
  payment_terms: ''
};
const EMPTY_BUDGET = { fiscal_year: String(new Date().getFullYear()), scope_name: 'general', allocated_amount: '', notes: '' };
const EMPTY_ORDER = { supplier_id: '', budget_id: '', acquisition_request_id: '', expected_at: '', notes: '' };
const EMPTY_RECEIVING = {
  purchase_order_id: '',
  purchase_order_item_id: '',
  quantity: 1,
  condition_grade: 'new',
  barcodes: '',
  notes: '',
  create_catalog: true
};

const REQUEST_STATUSES = ['pending', 'shortlisted', 'approved', 'rejected', 'ordered', 'received', 'cancelled'];
const PO_STATUSES = ['draft', 'sent', 'partially_received', 'received', 'cancelled'];

const TABS = [
  { id: 'suggestions', label: 'Suggestions', staff: false },
  { id: 'requests', label: 'Review queue', staff: true },
  { id: 'budgets', label: 'Budgets', staff: true },
  { id: 'suppliers', label: 'Suppliers', staff: true },
  { id: 'orders', label: 'Purchase orders', staff: true },
  { id: 'receiving', label: 'Receiving', staff: true }
];

function fieldErrors(error, setErrors) {
  const next = {};
  (error?.details || []).forEach((item) => {
    if (item.field) next[item.field] = item.message;
  });
  setErrors({ ...next, form: error?.message || 'Something went wrong.' });
}

export default function Acquisitions() {
  const { isStaff } = useAuth();
  const { notify } = useToast();
  const [tab, setTab] = useState('suggestions');
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ status: '', q: '' });
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [suggestionOpen, setSuggestionOpen] = useState(false);
  const [suggestionForm, setSuggestionForm] = useState(EMPTY_SUGGESTION);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewKind, setReviewKind] = useState('review');
  const [reviewForm, setReviewForm] = useState({ status: 'shortlisted', notes: '', budget_id: '' });
  const [busyId, setBusyId] = useState(null);

  const [supplierOpen, setSupplierOpen] = useState(false);
  const [supplierForm, setSupplierForm] = useState(EMPTY_SUPPLIER);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [budgetForm, setBudgetForm] = useState(EMPTY_BUDGET);
  const [orderOpen, setOrderOpen] = useState(false);
  const [orderForm, setOrderForm] = useState(EMPTY_ORDER);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiveForm, setReceiveForm] = useState(EMPTY_RECEIVING);

  const [suppliers, setSuppliers] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [approvedRequests, setApprovedRequests] = useState([]);
  const [orders, setOrders] = useState([]);
  const [orderItems, setOrderItems] = useState([]);

  const visibleTabs = useMemo(() => TABS.filter((item) => !item.staff || isStaff), [isStaff]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q), 250);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  const loadOptions = useCallback(async () => {
    if (!isStaff) return;
    try {
      const [supplierResponse, budgetResponse, requestResponse, orderResponse] = await Promise.all([
        api('/acquisitions/suppliers', { params: { limit: 100 } }),
        api('/acquisitions/budgets', { params: { limit: 100 } }),
        api('/acquisitions/requests', { params: { status: 'approved', limit: 100 } }),
        api('/acquisitions/purchase-orders', { params: { limit: 100 } })
      ]);
      setSuppliers(unwrap(supplierResponse) || []);
      setBudgets(unwrap(budgetResponse) || []);
      setApprovedRequests(unwrap(requestResponse) || []);
      setOrders(unwrap(orderResponse) || []);
    } catch {
      // Options are optional; the table still loads independently.
    }
  }, [isStaff]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const path = {
      suggestions: '/acquisitions/suggestions',
      requests: '/acquisitions/requests',
      budgets: '/acquisitions/budgets',
      suppliers: '/acquisitions/suppliers',
      orders: '/acquisitions/purchase-orders',
      receiving: '/acquisitions/receiving'
    }[tab];
    try {
      const response = await api(path, {
        params: { q: debouncedQuery, status: filters.status, page, limit: 20 }
      });
      setRows(unwrap(response) || []);
      setPagination(response.pagination || { page, limit: 20, total: 0 });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [tab, debouncedQuery, filters.status, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  useEffect(() => {
    if (!tab || (tab !== 'suggestions' && !isStaff)) setTab('suggestions');
  }, [tab, isStaff]);

  const reloadAll = async () => {
    await Promise.all([load(), loadOptions()]);
  };

  const openSuggestion = () => {
    setSuggestionForm({ ...EMPTY_SUGGESTION, request_id: '' });
    setFormErrors({});
    setSuggestionOpen(true);
  };

  const submitSuggestion = async (event) => {
    event.preventDefault();
    if (!suggestionForm.title.trim()) {
      setFormErrors({ title: 'Title is required.' });
      return;
    }
    setSaving(true);
    setFormErrors({});
    try {
      await api('/acquisitions/suggestions', {
        method: 'POST',
        body: {
          title: suggestionForm.title.trim(),
          author: suggestionForm.author.trim() || null,
          isbn: suggestionForm.isbn.trim() || null,
          publisher: suggestionForm.publisher.trim() || null,
          reason: suggestionForm.reason.trim() || null,
          estimated_price: suggestionForm.estimated_price || null,
          quantity: Number(suggestionForm.quantity) || 1,
          request_id: suggestionForm.request_id || null
        }
      });
      notify('Your purchase suggestion was submitted.', 'success');
      setSuggestionOpen(false);
      await reloadAll();
    } catch (requestError) {
      fieldErrors(requestError, setFormErrors);
    } finally {
      setSaving(false);
    }
  };

  const openReview = (row) => {
    setReviewTarget(row);
    setReviewKind('review');
    setReviewForm({ status: 'shortlisted', notes: row.review_notes || '', budget_id: '' });
  };

  const openApprove = (row) => {
    setReviewTarget(row);
    setReviewKind('approve');
    setReviewForm({ status: 'approved', notes: '', budget_id: row.budget_id || budgets[0]?.id || '' });
  };

  const submitReview = async (event) => {
    event.preventDefault();
    if (!reviewTarget) return;
    setBusyId(reviewTarget.id);
    try {
      const suffix = reviewKind === 'approve' ? 'approve' : 'review';
      await api(`/acquisitions/requests/${reviewTarget.id}/${suffix}`, {
        method: 'POST',
        body:
          reviewKind === 'approve'
            ? { budget_id: reviewForm.budget_id || null, notes: reviewForm.notes.trim() || null }
            : { status: reviewForm.status, notes: reviewForm.notes.trim() || null }
      });
      notify(reviewKind === 'approve' ? 'Request approved and budget reserved.' : 'Request reviewed.', 'success');
      setReviewTarget(null);
      await reloadAll();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const submitSupplier = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api('/acquisitions/suppliers', {
        method: 'POST',
        body: {
          name: supplierForm.name.trim(),
          contact_name: supplierForm.contact_name.trim() || null,
          email: supplierForm.email.trim() || null,
          phone: supplierForm.phone.trim() || null,
          address: supplierForm.address.trim() || null,
          payment_terms: supplierForm.payment_terms.trim() || null
        }
      });
      notify('Supplier added.', 'success');
      setSupplierOpen(false);
      setSupplierForm(EMPTY_SUPPLIER);
      await reloadAll();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const submitBudget = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api('/acquisitions/budgets', {
        method: 'POST',
        body: {
          fiscal_year: budgetForm.fiscal_year.trim(),
          scope_name: budgetForm.scope_name.trim() || 'general',
          allocated_amount: budgetForm.allocated_amount,
          notes: budgetForm.notes.trim() || null
        }
      });
      notify('Budget created.', 'success');
      setBudgetOpen(false);
      setBudgetForm({ ...EMPTY_BUDGET, allocated_amount: '' });
      await reloadAll();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const submitOrder = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api('/acquisitions/purchase-orders', {
        method: 'POST',
        body: {
          supplier_id: Number(orderForm.supplier_id),
          budget_id: orderForm.budget_id ? Number(orderForm.budget_id) : null,
          acquisition_request_id: Number(orderForm.acquisition_request_id),
          status: 'sent',
          expected_at: orderForm.expected_at || null,
          notes: orderForm.notes.trim() || null
        }
      });
      notify('Purchase order created.', 'success');
      setOrderOpen(false);
      setOrderForm(EMPTY_ORDER);
      await reloadAll();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const openReceiving = async (row) => {
    const selectedId = row?.id || orders[0]?.id;
    setReceiveForm({ ...EMPTY_RECEIVING, purchase_order_id: selectedId || '' });
    setOrderItems([]);
    setReceiveOpen(true);
    if (selectedId) {
      try {
        setOrderItems(unwrap(await api(`/acquisitions/purchase-orders/${selectedId}/items`)) || []);
      } catch {
        setOrderItems([]);
      }
    }
  };

  const changeReceivingOrder = async (orderId) => {
    setReceiveForm((current) => ({ ...current, purchase_order_id: orderId, purchase_order_item_id: '' }));
    setOrderItems([]);
    if (!orderId) return;
    try {
      setOrderItems(unwrap(await api(`/acquisitions/purchase-orders/${orderId}/items`)) || []);
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  };

  const submitReceiving = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const result = unwrap(
        await api('/acquisitions/receiving', {
          method: 'POST',
          body: {
            purchase_order_id: Number(receiveForm.purchase_order_id),
            purchase_order_item_id: receiveForm.purchase_order_item_id ? Number(receiveForm.purchase_order_item_id) : null,
            quantity: Number(receiveForm.quantity),
            condition_grade: receiveForm.condition_grade,
            barcodes: receiveForm.barcodes
              .split(/[\n,]/)
              .map((value) => value.trim())
              .filter(Boolean),
            notes: receiveForm.notes.trim() || null,
            create_catalog: receiveForm.create_catalog
          }
        })
      );
      notify(
        result?.catalog_book_id ? `Received ${result.quantity} copy/copies and added to the catalogue.` : 'Receiving recorded.',
        'success'
      );
      setReceiveOpen(false);
      await reloadAll();
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const downloadReport = async () => {
    try {
      await downloadCsv('/acquisitions/report.csv', {}, 'acquisition-report.csv');
      notify('Acquisition report downloaded.', 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    }
  };

  const columns = useMemo(() => {
    if (tab === 'suggestions' || tab === 'requests') {
      return [
        {
          key: 'book',
          label: 'Title',
          render: (row) => (
            <div className="min-w-0">
              <p className="font-bold text-ink-900">{row.title}</p>
              <p className="text-xs text-ink-500">{row.author || 'Unknown author'}</p>
              {row.isbn && <p className="font-mono text-xs text-ink-400">{row.isbn}</p>}
            </div>
          )
        },
        {
          key: 'details',
          label: 'Details',
          render: (row) => (
            <div className="min-w-0 text-xs text-ink-600">
              <p>{row.reason || '—'}</p>
              <p className="mt-1">
                {formatCurrency(row.estimated_price)} × {row.quantity || 1}
              </p>
              {row.suggested_by_name && <p className="mt-1">By {row.suggested_by_name}</p>}
            </div>
          )
        },
        {
          key: 'budget',
          label: 'Budget',
          render: (row) => (row.budget_scope ? `${row.fiscal_year} · ${row.budget_scope}` : '—')
        },
        { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
        {
          key: 'created_at',
          label: 'Suggested',
          render: (row) => <span className="text-xs text-ink-600">{formatDate(row.created_at)}</span>
        },
        ...(isStaff
          ? [
              {
                key: 'actions',
                label: 'Actions',
                headerClassName: 'text-right',
                className: 'text-right',
                render: (row) => (
                  <div className="flex justify-end gap-1">
                    {['pending', 'shortlisted'].includes(row.status) && (
                      <>
                        <button
                          type="button"
                          className="btn-secondary min-h-9 px-3 text-xs"
                          onClick={() => openReview(row)}
                          disabled={Boolean(busyId)}
                        >
                          Review
                        </button>
                        <button
                          type="button"
                          className="btn-primary min-h-9 px-3 text-xs"
                          onClick={() => openApprove(row)}
                          disabled={Boolean(busyId)}
                        >
                          Approve
                        </button>
                      </>
                    )}
                  </div>
                )
              }
            ]
          : [])
      ];
    }
    if (tab === 'suppliers') {
      return [
        { key: 'name', label: 'Supplier' },
        { key: 'contact_name', label: 'Contact', render: (row) => row.contact_name || '—' },
        { key: 'email', label: 'Email', render: (row) => row.email || '—' },
        { key: 'phone', label: 'Phone', render: (row) => row.phone || '—' },
        { key: 'payment_terms', label: 'Terms', render: (row) => row.payment_terms || '—' },
        {
          key: 'is_active',
          label: 'Status',
          render: (row) => <StatusBadge status={row.is_active ? 'active' : 'deactivated'} />
        }
      ];
    }
    if (tab === 'budgets') {
      return [
        { key: 'fiscal_year', label: 'Fiscal year' },
        { key: 'scope_name', label: 'Scope' },
        { key: 'allocated_amount', label: 'Allocated', render: (row) => formatCurrency(row.allocated_amount) },
        { key: 'committed_amount', label: 'Committed', render: (row) => formatCurrency(row.committed_amount) },
        { key: 'spent_amount', label: 'Spent', render: (row) => formatCurrency(row.spent_amount) },
        {
          key: 'remaining_amount',
          label: 'Remaining',
          render: (row) => <span className="font-bold text-ink-900">{formatCurrency(row.remaining_amount)}</span>
        }
      ];
    }
    if (tab === 'orders') {
      return [
        { key: 'po_number', label: 'PO number', render: (row) => <span className="font-mono font-bold">{row.po_number}</span> },
        { key: 'supplier_name', label: 'Supplier', render: (row) => row.supplier_name || '—' },
        { key: 'request_title', label: 'Request', render: (row) => row.request_title || '—' },
        { key: 'total_amount', label: 'Total', render: (row) => formatCurrency(row.total_amount) },
        { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
        {
          key: 'expected_at',
          label: 'Expected',
          render: (row) => (row.expected_at ? formatDate(row.expected_at) : '—')
        },
        {
          key: 'actions',
          label: 'Actions',
          headerClassName: 'text-right',
          className: 'text-right',
          render: (row) => (
            <button type="button" className="btn-secondary min-h-9 px-3" onClick={() => openReceiving(row)}>
              Receive
            </button>
          )
        }
      ];
    }
    return [
      { key: 'id', label: 'Receipt', render: (row) => `#${row.id}` },
      { key: 'purchase_order_id', label: 'PO', render: (row) => `#${row.purchase_order_id}` },
      { key: 'received_at', label: 'Received', render: (row) => formatDateTime(row.received_at) },
      { key: 'quantity', label: 'Copies', render: (row) => row.quantity },
      { key: 'condition_grade', label: 'Condition', render: (row) => <StatusBadge status={row.condition_grade} /> },
      {
        key: 'catalog',
        label: 'Catalog',
        render: (row) => (row.catalog_book_id ? `Book #${row.catalog_book_id}` : 'No catalog record')
      },
      { key: 'notes', label: 'Notes', render: (row) => row.notes || '—' }
    ];
  }, [tab, isStaff, busyId, orders]);

  const activeTab = visibleTabs.find((item) => item.id === tab) || visibleTabs[0];
  const pendingCount = rows.filter((row) => row.status === 'pending').length;
  const approvedCount = rows.filter((row) => ['approved', 'ordered', 'received'].includes(row.status)).length;
  const remainingBudget = budgets.reduce(
    (sum, row) => sum + Number(row.remaining_amount || 0),
    0
  );

  return (
    <div>
      <PageHeader
        eyebrow="Operations"
        title="Book acquisition"
        description="Collect purchase suggestions, review requests, manage suppliers and budgets, and record new stock."
        actions={
          <div className="flex flex-wrap gap-2">
            {isStaff && (
              <button type="button" className="btn-secondary" onClick={downloadReport}>
                <Download size={17} aria-hidden="true" />
                Export CSV
              </button>
            )}
            {!isStaff && (
              <button type="button" className="btn-primary" onClick={openSuggestion}>
                <Plus size={17} aria-hidden="true" />
                Suggest a book
              </button>
            )}
          </div>
        }
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Rows shown" value={pagination.total || 0} icon={ShoppingBag} tone="brand" />
        <StatCard label="Pending" value={pendingCount} icon={ClipboardCheck} tone="amber" />
        <StatCard label="Approved" value={approvedCount} icon={BookPlus} tone="green" />
        <StatCard
          label="Budget remaining"
          value={isStaff ? formatCurrency(remainingBudget) : 'Staff only'}
          icon={Wallet}
          tone="blue"
        />
      </div>

      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Acquisition sections">
        {visibleTabs.map((item) => (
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

      <div className="surface-card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <SearchField
          value={filters.q}
          onChange={(value) => {
            setFilters((current) => ({ ...current, q: value }));
            setPage(1);
          }}
          placeholder={tab === 'suppliers' ? 'Search suppliers' : 'Search title, author or ISBN'}
          className="sm:max-w-xs"
        />
        {['suggestions', 'requests', 'orders'].includes(tab) && (
          <select
            className="field-input sm:w-52"
            aria-label="Filter by status"
            value={filters.status}
            onChange={(event) => {
              setFilters((current) => ({ ...current, status: event.target.value }));
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {(tab === 'orders' ? PO_STATUSES : REQUEST_STATUSES).map((status) => (
              <option key={status} value={status}>
                {titleCase(status)}
              </option>
            ))}
          </select>
        )}
        {isStaff && tab === 'suggestions' && (
          <button type="button" className="btn-secondary" onClick={openSuggestion}>
            <Plus size={16} aria-hidden="true" />
            New suggestion
          </button>
        )}
        {isStaff && tab === 'suppliers' && (
          <button type="button" className="btn-secondary" onClick={() => setSupplierOpen(true)}>
            <Plus size={16} aria-hidden="true" />
            Add supplier
          </button>
        )}
        {isStaff && tab === 'budgets' && (
          <button type="button" className="btn-secondary" onClick={() => setBudgetOpen(true)}>
            <Plus size={16} aria-hidden="true" />
            Add budget
          </button>
        )}
        {isStaff && tab === 'orders' && (
          <button type="button" className="btn-secondary" onClick={() => setOrderOpen(true)}>
            <Plus size={16} aria-hidden="true" />
            New purchase order
          </button>
        )}
        {isStaff && tab === 'receiving' && (
          <button type="button" className="btn-secondary" onClick={() => openReceiving(null)}>
            <PackageCheck size={16} aria-hidden="true" />
            Record receiving
          </button>
        )}
      </div>

      <div className="surface-card overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={rows}
              loading={loading}
              emptyTitle={
                {
                  suggestions: 'No suggestions yet',
                  requests: 'No requests to review',
                  budgets: 'No budgets configured',
                  suppliers: 'No suppliers yet',
                  orders: 'No purchase orders',
                  receiving: 'No receiving records'
                }[tab]
              }
              emptyDescription="Try clearing the filters or add a new record to get started."
              emptyIcon={Truck}
              emptyAction={
                !isStaff && tab === 'suggestions' ? (
                  <button type="button" className="btn-primary" onClick={openSuggestion}>
                    <Plus size={16} aria-hidden="true" />
                    Suggest a book
                  </button>
                ) : null
              }
            />
            {!loading && tab !== 'receiving' && (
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

      <Modal
        open={suggestionOpen}
        onClose={() => setSuggestionOpen(false)}
        title="Suggest a book for purchase"
        description="Librarians review suggestions before approving a purchase."
        size="lg"
      >
        <form onSubmit={submitSuggestion} noValidate className="space-y-4">
          {formErrors.form && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
              {formErrors.form}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title" htmlFor="acq-title" error={formErrors.title} required>
              <input
                id="acq-title"
                className="field-input"
                value={suggestionForm.title}
                onChange={(event) => setSuggestionForm({ ...suggestionForm, title: event.target.value })}
              />
            </Field>
            <Field label="Author" htmlFor="acq-author" error={formErrors.author}>
              <input
                id="acq-author"
                className="field-input"
                value={suggestionForm.author}
                onChange={(event) => setSuggestionForm({ ...suggestionForm, author: event.target.value })}
              />
            </Field>
            <Field label="ISBN" htmlFor="acq-isbn" error={formErrors.isbn}>
              <input
                id="acq-isbn"
                className="field-input"
                placeholder="9780132350884"
                value={suggestionForm.isbn}
                onChange={(event) => setSuggestionForm({ ...suggestionForm, isbn: event.target.value })}
              />
            </Field>
            <Field label="Publisher" htmlFor="acq-publisher" error={formErrors.publisher}>
              <input
                id="acq-publisher"
                className="field-input"
                value={suggestionForm.publisher}
                onChange={(event) => setSuggestionForm({ ...suggestionForm, publisher: event.target.value })}
              />
            </Field>
            <Field label="Estimated price" htmlFor="acq-price" error={formErrors.estimated_price}>
              <input
                id="acq-price"
                type="number"
                min="0"
                step="0.01"
                className="field-input"
                value={suggestionForm.estimated_price}
                onChange={(event) => setSuggestionForm({ ...suggestionForm, estimated_price: event.target.value })}
              />
            </Field>
            <Field label="Copies" htmlFor="acq-quantity" error={formErrors.quantity}>
              <input
                id="acq-quantity"
                type="number"
                min="1"
                className="field-input"
                value={suggestionForm.quantity}
                onChange={(event) => setSuggestionForm({ ...suggestionForm, quantity: event.target.value })}
              />
            </Field>
          </div>
          <Field label="Why is this useful?" htmlFor="acq-reason" error={formErrors.reason}>
            <textarea
              id="acq-reason"
              rows={3}
              className="field-input resize-y"
              value={suggestionForm.reason}
              onChange={(event) => setSuggestionForm({ ...suggestionForm, reason: event.target.value })}
            />
          </Field>
          <Field label="Link an existing book request (optional)" htmlFor="acq-request" error={formErrors.request_id}>
            <input
              id="acq-request"
              type="number"
              min="1"
              className="field-input"
              value={suggestionForm.request_id}
              onChange={(event) => setSuggestionForm({ ...suggestionForm, request_id: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setSuggestionOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Submit suggestion
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title={reviewKind === 'approve' ? 'Approve acquisition request' : 'Review acquisition request'}
        description={reviewTarget ? `“${reviewTarget.title}”` : undefined}
        size="md"
      >
        <form onSubmit={submitReview} className="space-y-4">
          {reviewKind === 'approve' ? (
            <Field label="Reserve against budget" htmlFor="review-budget" hint="Leave blank to use the linked budget.">
              <select
                id="review-budget"
                className="field-input"
                value={reviewForm.budget_id}
                onChange={(event) => setReviewForm({ ...reviewForm, budget_id: event.target.value })}
              >
                <option value="">No budget</option>
                {budgets.map((budget) => (
                  <option key={budget.id} value={budget.id}>
                    {budget.fiscal_year} · {budget.scope_name} ({formatCurrency(budget.remaining_amount)} left)
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="Decision" htmlFor="review-status">
              <select
                id="review-status"
                className="field-input"
                value={reviewForm.status}
                onChange={(event) => setReviewForm({ ...reviewForm, status: event.target.value })}
              >
                <option value="shortlisted">Shortlist</option>
                <option value="rejected">Reject</option>
              </select>
            </Field>
          )}
          <Field label="Notes" htmlFor="review-notes">
            <textarea
              id="review-notes"
              rows={3}
              className="field-input resize-y"
              value={reviewForm.notes}
              onChange={(event) => setReviewForm({ ...reviewForm, notes: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setReviewTarget(null)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={Boolean(busyId)}>
              {busyId && <Spinner size={16} />}
              {reviewKind === 'approve' ? 'Approve request' : 'Save review'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={supplierOpen}
        onClose={() => setSupplierOpen(false)}
        title="Add a supplier"
        size="md"
      >
        <form onSubmit={submitSupplier} className="space-y-4">
          <Field label="Supplier name" htmlFor="supplier-name" required>
            <input
              id="supplier-name"
              className="field-input"
              value={supplierForm.name}
              onChange={(event) => setSupplierForm({ ...supplierForm, name: event.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Contact name" htmlFor="supplier-contact">
              <input
                id="supplier-contact"
                className="field-input"
                value={supplierForm.contact_name}
                onChange={(event) => setSupplierForm({ ...supplierForm, contact_name: event.target.value })}
              />
            </Field>
            <Field label="Email" htmlFor="supplier-email">
              <input
                id="supplier-email"
                type="email"
                className="field-input"
                value={supplierForm.email}
                onChange={(event) => setSupplierForm({ ...supplierForm, email: event.target.value })}
              />
            </Field>
            <Field label="Phone" htmlFor="supplier-phone">
              <input
                id="supplier-phone"
                className="field-input"
                value={supplierForm.phone}
                onChange={(event) => setSupplierForm({ ...supplierForm, phone: event.target.value })}
              />
            </Field>
            <Field label="Payment terms" htmlFor="supplier-terms">
              <input
                id="supplier-terms"
                className="field-input"
                value={supplierForm.payment_terms}
                onChange={(event) => setSupplierForm({ ...supplierForm, payment_terms: event.target.value })}
              />
            </Field>
          </div>
          <Field label="Address" htmlFor="supplier-address">
            <textarea
              id="supplier-address"
              rows={2}
              className="field-input resize-y"
              value={supplierForm.address}
              onChange={(event) => setSupplierForm({ ...supplierForm, address: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setSupplierOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Add supplier
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={budgetOpen} onClose={() => setBudgetOpen(false)} title="Create acquisition budget" size="md">
        <form onSubmit={submitBudget} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Fiscal year" htmlFor="budget-year" required hint="Use 2026 or 2026-01.">
              <input
                id="budget-year"
                className="field-input"
                value={budgetForm.fiscal_year}
                onChange={(event) => setBudgetForm({ ...budgetForm, fiscal_year: event.target.value })}
              />
            </Field>
            <Field label="Scope" htmlFor="budget-scope">
              <input
                id="budget-scope"
                className="field-input"
                value={budgetForm.scope_name}
                onChange={(event) => setBudgetForm({ ...budgetForm, scope_name: event.target.value })}
              />
            </Field>
          </div>
          <Field label="Allocated amount" htmlFor="budget-amount" required>
            <input
              id="budget-amount"
              type="number"
              min="0"
              step="0.01"
              className="field-input"
              value={budgetForm.allocated_amount}
              onChange={(event) => setBudgetForm({ ...budgetForm, allocated_amount: event.target.value })}
            />
          </Field>
          <Field label="Notes" htmlFor="budget-notes">
            <textarea
              id="budget-notes"
              rows={2}
              className="field-input resize-y"
              value={budgetForm.notes}
              onChange={(event) => setBudgetForm({ ...budgetForm, notes: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setBudgetOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Create budget
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={orderOpen} onClose={() => setOrderOpen(false)} title="Create purchase order" size="md">
        <form onSubmit={submitOrder} className="space-y-4">
          <Field label="Supplier" htmlFor="order-supplier" required>
            <select
              id="order-supplier"
              className="field-input"
              value={orderForm.supplier_id}
              onChange={(event) => setOrderForm({ ...orderForm, supplier_id: event.target.value })}
            >
              <option value="">Select a supplier</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Approved request" htmlFor="order-request" required>
            <select
              id="order-request"
              className="field-input"
              value={orderForm.acquisition_request_id}
              onChange={(event) => setOrderForm({ ...orderForm, acquisition_request_id: event.target.value })}
            >
              <option value="">Select a request</option>
              {approvedRequests.map((requestRow) => (
                <option key={requestRow.id} value={requestRow.id}>
                  {requestRow.title} · {formatCurrency(requestRow.estimated_price)}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Budget" htmlFor="order-budget">
              <select
                id="order-budget"
                className="field-input"
                value={orderForm.budget_id}
                onChange={(event) => setOrderForm({ ...orderForm, budget_id: event.target.value })}
              >
                <option value="">Use request budget</option>
                {budgets.map((budget) => (
                  <option key={budget.id} value={budget.id}>
                    {budget.fiscal_year} · {budget.scope_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Expected date" htmlFor="order-expected">
              <input
                id="order-expected"
                type="date"
                className="field-input"
                value={orderForm.expected_at}
                onChange={(event) => setOrderForm({ ...orderForm, expected_at: event.target.value })}
              />
            </Field>
          </div>
          <Field label="Notes" htmlFor="order-notes">
            <textarea
              id="order-notes"
              rows={2}
              className="field-input resize-y"
              value={orderForm.notes}
              onChange={(event) => setOrderForm({ ...orderForm, notes: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setOrderOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Spinner size={16} />}
              Create order
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={receiveOpen} onClose={() => setReceiveOpen(false)} title="Record a delivery" size="md">
        <form onSubmit={submitReceiving} className="space-y-4">
          <Field label="Purchase order" htmlFor="receive-order" required>
            <select
              id="receive-order"
              className="field-input"
              value={receiveForm.purchase_order_id}
              onChange={(event) => changeReceivingOrder(event.target.value)}
            >
              <option value="">Select an order</option>
              {orders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.po_number} · {titleCase(order.status)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Item" htmlFor="receive-item" hint="Leave blank when the order has a single item.">
            <select
              id="receive-item"
              className="field-input"
              value={receiveForm.purchase_order_item_id}
              onChange={(event) => setReceiveForm({ ...receiveForm, purchase_order_item_id: event.target.value })}
            >
              <option value="">Single item / automatic</option>
              {orderItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} ({item.received_quantity}/{item.quantity} received)
                </option>
              ))}
            </select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Copies received" htmlFor="receive-quantity" required>
              <input
                id="receive-quantity"
                type="number"
                min="1"
                className="field-input"
                value={receiveForm.quantity}
                onChange={(event) => setReceiveForm({ ...receiveForm, quantity: event.target.value })}
              />
            </Field>
            <Field label="Condition" htmlFor="receive-condition">
              <select
                id="receive-condition"
                className="field-input"
                value={receiveForm.condition_grade}
                onChange={(event) => setReceiveForm({ ...receiveForm, condition_grade: event.target.value })}
              >
                {['new', 'good', 'worn', 'damaged'].map((grade) => (
                  <option key={grade} value={grade}>
                    {titleCase(grade)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Barcodes" htmlFor="receive-barcodes" hint="One per line. Leave blank to generate ACQ barcodes.">
            <textarea
              id="receive-barcodes"
              rows={3}
              className="field-input resize-y font-mono"
              value={receiveForm.barcodes}
              onChange={(event) => setReceiveForm({ ...receiveForm, barcodes: event.target.value })}
            />
          </Field>
          <label htmlFor="receive-catalog" className="inline-flex items-center gap-2 text-sm font-semibold text-ink-800">
            <input
              id="receive-catalog"
              type="checkbox"
              className="h-4 w-4 accent-brand-700"
              checked={receiveForm.create_catalog}
              onChange={(event) => setReceiveForm({ ...receiveForm, create_catalog: event.target.checked })}
            />
            Create or update the catalogue record after intake
          </label>
          <Field label="Notes" htmlFor="receive-notes">
            <textarea
              id="receive-notes"
              rows={2}
              className="field-input resize-y"
              value={receiveForm.notes}
              onChange={(event) => setReceiveForm({ ...receiveForm, notes: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setReceiveOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving || !receiveForm.purchase_order_id}>
              {saving && <Spinner size={16} />}
              Record delivery
            </button>
          </div>
        </form>
      </Modal>

      {!visibleTabs.length && (
        <EmptyState icon={ShoppingBag} title="Nothing available" description="No acquisition section is available for this role." />
      )}
      <p className="sr-only">{activeTab?.label}</p>
    </div>
  );
}
