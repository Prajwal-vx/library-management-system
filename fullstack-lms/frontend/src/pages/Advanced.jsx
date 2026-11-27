import { Link } from 'react-router-dom';
import {
  Accessibility,
  Activity,
  ArrowUpRight,
  BookOpen,
  Building2,
  CalendarDays,
  ClipboardCheck,
  FileText,
  FlaskConical,
  Gift,
  GraduationCap,
  Laptop,
  LifeBuoy,
  ScanLine,
  Scale,
  ShieldCheck,
  ShoppingCart
} from 'lucide-react';
import { PageHeader, StatCard } from '../components/ui.jsx';
import { useAuth } from '../auth/AuthContext.jsx';

const MODULES = [
  { to: '/courses', label: 'Course reading lists', icon: GraduationCap, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P1' },
  { to: '/research', label: 'Research workspace', icon: FlaskConical, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P1' },
  { to: '/interlibrary', label: 'Inter-library sharing', icon: Building2, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P1' },
  { to: '/kiosk', label: 'Self-service kiosk', icon: ScanLine, roles: ['admin', 'librarian'], priority: 'P0' },
  { to: '/inventory-audit', label: 'Inventory audit', icon: ClipboardCheck, roles: ['admin', 'librarian'], priority: 'P0' },
  { to: '/digital-resources', label: 'Digital resources', icon: FileText, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P1' },
  { to: '/acquisitions', label: 'Acquisition workflow', icon: ShoppingCart, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P0' },
  { to: '/equipment', label: 'Equipment lending', icon: Laptop, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P0' },
  { to: '/events', label: 'Events & workshops', icon: CalendarDays, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P0' },
  { to: '/helpdesk', label: 'Librarian helpdesk', icon: LifeBuoy, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P0' },
  { to: '/appeals', label: 'Renewals & fine appeals', icon: Scale, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P0' },
  { to: '/accessibility', label: 'Accessible reading', icon: Accessibility, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P1' },
  { to: '/occupancy', label: 'Occupancy intelligence', icon: Activity, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P1' },
  { to: '/donations', label: 'Donation & exchange', icon: Gift, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P1' },
  { to: '/privacy', label: 'Privacy governance', icon: ShieldCheck, roles: ['admin', 'librarian', 'faculty', 'member'], priority: 'P0' }
];

export default function Advanced() {
  const { user } = useAuth();
  const visible = MODULES.filter((module) => module.roles.includes(user?.role));
  const p0 = visible.filter((module) => module.priority === 'P0').length;

  return (
    <div>
      <PageHeader
        eyebrow="Advanced services"
        title="Academic & operations workspace"
        description="New modules extend the library with course-aware reading, research, resource sharing, and privacy-conscious operations."
        actions={<Link to="/books" className="btn-secondary">Browse catalogue</Link>}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Available modules" value={visible.length} hint="Based on your role" icon={BookOpen} />
        <StatCard label="Priority P0" value={p0} hint="Highest value / lower complexity" icon={Activity} tone="amber" />
        <StatCard label="Citation styles" value="3" hint="APA, MLA, IEEE" icon={FileText} tone="blue" />
        <StatCard label="Hardware required" value="None" hint="RFID/sensors are optional" icon={ScanLine} tone="green" />
      </div>

      <section className="surface-card overflow-hidden" aria-labelledby="advanced-modules-heading">
        <div className="flex items-center justify-between border-b border-ink-200 px-5 py-4">
          <div>
            <h2 id="advanced-modules-heading" className="text-base font-bold text-ink-900">Module directory</h2>
            <p className="mt-0.5 text-xs text-ink-500">Every module uses the same API envelope, validation, role checks, and audit logging.</p>
          </div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map(({ to, label, icon: Icon, priority }) => (
            <Link
              key={to}
              to={to}
              className="group flex items-center gap-3 rounded-xl border border-ink-200 p-4 transition-colors hover:border-brand-300 hover:bg-brand-50/50"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                <Icon size={20} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-ink-900">{label}</span>
                <span className="text-xs text-ink-500">{to}</span>
              </span>
              <span className="badge bg-ink-100 text-ink-700">{priority}</span>
              <ArrowUpRight size={16} className="text-ink-400 transition-colors group-hover:text-brand-700" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
