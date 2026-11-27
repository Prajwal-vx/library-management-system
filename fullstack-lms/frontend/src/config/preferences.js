import { useEffect, useState } from 'react';

export const PREFERENCES_EVENT = 'shelfwise:preferences';

const THEME_KEY = 'shelfwise.theme';
const LANGUAGE_KEY = 'shelfwise.language';

const translations = {
  en: {},
  es: {
    Workspace: 'Espacio de trabajo',
    'Sign out': 'Cerrar sesión',
    'Skip to content': 'Ir al contenido',
    'Close navigation': 'Cerrar navegación',
    'Open navigation': 'Abrir navegación',
    'Search books': 'Buscar libros',
    'Search books…': 'Buscar libros…',
    'My workspace': 'Mi espacio',
    'View my fines': 'Ver mis multas',
    'View reports': 'Ver informes',
    More: 'Más',
    Shelfwise: 'Shelfwise',
    Dashboard: 'Panel',
    Books: 'Libros',
    'Shelf locator': 'Localizador de estantería',
    'Mood finder': 'Buscador por ánimo',
    'Book passport': 'Pasaporte del libro',
    Members: 'Miembros',
    Loans: 'Préstamos',
    'My loans': 'Mis préstamos',
    Reservations: 'Reservas',
    Fines: 'Multas',
    'Return drop-box': 'Buzón de devolución',
    'Lost & damaged': 'Perdidos y dañados',
    'Study circles': 'Círculos de estudio',
    'Book requests': 'Solicitudes de libros',
    Challenges: 'Retos',
    'Notice board': 'Tablón de anuncios',
    Notifications: 'Notificaciones',
    'Borrowing trust': 'Confianza de préstamo',
    'Digital card': 'Carné digital',
    Reports: 'Informes',
    'Audit trail': 'Registro de actividad',
    Users: 'Usuarios',
    'Offline & sync': 'Sin conexión y sincronización',
    Settings: 'Configuración',
    'Streaks & badges': 'Rachas e insignias',
    Wishlist: 'Lista de deseos',
    Reviews: 'Reseñas',
    'My reading': 'Mi lectura',
    'Reading lists': 'Listas de lectura',
    'Due reminders': 'Recordatorios',
    'Swap & donate': 'Intercambio y donación',
    'Fine waivers': 'Perdonar multas',
    'Study rooms': 'Salas de estudio',
    'QR check-in/out': 'Entrada/salida QR',
    'Book condition': 'Estado del libro',
    'Demand heatmap': 'Mapa de demanda',
    Overview: 'Resumen',
    'Shelf locator': 'Localizador de estantería',
    'Mood-based finder': 'Buscador por estado de ánimo',
    'Book passport': 'Pasaporte del libro',
    'Return drop-box': 'Buzón de devolución',
    'Lost & damaged reports': 'Informes de pérdida y daño',
    'Group borrowing & study circles': 'Préstamo grupal y círculos de estudio',
    'Book request box': 'Buzón de solicitudes',
    'Reading challenges': 'Retos de lectura',
    'Notice board & events': 'Tablón y eventos',
    'Borrowing trust': 'Confianza de préstamo',
    'Digital library card': 'Carné digital',
    'Activity & audit trail': 'Registro de actividad',
    'Offline mode & sync': 'Modo sin conexión',
    'Reading streaks & badges': 'Rachas e insignias',
    'Book wishlist': 'Lista de deseos',
    'Community reviews': 'Reseñas de la comunidad',
    'Personal reading dashboard': 'Mi panel de lectura',
    'Reading lists & course packs': 'Listas de lectura y paquetes',
    'Smart due-date reminders': 'Recordatorios inteligentes',
    'Book swap & donation corner': 'Intercambio y donaciones',
    'Fine forgiveness': 'Perdón de multas',
    'Silent study room booking': 'Reserva de sala silenciosa',
    'QR check-in / check-out': 'Entrada / salida QR',
    'Popularity heatmap': 'Mapa de popularidad',
    'Appearance & language': 'Apariencia e idioma',
    'Advanced modules': 'Módulos avanzados',
    'Course reading': 'Lecturas por curso',
    'Research workspace': 'Espacio de investigación',
    'Inter-library': 'Préstamo interbibliotecario',
    'Self-service kiosk': 'Quiosco de autoservicio',
    'Inventory audit': 'Auditoría de inventario',
    'Digital library': 'Biblioteca digital',
    'Acquisitions': 'Adquisiciones',
    'Equipment lending': 'Préstamo de equipos',
    'Events & workshops': 'Eventos y talleres',
    'Helpdesk': 'Centro de ayuda',
    'Renewals & appeals': 'Renovaciones y apelaciones',
    'Accessible reading': 'Lectura accesible',
    'Occupancy': 'Ocupación',
    'Donation offers': 'Ofertas de donación',
    'Privacy center': 'Centro de privacidad',
    'Course-based reading lists': 'Listas de lectura por curso',
    'Academic research workspace': 'Espacio de investigación académica',
    'Inter-library resource sharing': 'Préstamo interbibliotecario',
    'Self-service borrowing kiosk': 'Quiosco de préstamo automático',
    'Smart inventory audit': 'Auditoría inteligente de inventario',
    'Digital resource library': 'Biblioteca de recursos digitales',
    'Book acquisition workflow': 'Flujo de adquisición de libros',
    'Educational equipment lending': 'Préstamo de equipo educativo',
    'Digital librarian helpdesk': 'Centro de ayuda bibliotecaria',
    'Renewal & fine appeals': 'Renovaciones y apelaciones de multas',
    'Accessible reading environment': 'Entorno de lectura accesible',
    'Occupancy intelligence': 'Inteligencia de ocupación',
    'Donation & book exchange': 'Donaciones e intercambio de libros',
    'Privacy & data governance': 'Privacidad y gobernanza de datos'
  }
};

export function getPreferences() {
  if (typeof window === 'undefined') return { theme: 'light', language: 'en' };
  return {
    theme: localStorage.getItem(THEME_KEY) || 'light',
    language: localStorage.getItem(LANGUAGE_KEY) || 'en'
  };
}

export function applyPreferences({ theme, language }) {
  if (typeof window === 'undefined') return;
  if (theme) {
    localStorage.setItem(THEME_KEY, theme);
    document.documentElement.dataset.theme = theme;
  }
  if (language) {
    localStorage.setItem(LANGUAGE_KEY, language);
    document.documentElement.lang = language;
  }
  window.dispatchEvent(new CustomEvent(PREFERENCES_EVENT, { detail: { theme, language } }));
}

export function translate(value, language = getPreferences().language) {
  if (!value) return value;
  return translations[language]?.[value] || value;
}

export function usePreferences() {
  const [preferences, setPreferences] = useState(getPreferences);

  useEffect(() => {
    const initial = getPreferences();
    document.documentElement.dataset.theme = initial.theme;
    document.documentElement.lang = initial.language;

    const handle = (event) => {
      const next = { ...getPreferences(), ...(event.detail || {}) };
      setPreferences(next);
      document.documentElement.dataset.theme = next.theme;
      document.documentElement.lang = next.language;
    };
    window.addEventListener(PREFERENCES_EVENT, handle);
    window.addEventListener('storage', handle);
    return () => {
      window.removeEventListener(PREFERENCES_EVENT, handle);
      window.removeEventListener('storage', handle);
    };
  }, []);

  return {
    ...preferences,
    t: (value) => translate(value, preferences.language)
  };
}
