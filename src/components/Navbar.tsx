import { Bell, Eye, LogOut, Moon, Sun, Shield } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import type { Team } from '../types/database';

interface NavbarProps {
  pendingCount?: number;
  onOpenNotifications?: () => void;
  onOpenPreviewPicker?: () => void;
  teamsForSwitcher?: Team[];
  selectedTeamId?: string;
  onSelectTeam?: (teamId: string) => void;
  teamRoleBadges?: Record<string, string>;
  activeRoleOverride?: 'captain' | 'member';
}

export function Navbar({
  pendingCount = 0,
  onOpenNotifications,
  onOpenPreviewPicker,
  teamsForSwitcher,
  selectedTeamId,
  onSelectTeam,
  teamRoleBadges,
  activeRoleOverride,
}: NavbarProps) {
  const { capabilities, profile, realProfile, isPreviewMode, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const effectiveRole = activeRoleOverride ?? profile?.role;
  const adminExtraHat =
    effectiveRole === 'super_admin' && (capabilities?.captain_team_ids?.length ?? 0) > 0
      ? ' + Kaptan'
      : effectiveRole === 'super_admin' && (capabilities?.member_team_ids?.length ?? 0) > 0
        ? ' + Üye'
        : '';
  const roleLabel =
    effectiveRole === 'super_admin'
      ? profile?.is_founder
        ? 'Kurucu Süper Admin'
        : profile?.can_manage_admins
          ? `Tam Yetkili Süper Admin${adminExtraHat}`
          : `Standart Süper Admin${adminExtraHat}`
      : effectiveRole === 'captain'
        ? 'Takım Kaptanı'
        : 'Üye (Salt Okunur)';

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
  <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
    <div className="flex items-center gap-3 min-w-0">
      <img
        src={`${import.meta.env.BASE_URL}logo.png`}
        alt="MMK Logo"
        className="h-9 w-9 shrink-0 rounded-lg object-contain"
      />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
            MMK Yönetim Paneli
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            <Shield className="h-3 w-3 text-sky-600 dark:text-sky-400" />
            {roleLabel}
          </span>
        </div>
        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
          {profile?.full_name || profile?.email}
        </p>
      </div>
    </div>

        <div className="flex items-center gap-2">
          {teamsForSwitcher && teamsForSwitcher.length > 1 && onSelectTeam && (
            <select
              value={selectedTeamId}
              onChange={(e) => onSelectTeam(e.target.value)}
              aria-label="Takım Seçici"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {teamsForSwitcher.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {teamRoleBadges?.[t.id] ? ` • ${teamRoleBadges[t.id]}` : ''}
                </option>
              ))}
            </select>
          )}

          {realProfile?.role === 'super_admin' && !isPreviewMode && onOpenPreviewPicker && (
            <button
              type="button"
              onClick={onOpenPreviewPicker}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              title="Bir üyenin gözünden paneli önizle"
            >
              <Eye className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span className="hidden sm:inline">Gözüyle Gör</span>
            </button>
          )}

          {profile?.role === 'super_admin' && onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              className="relative inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              <span className="hidden sm:inline">Onay Bekleyenler</span>
              {pendingCount > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white">
                  {pendingCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 cursor-pointer"
            title={theme === 'dark' ? 'Açık Tema' : 'Koyu Tema'}
            aria-label="Tema Değiştir"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            title="Çıkış Yap"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden md:inline">Çıkış</span>
          </button>
        </div>
      </div>
    </header>
  );
}
