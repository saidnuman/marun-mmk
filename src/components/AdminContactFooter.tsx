import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { fetchSuperAdminContacts } from '../lib/api';
import type { SuperAdminContact } from '../types/database';

export function AdminContactFooter() {
  const [contacts, setContacts] = useState<SuperAdminContact[]>([]);

  useEffect(() => {
    let active = true;
    fetchSuperAdminContacts()
      .then((list) => {
        if (active) setContacts(list);
      })
      .catch(() => {
        // silent footer fallback
      });
    return () => {
      active = false;
    };
  }, []);

  if (contacts.length === 0) return null;

  return (
    <footer className="mt-10 border-t border-slate-200 bg-white/70 py-3.5 dark:border-slate-800 dark:bg-slate-900/60">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 text-xs text-slate-500 dark:text-slate-400 sm:px-6">
        <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span className="font-medium text-slate-600 dark:text-slate-300">Süper Admin İletişim:</span>
        {contacts.map((c, idx) => (
          <span key={c.email} className="inline-flex items-center gap-1">
            {idx > 0 && <span className="mx-1 text-slate-300 dark:text-slate-700">•</span>}
            <span>{c.full_name}</span>
            <a
              href={`mailto:${c.email}`}
              className="text-sky-600 hover:underline dark:text-sky-400"
            >
              ({c.email})
            </a>
          </span>
        ))}
      </div>
    </footer>
  );
}
