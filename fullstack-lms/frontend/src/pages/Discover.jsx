import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Brain,
  CloudRain,
  Coffee,
  Compass,
  Flame,
  Heart,
  Library,
  Moon,
  Sparkles,
  Star,
  Sun
} from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { EmptyState, ErrorState, PageHeader, Spinner, StatusBadge } from '../components/ui.jsx';
import { titleCase } from '../utils/format.js';

const MOOD_ICONS = {
  sparkles: Sparkles,
  adventurous: Compass,
  adventure: Compass,
  adventure_seekers: Compass,
  cosy: Coffee,
  cozy: Coffee,
  comfort: Coffee,
  dark: Moon,
  mystery: Moon,
  reflective: Brain,
  thoughtful: Brain,
  romantic: Heart,
  romance: Heart,
  uplifting: Sun,
  cheerful: Sun,
  hopeful: Sun,
  melancholy: CloudRain,
  sad: CloudRain,
  intense: Flame,
  thrilling: Flame,
  classic: Library,
  favourite: Star,
  favorite: Star
};

function moodIcon(name) {
  return MOOD_ICONS[String(name || '').toLowerCase()] || Sparkles;
}

function ruleItems(rules) {
  if (Array.isArray(rules)) {
    return rules
      .map((rule) => (typeof rule === 'string' ? rule : rule?.label || rule?.name || rule?.rule || ''))
      .filter(Boolean);
  }
  if (rules && typeof rules === 'object') {
    return Object.entries(rules).map(([key, value]) =>
      typeof value === 'number' ? `${titleCase(key)} · ${value}` : titleCase(key)
    );
  }
  return [];
}

function scoreLabel(score) {
  const value = Number(score) || 0;
  if (!value) return 'New pick';
  if (value > 1 && value <= 100) return `${Math.round(value)}% match`;
  if (value > 1) return `Score ${Math.round(value)}`;
  return `${Math.round(value * 100)}% match`;
}

export default function Discover() {
  const [moods, setMoods] = useState([]);
  const [moodKey, setMoodKey] = useState('');
  const [moodsLoading, setMoodsLoading] = useState(true);
  const [moodsError, setMoodsError] = useState('');

  const [limit, setLimit] = useState(12);
  const [recommendations, setRecommendations] = useState([]);
  const [recommendationsLoading, setRecommendationsLoading] = useState(false);
  const [recommendationsError, setRecommendationsError] = useState('');

  const loadMoods = useCallback(async () => {
    setMoodsLoading(true);
    setMoodsError('');
    try {
      const list = unwrap(await api('/discover/moods')) || [];
      setMoods(list);
      setMoodKey((current) => current || list[0]?.mood_key || '');
    } catch (requestError) {
      setMoodsError(requestError.message);
    } finally {
      setMoodsLoading(false);
    }
  }, []);

  const loadRecommendations = useCallback(async () => {
    if (!moodKey) return;
    setRecommendationsLoading(true);
    setRecommendationsError('');
    try {
      const list = unwrap(await api('/discover/recommendations', { params: { mood: moodKey, limit } })) || [];
      setRecommendations(list);
    } catch (requestError) {
      setRecommendationsError(requestError.message);
      setRecommendations([]);
    } finally {
      setRecommendationsLoading(false);
    }
  }, [moodKey, limit]);

  useEffect(() => {
    loadMoods();
  }, [loadMoods]);

  useEffect(() => {
    loadRecommendations();
  }, [loadRecommendations]);

  const activeMood = moods.find((mood) => mood.mood_key === moodKey) || null;

  return (
    <div>
      <PageHeader
        eyebrow="Just for you"
        title="Discover by mood"
        description="Tell us how you feel and we will suggest titles from the collection that match."
      />

      <div className="surface-card mb-5 flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-100 text-brand-800">
          <Sparkles size={19} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-ink-900">Rule-based matching, not a black box</p>
          <p className="text-xs leading-relaxed text-ink-600">
            Each mood has a short list of catalogue rules (categories, page-count ranges, and keywords). We score the books that fit
            those rules and explain every pick. No personal data or external AI is involved.
          </p>
        </div>
        <label htmlFor="discover-limit" className="flex shrink-0 items-center gap-2 text-xs font-semibold text-ink-600">
          Show
          <select id="discover-limit" className="field-input min-h-9 w-20 px-2 py-1.5" value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
            {[8, 12, 20].map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      </div>

      <section className="mb-5" aria-labelledby="moods-heading">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="moods-heading" className="text-base font-bold text-ink-900">What are you in the mood for?</h2>
          {activeMood && <span className="badge bg-brand-100 text-brand-800">{activeMood.label || titleCase(activeMood.mood_key)}</span>}
        </div>

        {moodsError ? (
          <div className="surface-card"><ErrorState message={moodsError} onRetry={loadMoods} /></div>
        ) : moodsLoading ? (
          <div className="surface-card flex justify-center py-12"><Spinner size={24} className="text-brand-700" /></div>
        ) : moods.length ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {moods.map((mood) => {
              const Icon = moodIcon(mood.icon || mood.mood_key);
              const selected = mood.mood_key === moodKey;
              const rules = ruleItems(mood.rules).slice(0, 4);
              return (
                <button
                  key={mood.mood_key}
                  type="button"
                  onClick={() => setMoodKey(mood.mood_key)}
                  aria-pressed={selected}
                  className={`surface-card flex items-start gap-3 p-4 text-left transition-colors ${
                    selected ? 'border-brand-500 ring-2 ring-brand-300' : 'hover:border-brand-300 hover:bg-brand-50/40'
                  }`}
                >
                  <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${selected ? 'bg-brand-700 text-white' : 'bg-brand-100 text-brand-800'}`}>
                    <Icon size={20} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-ink-900">{mood.label || titleCase(mood.mood_key)}</span>
                    <span className="mt-1 block text-xs leading-relaxed text-ink-600">{mood.description || 'Browse titles picked for this mood.'}</span>
                    {rules.length > 0 && (
                      <span className="mt-2 flex flex-wrap gap-1.5">
                        {rules.map((rule, index) => (
                          <span key={`${rule}-${index}`} className="badge bg-ink-100 text-ink-600">{rule}</span>
                        ))}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="surface-card"><EmptyState icon={Sparkles} title="No moods configured" description="Mood suggestions will appear once the library sets them up." /></div>
        )}
      </section>

      <section aria-labelledby="recommendations-heading">
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <h2 id="recommendations-heading" className="text-base font-bold text-ink-900">
            {activeMood ? `Picks for “${activeMood.label || titleCase(activeMood.mood_key)}”` : 'Recommended titles'}
          </h2>
          {!recommendationsLoading && !recommendationsError && recommendations.length > 0 && (
            <p className="text-xs text-ink-500">{recommendations.length} suggestion(s), highest score first</p>
          )}
        </div>

        {recommendationsError ? (
          <div className="surface-card"><ErrorState message={recommendationsError} onRetry={loadRecommendations} /></div>
        ) : recommendationsLoading ? (
          <div className="surface-card flex justify-center py-12"><Spinner size={24} className="text-brand-700" /></div>
        ) : recommendations.length ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {recommendations.map((book, index) => (
              <article key={book.id ?? `${book.title}-${index}`} className="surface-card flex gap-4 p-4">
                {book.cover_image_url ? (
                  <img src={book.cover_image_url} alt="" loading="lazy" className="h-28 w-20 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="grid h-28 w-20 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
                    <BookOpen size={26} aria-hidden="true" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-ink-900">{book.title || 'Untitled'}</h3>
                      <p className="truncate text-xs text-ink-500">{book.author || 'Unknown author'}</p>
                    </div>
                    <span className="badge shrink-0 bg-brand-100 text-brand-800">{scoreLabel(book.score)}</span>
                  </div>
                  {book.reason && <p className="mt-2 text-xs leading-relaxed text-ink-600">{book.reason}</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    {book.category_name && <span className="badge bg-sky-100 text-sky-800">{book.category_name}</span>}
                    {Number(book.pages) > 0 && <span className="badge bg-ink-100 text-ink-600">{book.pages} pages</span>}
                    {Number(book.available_copies) > 0 ? (
                      <StatusBadge status="available" label={`${book.available_copies} available`} />
                    ) : (
                      <StatusBadge status="issued" label="All on loan" />
                    )}
                    {(book.tags || []).slice(0, 3).map((tag, tagIndex) => (
                      <span key={`${tag}-${tagIndex}`} className="badge bg-accent-100 text-accent-700">{typeof tag === 'string' ? tag : tag.name || tag.label}</span>
                    ))}
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="surface-card">
            <EmptyState
              icon={BookOpen}
              title="No suggestions yet"
              description="Try a different mood, or check back once more titles have been added to the catalogue."
              action={moods.length > 1 ? <button type="button" className="btn-secondary" onClick={() => setMoodKey(moods.find((mood) => mood.mood_key !== moodKey)?.mood_key || moodKey)}>Try another mood</button> : null}
            />
          </div>
        )}
      </section>
    </div>
  );
}
