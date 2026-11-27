import { useCallback, useEffect, useState } from 'react';
import { Globe2, Moon, Palette, Save, Sun, UserRound } from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import { ErrorState, Field, PageHeader, Spinner, StatusBadge } from '../components/ui.jsx';
import { titleCase } from '../utils/format.js';

const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' }
];

function applyPreview(theme) {
  document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
}

function savedTheme() {
  try {
    return localStorage.getItem('shelfwise.theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export default function Settings() {
  const { user, member } = useAuth();
  const { notify } = useToast();
  const [form, setForm] = useState({ theme: savedTheme(), language: 'en' });
  const [saved, setSaved] = useState({ theme: savedTheme(), language: 'en' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const payload = unwrap(await api('/preferences')) || {};
      const theme = payload.theme === 'dark' ? 'dark' : 'light';
      const language = payload.language === 'es' ? 'es' : 'en';
      setForm({ theme, language });
      setSaved({ theme, language });
      applyPreview(theme);
    } catch (requestError) {
      setError(requestError.message);
      const fallback = savedTheme();
      setForm((current) => ({ ...current, theme: fallback }));
      setSaved((current) => ({ ...current, theme: fallback }));
      applyPreview(fallback);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const updateTheme = (theme) => {
    setForm((current) => ({ ...current, theme }));
    applyPreview(theme);
  };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api('/preferences', { method: 'PUT', body: { theme: form.theme, language: form.language } });
      document.documentElement.dataset.theme = form.theme === 'dark' ? 'dark' : 'light';
      localStorage.setItem('shelfwise.theme', form.theme);
      window.dispatchEvent(new CustomEvent('shelfwise:preferences', { detail: { theme: form.theme, language: form.language } }));
      setSaved({ theme: form.theme, language: form.language });
      notify('Preferences saved. Your appearance and language are updated.', 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const dirty = form.theme !== saved.theme || form.language !== saved.language;
  const fullName = [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.name || member?.name || 'Library member';

  return (
    <div>
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description="Personalise how the library looks and reads, and review your account details."
      />

      {error && (
        <div className="surface-card mb-5 overflow-hidden">
          <ErrorState message={`Preferences could not be loaded: ${error}`} onRetry={load} />
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section className="surface-card p-5 sm:p-6" aria-labelledby="appearance-heading">
          <div className="flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
              <Palette size={20} aria-hidden="true" />
            </span>
            <div>
              <h2 id="appearance-heading" className="text-base font-bold text-ink-900">Appearance & language</h2>
              <p className="mt-1 text-sm leading-relaxed text-ink-600">
                Changes preview instantly. Save to keep them — interface labels across the app update after saving.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="mt-6 flex justify-center py-10"><Spinner size={24} className="text-brand-700" /></div>
          ) : (
            <form onSubmit={save} className="mt-6 space-y-6">
              <fieldset>
                <legend className="mb-2 text-sm font-semibold text-ink-800">Theme</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    { value: 'light', label: 'Light', icon: Sun, hint: 'Bright and airy for daytime reading.' },
                    { value: 'dark', label: 'Dark', icon: Moon, hint: 'Easy on the eyes in low light.' }
                  ].map((option) => (
                    <label
                      key={option.value}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
                        form.theme === option.value ? 'border-brand-500 bg-brand-50/70' : 'border-ink-200 bg-white hover:bg-ink-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="theme"
                        value={option.value}
                        checked={form.theme === option.value}
                        onChange={() => updateTheme(option.value)}
                        className="mt-1 h-4 w-4 accent-brand-700"
                      />
                      <option.icon size={20} className="mt-0.5 shrink-0 text-brand-700" aria-hidden="true" />
                      <span>
                        <span className="block text-sm font-bold text-ink-900">{option.label}</span>
                        <span className="mt-0.5 block text-xs text-ink-500">{option.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <Field label="Language" htmlFor="settings-language" hint="Saved labels update across the app after you save.">
                <div className="flex items-center gap-3">
                  <Globe2 size={18} className="shrink-0 text-brand-700" aria-hidden="true" />
                  <select
                    id="settings-language"
                    className="field-input sm:max-w-xs"
                    value={form.language}
                    onChange={(event) => setForm((current) => ({ ...current, language: event.target.value }))}
                  >
                    {LANGUAGES.map((language) => <option key={language.value} value={language.value}>{language.label}</option>)}
                  </select>
                </div>
              </Field>

              <div className="rounded-xl bg-ink-50 p-4 text-xs leading-relaxed text-ink-600">
                <p className="font-bold text-ink-800">What happens when I save?</p>
                <p className="mt-1">
                  Your theme is applied immediately and remembered on this device. The language choice is sent to your account,
                  and the rest of the library interface switches to those labels on the next render.
                </p>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-ink-500" aria-live="polite">
                  {dirty ? 'You have unsaved changes.' : 'All changes saved.'}
                </p>
                <button type="submit" className="btn-primary" disabled={saving || !dirty}>
                  {saving ? <Spinner size={16} /> : <Save size={16} aria-hidden="true" />}
                  Save preferences
                </button>
              </div>
            </form>
          )}
        </section>

        <section className="surface-card p-5 sm:p-6" aria-labelledby="account-heading">
          <div className="flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
              <UserRound size={20} aria-hidden="true" />
            </span>
            <div>
              <h2 id="account-heading" className="text-base font-bold text-ink-900">Account</h2>
              <p className="mt-1 text-sm text-ink-600">Details linked to your library account.</p>
            </div>
          </div>
          <dl className="mt-5 space-y-3 text-sm">
            <div className="rounded-xl bg-ink-50 p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Name</dt>
              <dd className="mt-1 font-bold text-ink-900">{fullName}</dd>
            </div>
            <div className="rounded-xl bg-ink-50 p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Email</dt>
              <dd className="mt-1 break-all font-semibold text-ink-800">{user?.email || '—'}</dd>
            </div>
            <div className="rounded-xl bg-ink-50 p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Role</dt>
              <dd className="mt-1"><StatusBadge status={String(user?.role || 'member').toLowerCase()} label={titleCase(user?.role || 'member')} /></dd>
            </div>
            <div className="rounded-xl bg-ink-50 p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Membership no.</dt>
              <dd className="mt-1 font-mono text-xs font-bold text-ink-800">{member?.membership_no || member?.student_id || '—'}</dd>
            </div>
            <div className="rounded-xl bg-ink-50 p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Account status</dt>
              <dd className="mt-1"><StatusBadge status={String(member?.status || user?.status || 'active').toLowerCase()} label={titleCase(member?.status || user?.status || 'active')} /></dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
