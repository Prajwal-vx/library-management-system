import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { PageHeader } from '../components/ui.jsx';

export default function NotFound() {
  return (
    <div className="surface-card mx-auto max-w-xl p-8 text-center">
      <PageHeader eyebrow="404" title="That page is not on the shelf" description="The link may be outdated, or the page may have been moved." />
      <span className="mx-auto mb-6 grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700">
        <Compass size={26} aria-hidden="true" />
      </span>
      <Link to="/dashboard" className="btn-primary">
        Back to dashboard
      </Link>
    </div>
  );
}
