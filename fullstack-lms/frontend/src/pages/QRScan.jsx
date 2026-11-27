import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowRightLeft,
  BookOpen,
  Camera,
  CameraOff,
  CheckCircle2,
  AlertCircle,
  QrCode,
  ScanLine,
  ShieldAlert,
  Undo2,
  UserRound
} from 'lucide-react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { ErrorState, Field, PageHeader, Spinner } from '../components/ui.jsx';

const GRADES = ['new', 'good', 'worn', 'damaged'];

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.rows)) return value.rows;
  if (Array.isArray(value?.copies)) return value.copies;
  return [];
}

function identify(result, type) {
  const source = result && !Array.isArray(result) ? result : {};
  const entity = source.identity || (type === 'member' ? source.member : source.book) || source.copy || source;
  const secondary =
    entity.membership_no ||
    source.reference ||
    entity.barcode ||
    entity.isbn ||
    (entity.copy_id != null ? `Copy #${entity.copy_id}` : entity.id != null ? `#${entity.id}` : '');
  return {
    name: entity.name || entity.title || entity.member_name || source.label || (type === 'member' ? 'Member' : 'Book'),
    secondary,
    id: entity.id ?? source.id ?? entity.member_id ?? entity.book_id ?? entity.copy_id ?? null,
    status: entity.status || entity.condition_grade || ''
  };
}

export default function QRScan() {
  const { user, member, isStaff } = useAuth();
  const { notify } = useToast();

  const [memberPayload, setMemberPayload] = useState('');
  const [bookPayload, setBookPayload] = useState('');
  const [scanTarget, setScanTarget] = useState('member');
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const [resolvedMember, setResolvedMember] = useState(null);
  const [resolvedBook, setResolvedBook] = useState(null);
  const [resolvingMember, setResolvingMember] = useState(false);
  const [resolvingBook, setResolvingBook] = useState(false);
  const [memberResolveError, setMemberResolveError] = useState('');
  const [bookResolveError, setBookResolveError] = useState('');

  const [issueNotes, setIssueNotes] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [returnGrade, setReturnGrade] = useState('good');
  const [returnNotes, setReturnNotes] = useState('');
  const [issueOpen, setIssueOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [generatorMode, setGeneratorMode] = useState('book');
  const [generatorId, setGeneratorId] = useState('');
  const [generated, setGenerated] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [generatorError, setGeneratorError] = useState('');

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const activeRef = useRef(false);
  const lastCodeRef = useRef('');
  const errorCountRef = useRef(0);
  const scanTargetRef = useRef('member');

  const stopScan = useCallback(() => {
    activeRef.current = false;
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }, []);

  useEffect(() => stopScan, [stopScan]);

  const chooseScanTarget = (target) => {
    scanTargetRef.current = target;
    setScanTarget(target);
  };

  const startScan = async () => {
    if (activeRef.current) {
      stopScan();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof window.BarcodeDetector !== 'function') {
      const message = 'Live QR scanning needs a secure browser with camera and BarcodeDetector support. Use the manual payload fields below.';
      setCameraError(message);
      notify('Live scanning is unavailable here. Use manual entry.', 'warning');
      return;
    }

    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      activeRef.current = true;
      lastCodeRef.current = '';
      errorCountRef.current = 0;
      setScanning(true);

      const tick = async () => {
        if (!activeRef.current) return;
        try {
          const currentVideo = videoRef.current;
          if (currentVideo && currentVideo.readyState >= 2) {
            const codes = await detector.detect(currentVideo);
            errorCountRef.current = 0;
            const code = (codes || []).map((item) => item.rawValue || item.raw_value).find(Boolean);
            if (code && code !== lastCodeRef.current) {
              lastCodeRef.current = code;
              if (scanTargetRef.current === 'member') {
                setMemberPayload(code);
                setResolvedMember(null);
                setMemberResolveError('');
              } else {
                setBookPayload(code);
                setResolvedBook(null);
                setBookResolveError('');
              }
              notify(`${scanTargetRef.current === 'member' ? 'Member' : 'Book'} QR code captured.`, 'success');
              stopScan();
              return;
            }
          }
        } catch {
          errorCountRef.current += 1;
          if (errorCountRef.current >= 3) {
            setCameraError('Scanning stopped after repeated camera errors. Enter the payload manually below.');
            notify('Scanning stopped after repeated errors. Use manual entry.', 'error');
            stopScan();
            return;
          }
        }
        if (activeRef.current) timerRef.current = window.setTimeout(tick, 500);
      };

      timerRef.current = window.setTimeout(tick, 300);
    } catch (requestError) {
      stopScan();
      const message = requestError?.message || 'The camera could not be started.';
      setCameraError(`${message} You can still enter QR payloads manually.`);
      notify('Could not start the camera. Use manual entry.', 'error');
    }
  };

  const resolvePayload = async (type) => {
    const payload = (type === 'member' ? memberPayload : bookPayload).trim();
    if (!payload) {
      notify(`Enter a ${type} payload before resolving.`, 'warning');
      return;
    }
    const setLoading = type === 'member' ? setResolvingMember : setResolvingBook;
    const setError = type === 'member' ? setMemberResolveError : setBookResolveError;
    setLoading(true);
    setError('');
    try {
      const result = unwrap(await api('/qr/resolve', { method: 'POST', body: { payload, action: 'verify' } }));
      const identity = identify(result, type);
      if (type === 'member') setResolvedMember(identity);
      else setResolvedBook(identity);
      notify(`${type === 'member' ? 'Member' : 'Book'} identity resolved.`, 'success');
    } catch (requestError) {
      setError(requestError.message);
      notify(requestError.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const issue = async () => {
    if (!memberPayload.trim() || !bookPayload.trim()) {
      notify('Both a member payload and a book payload are required.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        member_payload: memberPayload.trim(),
        book_payload: bookPayload.trim(),
        notes: issueNotes.trim()
      };
      if (dueAt) {
        const date = new Date(dueAt);
        if (Number.isNaN(date.getTime())) throw new Error('Enter a valid due date and time.');
        payload.due_at = date.toISOString();
      }
      const result = unwrap(await api('/qr/issue', { method: 'POST', body: payload }));
      notify(`Loan issued${result?.id != null ? ` · loan #${result.id}` : ''}.`, 'success');
      setIssueOpen(false);
      setIssueNotes('');
      setDueAt('');
      setResolvedBook(null);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const returnBook = async () => {
    if (!memberPayload.trim() || !bookPayload.trim()) {
      notify('Both a member payload and a book payload are required.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const result = unwrap(
        await api('/qr/return', {
          method: 'POST',
          body: {
            member_payload: memberPayload.trim(),
            book_payload: bookPayload.trim(),
            condition: returnGrade,
            notes: returnNotes.trim()
          }
        })
      );
      notify(`Return recorded${result?.id != null ? ` · #${result.id}` : ''} with condition “${returnGrade}”.`, 'success');
      setReturnOpen(false);
      setReturnNotes('');
      setResolvedBook(null);
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const fetchCode = async (mode, id) => {
    setGenerating(true);
    setGeneratorError('');
    try {
      const requestCode = (codeId) => api(`/qr/code/${mode}/${encodeURIComponent(codeId)}`);
      let response;
      try {
        response = await requestCode(id);
      } catch (requestError) {
        // The QR code endpoint expects a copy ID. If a book ID was entered,
        // fall back to that book's first listed copy.
        if (mode !== 'book' || requestError.status !== 404 || !/^\d+$/.test(id)) throw requestError;
        const detail = unwrap(await api(`/books/${encodeURIComponent(id)}`));
        const copies = toArray(detail?.copies);
        const copyId = copies[0]?.id ?? copies[0]?.copy_id ?? copies[0]?.book_copy_id;
        if (!copyId) throw requestError;
        response = await requestCode(String(copyId));
        notify('Generated a QR code for the first listed copy of this title.', 'info');
      }
      const data = Array.isArray(response) ? response[0] : unwrap(response);
      const payload = data?.payload || data?.code || '';
      if (!payload) throw new Error('The server returned an empty QR payload.');
      setGenerated({ payload, label: data?.label || `${mode === 'book' ? 'Book' : 'Member'} ${id}` });
      notify('QR code generated.', 'success');
    } catch (requestError) {
      setGenerated(null);
      setGeneratorError(requestError.message);
      notify(requestError.message, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const generateCode = (event) => {
    event.preventDefault();
    const id = generatorId.trim();
    if (!id) {
      notify(`Enter a ${generatorMode} ID or barcode first.`, 'warning');
      return;
    }
    fetchCode(generatorMode, id);
  };

  const generateOwnMemberCode = () => {
    const id = user?.member_id ?? member?.id;
    if (!id) {
      notify('Your account is not linked to a member record.', 'warning');
      return;
    }
    setGeneratorMode('member');
    setGeneratorId(String(id));
    fetchCode('member', String(id));
  };

  if (!isStaff) {
    return (
      <div>
        <PageHeader eyebrow="Circulation" title="QR scanning desk" description="Scan member and book QR codes to issue and return books." />
        <div className="surface-card p-5">
          <ErrorState message="QR scanning is available to library staff only." />
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        eyebrow="Circulation"
        title="QR scanning desk"
        description="Scan or enter QR payloads to identify a member and a book, then issue or return it in one step."
        actions={
          <button type="button" className="btn-secondary" onClick={generateOwnMemberCode} disabled={generating}>
            <QrCode size={16} aria-hidden="true" />
            My member QR
          </button>
        }
      />

      <div className="grid gap-5 xl:grid-cols-3">
        <section className="surface-card overflow-hidden xl:col-span-2" aria-labelledby="camera-heading">
          <div className="border-b border-ink-200 px-5 py-4">
            <h2 id="camera-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
              <Camera size={18} className="text-brand-700" aria-hidden="true" />
              Live scanner
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">Point the camera at a QR code. Captured payloads fill the fields below.</p>
          </div>
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-ink-600">Scan for</span>
              {['member', 'book'].map((target) => (
                <button
                  key={target}
                  type="button"
                  className={scanTarget === target ? 'btn-primary min-h-9' : 'btn-secondary min-h-9'}
                  onClick={() => chooseScanTarget(target)}
                  aria-pressed={scanTarget === target}
                >
                  {target === 'member' ? <UserRound size={15} aria-hidden="true" /> : <BookOpen size={15} aria-hidden="true" />}
                  {target === 'member' ? 'Member' : 'Book'}
                </button>
              ))}
              <button type="button" className="btn-secondary min-h-9" onClick={scanning ? stopScan : startScan}>
                {scanning ? <CameraOff size={15} aria-hidden="true" /> : <ScanLine size={15} aria-hidden="true" />}
                {scanning ? 'Stop scan' : 'Start scan'}
              </button>
              {scanning && <span className="badge bg-emerald-100 text-emerald-800"><CheckCircle2 size={13} className="mr-1" aria-hidden="true" />Camera active</span>}
            </div>

            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              aria-label="Live camera preview for QR scanning"
              className="aspect-video w-full rounded-xl bg-ink-900 object-cover"
            />
            {cameraError && (
              <p role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800">
                <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                {cameraError}
              </p>
            )}
            {!scanning && !cameraError && (
              <p className="text-xs text-ink-500">The camera stays off until you choose Start scan. You can always use manual entry instead.</p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Member payload" htmlFor="qr-member-payload" hint="Scanned value or the payload from a member QR code.">
                <textarea
                  id="qr-member-payload"
                  rows={3}
                  className="field-input resize-y font-mono text-xs"
                  value={memberPayload}
                  onChange={(event) => { setMemberPayload(event.target.value); setResolvedMember(null); }}
                  placeholder="e.g. SW-MEMBER-123"
                />
              </Field>
              <Field label="Book payload" htmlFor="qr-book-payload" hint="Scanned value or the payload from a book copy QR code.">
                <textarea
                  id="qr-book-payload"
                  rows={3}
                  className="field-input resize-y font-mono text-xs"
                  value={bookPayload}
                  onChange={(event) => { setBookPayload(event.target.value); setResolvedBook(null); }}
                  placeholder="e.g. SW-BOOK-456"
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-ink-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-ink-900"><UserRound size={16} className="text-brand-700" aria-hidden="true" />Member identity</h3>
                  <button type="button" className="btn-secondary min-h-9" onClick={() => resolvePayload('member')} disabled={resolvingMember}>
                    {resolvingMember && <Spinner size={15} />}
                    Resolve
                  </button>
                </div>
                {memberResolveError ? (
                  <p role="alert" className="mt-3 text-xs text-red-600">{memberResolveError}</p>
                ) : resolvedMember ? (
                  <dl className="mt-3 space-y-1 text-xs">
                    <div className="flex justify-between gap-2"><dt className="text-ink-500">Name</dt><dd className="font-semibold text-ink-900">{resolvedMember.name}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-ink-500">Reference</dt><dd className="font-mono text-ink-800">{resolvedMember.secondary || '—'}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-ink-500">Record</dt><dd className="font-mono text-ink-800">#{resolvedMember.id ?? '—'}</dd></div>
                    {resolvedMember.status && <div className="flex justify-between gap-2"><dt className="text-ink-500">Status</dt><dd className="font-semibold capitalize text-ink-800">{resolvedMember.status}</dd></div>}
                  </dl>
                ) : (
                  <p className="mt-3 text-xs text-ink-500">No member resolved yet.</p>
                )}
              </div>

              <div className="rounded-xl border border-ink-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-ink-900"><BookOpen size={16} className="text-brand-700" aria-hidden="true" />Book identity</h3>
                  <button type="button" className="btn-secondary min-h-9" onClick={() => resolvePayload('book')} disabled={resolvingBook}>
                    {resolvingBook && <Spinner size={15} />}
                    Resolve
                  </button>
                </div>
                {bookResolveError ? (
                  <p role="alert" className="mt-3 text-xs text-red-600">{bookResolveError}</p>
                ) : resolvedBook ? (
                  <dl className="mt-3 space-y-1 text-xs">
                    <div className="flex justify-between gap-2"><dt className="text-ink-500">Book</dt><dd className="font-semibold text-ink-900">{resolvedBook.name}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-ink-500">Reference</dt><dd className="font-mono text-ink-800">{resolvedBook.secondary || '—'}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-ink-500">Record</dt><dd className="font-mono text-ink-800">#{resolvedBook.id ?? '—'}</dd></div>
                    {resolvedBook.status && <div className="flex justify-between gap-2"><dt className="text-ink-500">Status</dt><dd className="font-semibold capitalize text-ink-800">{resolvedBook.status}</dd></div>}
                  </dl>
                ) : (
                  <p className="mt-3 text-xs text-ink-500">No book resolved yet.</p>
                )}
              </div>
            </div>

            {!resolvedMember || !resolvedBook ? (
              <p className="flex items-start gap-2 rounded-xl bg-ink-50 px-3.5 py-3 text-xs text-ink-600">
                <ShieldAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                Resolve both identities before issuing or returning a book.
              </p>
            ) : null}

            <div className="grid gap-4 border-t border-ink-200 pt-4 sm:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                <h3 className="flex items-center gap-2 text-sm font-bold text-ink-900"><ArrowRightLeft size={16} className="text-emerald-700" aria-hidden="true" />Issue a loan</h3>
                <Field label="Optional note" htmlFor="qr-issue-notes">
                  <input id="qr-issue-notes" className="field-input" value={issueNotes} onChange={(event) => setIssueNotes(event.target.value)} placeholder="Desk note" />
                </Field>
                <Field label="Due date & time" htmlFor="qr-due-at" hint="Leave blank to use the library's default loan period.">
                  <input id="qr-due-at" type="datetime-local" className="field-input" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
                </Field>
                <button type="button" className="btn-primary w-full" onClick={() => setIssueOpen(true)} disabled={busy}>
                  <ArrowRightLeft size={16} aria-hidden="true" />
                  Issue book
                </button>
              </div>

              <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/50 p-4">
                <h3 className="flex items-center gap-2 text-sm font-bold text-ink-900"><Undo2 size={16} className="text-sky-700" aria-hidden="true" />Record a return</h3>
                <Field label="Return condition" htmlFor="qr-return-condition" required>
                  <select id="qr-return-condition" className="field-input" value={returnGrade} onChange={(event) => setReturnGrade(event.target.value)}>
                    {GRADES.map((grade) => <option key={grade} value={grade}>{grade[0].toUpperCase() + grade.slice(1)}</option>)}
                  </select>
                </Field>
                <Field label="Optional note" htmlFor="qr-return-notes">
                  <input id="qr-return-notes" className="field-input" value={returnNotes} onChange={(event) => setReturnNotes(event.target.value)} placeholder="e.g. minor cover wear" />
                </Field>
                <button type="button" className="btn-secondary w-full" onClick={() => setReturnOpen(true)} disabled={busy}>
                  <Undo2 size={16} aria-hidden="true" />
                  Return book
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="surface-card h-fit overflow-hidden" aria-labelledby="qr-generator-heading">
          <div className="border-b border-ink-200 px-5 py-4">
            <h2 id="qr-generator-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
              <QrCode size={18} className="text-brand-700" aria-hidden="true" />
              QR generator
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">Print or display a code for a book copy or member record.</p>
          </div>
          <form onSubmit={generateCode} className="space-y-4 p-5">
            <div className="flex gap-2 rounded-xl bg-ink-100 p-1" role="tablist" aria-label="QR code type">
              {['book', 'member'].map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={generatorMode === mode}
                  className={`min-h-9 flex-1 rounded-lg text-sm font-semibold ${generatorMode === mode ? 'bg-white text-brand-700 shadow-sm' : 'text-ink-600'}`}
                  onClick={() => { setGeneratorMode(mode); setGeneratorId(''); setGenerated(null); setGeneratorError(''); }}
                >
                  {mode === 'book' ? 'Book' : 'Member'}
                </button>
              ))}
            </div>
            <Field
              label={generatorMode === 'book' ? 'Copy ID (or book ID)' : 'Member record ID'}
              htmlFor="qr-generator-id"
              hint={generatorMode === 'book' ? 'Codes are issued per copy; a book ID uses its first listed copy.' : undefined}
            >
              <input
                id="qr-generator-id"
                className="field-input"
                value={generatorId}
                onChange={(event) => setGeneratorId(event.target.value)}
                placeholder={generatorMode === 'book' ? 'e.g. 1042' : 'e.g. 8'}
              />
            </Field>
            <button type="submit" className="btn-primary w-full" disabled={generating}>
              {generating ? <Spinner size={16} /> : <QrCode size={16} aria-hidden="true" />}
              Generate code
            </button>
            {generatorError && <p role="alert" className="text-xs text-red-600">{generatorError}</p>}

            <div className="flex flex-col items-center rounded-xl border border-dashed border-ink-300 bg-white p-5 text-center">
              {generated ? (
                <>
                  <QRCodeSVG value={generated.payload} size={180} level="M" marginSize={1} title={generated.label} className="max-w-full" />
                  <p className="mt-3 text-sm font-bold text-ink-900">{generated.label}</p>
                  <code className="mt-1.5 break-all rounded-lg bg-ink-50 px-2 py-1 font-mono text-[11px] text-ink-600">{generated.payload}</code>
                </>
              ) : (
                <>
                  <QrCode size={36} className="text-ink-300" aria-hidden="true" />
                  <p className="mt-3 text-xs text-ink-500">The generated QR code will appear here.</p>
                </>
              )}
            </div>
          </form>
        </section>
      </div>

      <ConfirmDialog
        open={issueOpen}
        onClose={() => setIssueOpen(false)}
        onConfirm={issue}
        title="Issue this book?"
        message={`The book will be issued to ${resolvedMember?.name || 'the resolved member'}${dueAt ? ` with a due date of ${new Date(dueAt).toLocaleString()}` : ' using the default loan period'}.`}
        confirmLabel="Issue book"
        destructive={false}
        loading={busy}
      />
      <ConfirmDialog
        open={returnOpen}
        onClose={() => setReturnOpen(false)}
        onConfirm={returnBook}
        title="Record this return?"
        message={`The book will be returned with condition “${returnGrade}”. Any applicable fines will be calculated automatically.`}
        confirmLabel="Record return"
        destructive={false}
        loading={busy}
      />
    </div>
  );
}
