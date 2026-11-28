import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Accessibility as AccessibilityIcon,
  BookOpen,
  CheckCircle2,
  FileText,
  Keyboard,
  Plus,
  RefreshCw,
  Save,
  Square,
  Volume2
} from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import DataTable from '../components/DataTable.jsx';
import Modal from '../components/Modal.jsx';
import {
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  Spinner,
  StatusBadge,
  StatCard
} from '../components/ui.jsx';
import { titleCase } from '../utils/format.js';

const DEFAULT_PREFERENCES = {
  font_scale: 100,
  contrast: 'normal',
  reading_mode: 'standard',
  tts_enabled: false,
  tts_rate: 1,
  keyboard_shortcuts: true
};

const EMPTY_FORMAT = {
  title: '',
  book_id: '',
  format: 'html',
  support_status: 'available',
  language: 'en',
  source_url: '',
  legal_basis: '',
  notes: ''
};

const FORMATS = ['html', 'epub', 'pdf_tagged', 'large_print', 'braille', 'audio', 'docx'];
const SUPPORT_STATUSES = ['available', 'in_progress', 'not_supported'];
const READING_MODES = ['standard', 'dyslexia_friendly', 'sepia'];

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.rows)) return value.rows;
  return [];
}

function SupportBadge({ status }) {
  const key = String(status || 'available');
  const tone = key === 'available' ? 'paid' : key === 'in_progress' ? 'pending' : 'unpaid';
  const label = key === 'not_supported' ? 'Not supported' : titleCase(key);
  return <StatusBadge status={tone} label={label} />;
}

function isEditable(target) {
  if (!target) return false;
  const tag = String(target.tagName || '').toLowerCase();
  return ['input', 'textarea', 'select'].includes(tag) || Boolean(target.isContentEditable);
}

export default function Accessibility() {
  const { isStaff } = useAuth();
  const { notify } = useToast();

  const [prefs, setPrefs] = useState(DEFAULT_PREFERENCES);
  const [draft, setDraft] = useState(DEFAULT_PREFERENCES);
  const [prefsLoading, setPrefsLoading] = useState(true);
  const [prefsError, setPrefsError] = useState('');
  const [saving, setSaving] = useState(false);

  const [formats, setFormats] = useState([]);
  const [includeUnavailable, setIncludeUnavailable] = useState(false);
  const [formatsLoading, setFormatsLoading] = useState(true);
  const [formatsError, setFormatsError] = useState('');

  const [formatOpen, setFormatOpen] = useState(false);
  const [formatForm, setFormatForm] = useState(EMPTY_FORMAT);
  const [formatErrors, setFormatErrors] = useState({});
  const [formatSaving, setFormatSaving] = useState(false);

  const [speechText, setSpeechText] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [ttsSupported] = useState(() =>
    typeof window !== 'undefined'
    && 'speechSynthesis' in window
    && typeof window.SpeechSynthesisUtterance === 'function'
  );
  const fontRef = useRef(null);
  const utteranceRef = useRef(null);

  const loadPreferences = useCallback(async () => {
    setPrefsLoading(true);
    setPrefsError('');
    try {
      const value = { ...DEFAULT_PREFERENCES, ...(unwrap(await api('/accessibility/preferences')) || {}) };
      setPrefs(value);
      setDraft(value);
    } catch (requestError) {
      setPrefsError(requestError.message);
    } finally {
      setPrefsLoading(false);
    }
  }, []);

  const loadFormats = useCallback(async () => {
    setFormatsLoading(true);
    setFormatsError('');
    try {
      const response = await api('/accessibility/formats', {
        params: { include_unavailable: isStaff && includeUnavailable }
      });
      setFormats(toArray(unwrap(response)));
    } catch (requestError) {
      setFormatsError(requestError.message);
      setFormats([]);
    } finally {
      setFormatsLoading(false);
    }
  }, [includeUnavailable, isStaff]);

  useEffect(() => {
    loadPreferences();
  }, [loadPreferences]);

  useEffect(() => {
    loadFormats();
  }, [loadFormats]);

  const stopSpeech = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    utteranceRef.current = null;
    setSpeaking(false);
  }, []);

  const speak = useCallback(() => {
    if (!ttsSupported || !speechText.trim()) return;
    stopSpeech();
    const utterance = new window.SpeechSynthesisUtterance(speechText.trim());
    utterance.rate = Number(draft.tts_rate) || 1;
    utterance.lang = typeof navigator !== 'undefined' ? navigator.language || 'en-US' : 'en-US';
    utterance.onend = () => { utteranceRef.current = null; setSpeaking(false); };
    utterance.onerror = () => { utteranceRef.current = null; setSpeaking(false); };
    utteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
    setSpeaking(true);
  }, [draft.tts_rate, speechText, stopSpeech, ttsSupported]);

  useEffect(() => () => stopSpeech(), [stopSpeech]);

  // Keyboard shortcuts never capture Tab or trap focus: they are skipped
  // while typing, and each shortcut focuses or toggles a specific control.
  useEffect(() => {
    if (!draft.keyboard_shortcuts) return undefined;
    const handleKeyDown = (event) => {
      if (!event.altKey || !event.shiftKey || isEditable(event.target)) return;
      const key = String(event.key || '').toLowerCase();
      if (key === 'f') {
        fontRef.current?.focus();
        event.preventDefault();
      } else if (key === 'c') {
        setDraft((current) => ({ ...current, contrast: current.contrast === 'high' ? 'normal' : 'high' }));
        event.preventDefault();
      } else if (key === 's' && ttsSupported) {
        if (speaking) stopSpeech();
        else speak();
        event.preventDefault();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [draft.keyboard_shortcuts, speaking, speak, stopSpeech, ttsSupported]);

  const savePreferences = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const saved = unwrap(await api('/accessibility/preferences', {
        method: 'PUT',
        body: {
          font_scale: Number(draft.font_scale),
          contrast: draft.contrast,
          reading_mode: draft.reading_mode,
          tts_enabled: Boolean(draft.tts_enabled),
          tts_rate: Number(draft.tts_rate),
          keyboard_shortcuts: Boolean(draft.keyboard_shortcuts)
        }
      }));
      const next = { ...DEFAULT_PREFERENCES, ...(saved || {}) };
      setPrefs(next);
      setDraft(next);
      notify('Accessibility preferences saved.', 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveFormat = async (event) => {
    event.preventDefault();
    const errors = {};
    if (!formatForm.title.trim()) errors.title = 'Enter a title for this format.';
    if (formatForm.book_id && !Number.isInteger(Number(formatForm.book_id))) errors.book_id = 'Enter a valid book ID.';
    setFormatErrors(errors);
    if (Object.keys(errors).length) return;

    setFormatSaving(true);
    try {
      await api('/accessibility/formats', {
        method: 'POST',
        body: {
          title: formatForm.title.trim(),
          book_id: formatForm.book_id ? Number(formatForm.book_id) : null,
          format: formatForm.format,
          support_status: formatForm.support_status,
          language: formatForm.language.trim() || 'en',
          source_url: formatForm.source_url.trim() || null,
          legal_basis: formatForm.legal_basis.trim() || null,
          notes: formatForm.notes.trim() || null
        }
      });
      notify('Accessible format published.', 'success');
      setFormatOpen(false);
      setFormatForm(EMPTY_FORMAT);
      await loadFormats();
    } catch (requestError) {
      const mapped = {};
      (requestError.details || []).forEach((item) => {
        if (item.field) mapped[item.field] = item.message;
      });
      setFormatErrors({ ...mapped, form: requestError.message });
    } finally {
      setFormatSaving(false);
    }
  };

  const previewStyle = {
    fontSize: `${Math.min(200, Math.max(100, Number(draft.font_scale) || 100))}%`,
    filter: draft.contrast === 'high' ? 'contrast(1.3) saturate(1.15)' : undefined,
    backgroundColor: draft.reading_mode === 'sepia' ? '#fbf1dc' : draft.reading_mode === 'dyslexia_friendly' ? '#f7fbff' : undefined,
    letterSpacing: draft.reading_mode === 'dyslexia_friendly' ? '0.035em' : undefined
  };

  const formatColumns = [
    {
      key: 'title',
      label: 'Document',
      render: (row) => (
        <div className="min-w-0">
          <p className="font-bold text-ink-900">{row.book_title || row.title}</p>
          {row.book_title && <p className="text-xs text-ink-500">{row.title}</p>}
        </div>
      )
    },
    { key: 'format', label: 'Format', render: (row) => <span className="badge bg-brand-100 text-brand-800">{titleCase(row.format)}</span> },
    { key: 'support_status', label: 'Support', render: (row) => <SupportBadge status={row.support_status} /> },
    { key: 'language', label: 'Language', render: (row) => <span className="text-xs text-ink-600">{titleCase(row.language)}</span> },
    {
      key: 'legal',
      label: 'Basis / link',
      render: (row) => (
        <div className="min-w-0">
          <p className="text-xs text-ink-600">{row.legal_basis || '—'}</p>
          {row.source_url && (
            <a href={row.source_url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-brand-700 hover:underline">
              Open accessible copy
            </a>
          )}
        </div>
      )
    }
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Inclusive reading"
        title="Accessible reading environment"
        description="Adjust text and contrast, use optional speech playback, and discover accessible formats for library documents."
        actions={
          <button type="button" className="btn-secondary" onClick={() => { loadPreferences(); loadFormats(); }}>
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      <div style={previewStyle} className="rounded-2xl p-1 transition-all">
        <section className="mb-5 grid gap-4 sm:grid-cols-3" aria-label="Accessibility summary">
          <StatCard label="Font scale" value={`${Number(draft.font_scale) || 100}%`} icon={AccessibilityIcon} tone="brand" hint="100–200%" />
          <StatCard label="Contrast" value={titleCase(draft.contrast)} icon={CheckCircle2} tone={draft.contrast === 'high' ? 'green' : 'slate'} hint={draft.contrast === 'high' ? 'High contrast preview on' : 'Standard contrast'} />
          <StatCard label="Speech" value={ttsSupported ? (draft.tts_enabled ? 'Enabled' : 'Available') : 'Unsupported'} icon={Volume2} tone={ttsSupported ? 'blue' : 'slate'} hint={ttsSupported ? 'Browser text-to-speech' : 'Feature not detected'} />
        </section>

        <div className="grid gap-5 xl:grid-cols-2">
          <section className="surface-card p-5" aria-labelledby="a11y-preferences-heading">
            <h2 id="a11y-preferences-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
              <AccessibilityIcon size={18} className="text-brand-700" aria-hidden="true" />
              Reading preferences
            </h2>
            <p className="mt-1 text-xs text-ink-500">Changes preview immediately here and are saved to your account.</p>
            {prefsError && <div className="mt-3"><ErrorState message={prefsError} onRetry={loadPreferences} /></div>}
            <form onSubmit={savePreferences} className="mt-4 space-y-4">
              <Field label="Font scale" htmlFor="a11y-font" hint="Clamped to 100–200%. Shortcut: Alt + Shift + F." required>
                <div className="flex items-center gap-3">
                  <input
                    ref={fontRef}
                    id="a11y-font"
                    type="range"
                    min="100"
                    max="200"
                    step="5"
                    className="h-2 flex-1 accent-brand-700"
                    value={Math.min(200, Math.max(100, Number(draft.font_scale) || 100))}
                    onChange={(event) => setDraft({ ...draft, font_scale: Number(event.target.value) })}
                  />
                  <input
                    type="number"
                    min="100"
                    max="200"
                    className="field-input w-24"
                    value={draft.font_scale}
                    onChange={(event) => setDraft({ ...draft, font_scale: Number(event.target.value) })}
                    aria-label="Font scale percentage"
                  />
                </div>
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Contrast" htmlFor="a11y-contrast" hint="Shortcut: Alt + Shift + C.">
                  <select
                    id="a11y-contrast"
                    className="field-input"
                    value={draft.contrast}
                    onChange={(event) => setDraft({ ...draft, contrast: event.target.value })}
                  >
                    <option value="normal">Normal</option>
                    <option value="high">High contrast</option>
                  </select>
                </Field>
                <Field label="Reading mode" htmlFor="a11y-mode">
                  <select
                    id="a11y-mode"
                    className="field-input"
                    value={draft.reading_mode}
                    onChange={(event) => setDraft({ ...draft, reading_mode: event.target.value })}
                  >
                    {READING_MODES.map((mode) => (
                      <option key={mode} value={mode}>{mode === 'dyslexia_friendly' ? 'Dyslexia-friendly' : titleCase(mode)}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Speech rate" htmlFor="a11y-rate" hint="0.5–2.0, used by browser speech playback.">
                  <input
                    id="a11y-rate"
                    type="number"
                    min="0.5"
                    max="2"
                    step="0.1"
                    className="field-input"
                    value={draft.tts_rate}
                    onChange={(event) => setDraft({ ...draft, tts_rate: Number(event.target.value) })}
                    disabled={!ttsSupported}
                  />
                </Field>
                <div className="space-y-2 pt-6">
                  <label htmlFor="a11y-tts" className="flex items-center gap-2 text-sm font-semibold text-ink-800">
                    <input
                      id="a11y-tts"
                      type="checkbox"
                      className="h-4 w-4 accent-brand-700"
                      checked={Boolean(draft.tts_enabled)}
                      onChange={(event) => setDraft({ ...draft, tts_enabled: event.target.checked })}
                      disabled={!ttsSupported}
                    />
                    Enable text-to-speech
                  </label>
                  <label htmlFor="a11y-keys" className="flex items-center gap-2 text-sm font-semibold text-ink-800">
                    <input
                      id="a11y-keys"
                      type="checkbox"
                      className="h-4 w-4 accent-brand-700"
                      checked={Boolean(draft.keyboard_shortcuts)}
                      onChange={(event) => setDraft({ ...draft, keyboard_shortcuts: event.target.checked })}
                    />
                    Keyboard shortcuts
                  </label>
                </div>
              </div>
              <p className="flex items-start gap-2 rounded-xl bg-brand-50 px-3.5 py-3 text-xs text-brand-800">
                <Keyboard size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                Alt + Shift + F focuses the font control, C toggles contrast, and S starts or stops speech. Shortcuts pause while typing and never trap Tab focus.
              </p>
              <button type="submit" className="btn-primary" disabled={saving || prefsLoading}>
                {saving && <Spinner size={16} />}
                <Save size={16} aria-hidden="true" />
                Save preferences
              </button>
            </form>
          </section>

          <section className="surface-card p-5" aria-labelledby="a11y-tts-heading">
            <h2 id="a11y-tts-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
              <Volume2 size={18} className="text-brand-700" aria-hidden="true" />
              Read aloud
            </h2>
            <p className="mt-1 text-xs text-ink-500">
              {ttsSupported ? 'Uses the speech engine built into your browser. Nothing is uploaded.' : 'This browser does not expose SpeechSynthesis, so playback is unavailable.'}
            </p>
            <Field label="Text to speak" htmlFor="a11y-speech-text">
              <textarea
                id="a11y-speech-text"
                rows={8}
                className="field-input resize-y"
                value={speechText}
                onChange={(event) => setSpeechText(event.target.value)}
                placeholder="Paste a passage from a book or notice to hear it read aloud"
                disabled={!ttsSupported}
              />
            </Field>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn-primary" onClick={speak} disabled={!ttsSupported || !speechText.trim() || speaking}>
                <Volume2 size={16} aria-hidden="true" />
                Speak
              </button>
              <button type="button" className="btn-secondary" onClick={stopSpeech} disabled={!speaking}>
                <Square size={15} aria-hidden="true" />
                Stop
              </button>
            </div>
            {speaking && <p className="mt-3 text-xs font-semibold text-emerald-700" role="status">Reading aloud…</p>}
          </section>
        </div>
      </div>

      <section className="surface-card mt-6 overflow-hidden" aria-labelledby="a11y-formats-heading">
        <div className="flex flex-col gap-3 border-b border-ink-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="a11y-formats-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
              <FileText size={18} className="text-brand-700" aria-hidden="true" />
              Accessible formats
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">Alternate formats offered where legally or technically supported.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isStaff && (
              <label htmlFor="a11y-include-unavailable" className="inline-flex items-center gap-2 text-xs font-semibold text-ink-700">
                <input
                  id="a11y-include-unavailable"
                  type="checkbox"
                  className="h-4 w-4 accent-brand-700"
                  checked={includeUnavailable}
                  onChange={(event) => setIncludeUnavailable(event.target.checked)}
                />
                Show all support statuses
              </label>
            )}
            {isStaff && (
              <button type="button" className="btn-primary min-h-9" onClick={() => { setFormatForm(EMPTY_FORMAT); setFormatErrors({}); setFormatOpen(true); }}>
                <Plus size={16} aria-hidden="true" />
                Add format
              </button>
            )}
          </div>
        </div>
        {formatsError ? (
          <ErrorState message={formatsError} onRetry={loadFormats} />
        ) : (
          <DataTable
            columns={formatColumns}
            rows={formats}
            loading={formatsLoading}
            emptyTitle="No accessible formats listed"
            emptyDescription="Staff can publish alternate formats here when they become available."
            emptyIcon={BookOpen}
          />
        )}
      </section>

      <Modal
        open={formatOpen}
        onClose={() => setFormatOpen(false)}
        title="Publish an accessible format"
        description="Record an alternate format and the policy or technical basis for offering it."
      >
        <form onSubmit={saveFormat} noValidate className="space-y-4">
          {formatErrors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{formatErrors.form}</div>}
          <Field label="Title" htmlFor="format-title" error={formatErrors.title} required>
            <input
              id="format-title"
              className="field-input"
              value={formatForm.title}
              onChange={(event) => setFormatForm({ ...formatForm, title: event.target.value })}
              placeholder="e.g. Introduction to Algebra (large print)"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Book ID" htmlFor="format-book" error={formatErrors.book_id} hint="Optional — leave blank for a standalone document.">
              <input
                id="format-book"
                type="number"
                min="1"
                className="field-input"
                value={formatForm.book_id}
                onChange={(event) => setFormatForm({ ...formatForm, book_id: event.target.value })}
              />
            </Field>
            <Field label="Format" htmlFor="format-kind">
              <select id="format-kind" className="field-input" value={formatForm.format} onChange={(event) => setFormatForm({ ...formatForm, format: event.target.value })}>
                {FORMATS.map((format) => <option key={format} value={format}>{format === 'pdf_tagged' ? 'Tagged PDF' : titleCase(format)}</option>)}
              </select>
            </Field>
            <Field label="Support status" htmlFor="format-status">
              <select id="format-status" className="field-input" value={formatForm.support_status} onChange={(event) => setFormatForm({ ...formatForm, support_status: event.target.value })}>
                {SUPPORT_STATUSES.map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
              </select>
            </Field>
            <Field label="Language" htmlFor="format-language">
              <input
                id="format-language"
                className="field-input"
                value={formatForm.language}
                onChange={(event) => setFormatForm({ ...formatForm, language: event.target.value })}
              />
            </Field>
          </div>
          <Field label="Source link" htmlFor="format-url">
            <input
              id="format-url"
              type="url"
              className="field-input"
              value={formatForm.source_url}
              onChange={(event) => setFormatForm({ ...formatForm, source_url: event.target.value })}
              placeholder="https://…"
            />
          </Field>
          <Field label="Legal or technical basis" htmlFor="format-basis">
            <input
              id="format-basis"
              className="field-input"
              value={formatForm.legal_basis}
              onChange={(event) => setFormatForm({ ...formatForm, legal_basis: event.target.value })}
              placeholder="e.g. WCAG 2.2 AA / reasonable accommodation"
            />
          </Field>
          <Field label="Notes" htmlFor="format-notes">
            <textarea
              id="format-notes"
              rows={3}
              className="field-input resize-y"
              value={formatForm.notes}
              onChange={(event) => setFormatForm({ ...formatForm, notes: event.target.value })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" onClick={() => setFormatOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={formatSaving}>
              {formatSaving && <Spinner size={16} />}
              Publish format
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
