import { useMemo, useState } from 'react';
import { Eye, LogOut, Search, Shield, ShieldCheck, User, X } from 'lucide-react';
import { useAuth, type PreviewTarget } from '../contexts/AuthContext';
import { getMemberEmailList } from '../lib/emailUtils';
import type { Member, SuperAdmin, Team } from '../types/database';

interface PreviewPickerModalProps {
  teams: Team[];
  allMembers: Member[];
  superAdmins?: SuperAdmin[];
  onClose: () => void;
}

/**
 * Veritabanındaki üyeleri gerçek oturum çözümleme kurallarına göre (e-posta bazlı tekilleştirerek,
 * e-postası olmayanları satır bazlı koruyarak) önizleme hedeflerine dönüştürür.
 */
function buildPreviewTargets(
  teams: Team[],
  allMembers: Member[],
  superAdmins: SuperAdmin[],
  includeSuperAdmins: boolean,
  currentUserEmail: string,
): PreviewTarget[] {
  const teamMap = new Map<string, Team>();
  for (const t of teams) {
    teamMap.set(t.id, t);
  }

  const normalizedSelf = currentUserEmail.trim().toLowerCase();
  const adminByEmail = new Map<string, SuperAdmin>();
  for (const admin of superAdmins) {
    adminByEmail.set(admin.email.trim().toLowerCase(), admin);
  }

  // Group all member rows by any matching normalized email (primary OR secondary); otherwise by member.id
  const groups = new Map<string, Member[]>();
  const emailToGroupKey = new Map<string, string>();

  for (const m of allMembers) {
    const emails = getMemberEmailList(m.email, m.secondary_email);
    let key: string | undefined;
    for (const em of emails) {
      const found = emailToGroupKey.get(em);
      if (found) {
        key = found;
        break;
      }
    }
    if (!key) {
      key = emails.length > 0 ? `email:${emails[0]}` : `id:${m.id}`;
    }
    for (const em of emails) {
      emailToGroupKey.set(em, key);
    }
    const list = groups.get(key) ?? [];
    list.push(m);
    groups.set(key, list);
  }

  const targets: PreviewTarget[] = [];
  const consumedAdminEmails = new Set<string>();

  // 1) Process all member groups (and merge SuperAdmin hat if present -> UNION)
  for (const [key, rows] of groups.entries()) {
    const allEmailsSet = new Set<string>();
    for (const r of rows) {
      for (const em of getMemberEmailList(r.email, r.secondary_email)) {
        allEmailsSet.add(em);
      }
    }
    const allEmails = Array.from(allEmailsSet);
    if (allEmails.includes(normalizedSelf)) continue;

    let matchedAdmin: SuperAdmin | undefined;
    for (const em of allEmails) {
      const found = adminByEmail.get(em);
      if (found) {
        matchedAdmin = found;
        break;
      }
    }

    if (matchedAdmin) {
      consumedAdminEmails.add(matchedAdmin.email.trim().toLowerCase());
      if (!includeSuperAdmins || matchedAdmin.is_founder) {
        continue;
      }
    }

    const captainRows = rows.filter((r) => r.role === 'Takım Kaptanı');
    const isCaptain = captainRows.length > 0;
    const primaryRow = isCaptain ? captainRows[0] : rows[0];

    const captainTeamIds = Array.from(new Set(captainRows.map((r) => r.team_id)));
    const capSet = new Set(captainTeamIds);
    const allAffiliatedTeamIds = Array.from(new Set(rows.map((r) => r.team_id)));
    const memberOnlyTeamIds = allAffiliatedTeamIds.filter((tid) => !capSet.has(tid));
    const isHybridMember = isCaptain && memberOnlyTeamIds.length > 0;

    const teamNames = allAffiliatedTeamIds
      .map((tid) => {
        const name = teamMap.get(tid)?.name;
        if (!name) return undefined;
        if (isHybridMember || matchedAdmin) {
          return `${name} (${capSet.has(tid) ? 'Takım Kaptanı' : 'Üye'})`;
        }
        return name;
      })
      .filter((name): name is string => Boolean(name));

    const normEmail = matchedAdmin
      ? matchedAdmin.email.trim().toLowerCase()
      : (allEmails[0] ?? '');
    const secondaryEmail =
      allEmails.find((em) => em !== normEmail) ?? null;

    if (matchedAdmin) {
      const isFull = Boolean(matchedAdmin.can_manage_admins);
      const baseAdminLabel = isFull ? 'Tam Yetkili Süper Admin' : 'Standart Süper Admin';
      const extraHat = isCaptain ? ' + Takım Kaptanı' : ' + Üye';
      targets.push({
        key: `admin:${matchedAdmin.id}`,
        fullName: matchedAdmin.full_name,
        email: normEmail,
        secondaryEmail,
        allEmails,
        memberIds: rows.map((r) => r.id),
        effectiveRole: 'super_admin',
        isFounder: false,
        canManageAdmins: isFull,
        isFullSuperAdmin: isFull,
        isStandardSuperAdmin: !isFull,
        isAnySuperAdmin: true,
        roleBadgeLabel: `${isFull ? 'Tam Yetkili' : 'Standart Admin'}${extraHat}`,
        roleDetailLabel: `${baseAdminLabel}${extraHat}`,
        teamNames: ['Yönetim Paneli', ...teamNames],
        captainTeamIds,
        memberTeamIds: memberOnlyTeamIds,
        allAffiliatedTeamIds,
      });
      continue;
    }

    let roleDetailLabel = isHybridMember ? 'Hibrit (Takım Kaptanı + Üye)' : 'Takım Kaptanı';
    let roleBadgeLabel = isHybridMember ? 'Hibrit' : 'Takım Kaptanı';

    if (!isCaptain) {
      const uniqueRoles = Array.from(new Set(rows.map((r) => r.role)));
      const nonGenericRoles = uniqueRoles.filter((r) => r !== 'Üye');
      if (nonGenericRoles.length > 0) {
        roleDetailLabel = `Üye / ${nonGenericRoles.join(', ')}`;
        roleBadgeLabel = nonGenericRoles.length === 1 ? nonGenericRoles[0] : 'Üye';
      } else {
        roleDetailLabel = 'Üye';
        roleBadgeLabel = 'Üye';
      }
    }

    targets.push({
      key,
      fullName: primaryRow.full_name,
      email: normEmail,
      secondaryEmail,
      allEmails,
      memberIds: rows.map((r) => r.id),
      effectiveRole: isCaptain ? 'captain' : 'member',
      isFounder: false,
      canManageAdmins: false,
      isFullSuperAdmin: false,
      isStandardSuperAdmin: false,
      isAnySuperAdmin: false,
      roleBadgeLabel,
      roleDetailLabel,
      teamNames,
      captainTeamIds,
      memberTeamIds: memberOnlyTeamIds,
      allAffiliatedTeamIds,
    });
  }

  // 2) Add remaining SuperAdmins who are not in any team
  if (includeSuperAdmins) {
    for (const admin of superAdmins) {
      const normEmail = admin.email.trim().toLowerCase();
      if (normEmail === normalizedSelf || admin.is_founder || consumedAdminEmails.has(normEmail)) {
        continue;
      }
      const isFull = Boolean(admin.can_manage_admins);
      targets.push({
        key: `admin:${admin.id}`,
        fullName: admin.full_name,
        email: normEmail,
        allEmails: [normEmail],
        memberIds: [],
        effectiveRole: 'super_admin',
        isFounder: false,
        canManageAdmins: isFull,
        isFullSuperAdmin: isFull,
        isStandardSuperAdmin: !isFull,
        isAnySuperAdmin: true,
        roleBadgeLabel: isFull ? 'Tam Yetkili Admin' : 'Standart Admin',
        roleDetailLabel: isFull ? 'Tam Yetkili Süper Admin' : 'Standart Süper Admin',
        teamNames: ['Tüm Takımlar (Yönetim Paneli)'],
        captainTeamIds: [],
        memberTeamIds: [],
        allAffiliatedTeamIds: [],
      });
    }
  }

  const roleOrder: Record<PreviewTarget['effectiveRole'], number> = {
    super_admin: 0,
    captain: 1,
    member: 2,
  };

  return targets.sort((a, b) => {
    if (a.effectiveRole !== b.effectiveRole) {
      return roleOrder[a.effectiveRole] - roleOrder[b.effectiveRole];
    }
    return a.fullName.localeCompare(b.fullName, 'tr');
  });
}

export function PreviewPickerModal({
  teams,
  allMembers,
  superAdmins = [],
  onClose,
}: PreviewPickerModalProps) {
  const { realProfile, startPreview } = useAuth();
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'super_admin' | 'captain' | 'member'>('all');

  const isFounder = Boolean(realProfile?.is_founder);

  const targets = useMemo(
    () =>
      buildPreviewTargets(
        teams,
        allMembers,
        superAdmins,
        isFounder,
        realProfile?.email ?? '',
      ),
    [teams, allMembers, superAdmins, isFounder, realProfile?.email],
  );

  const filteredTargets = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    return targets.filter((t) => {
      if (roleFilter !== 'all' && t.effectiveRole !== roleFilter) return false;
      if (!q) return true;
      return (
        t.fullName.toLocaleLowerCase('tr').includes(q) ||
        t.email.toLocaleLowerCase('tr').includes(q) ||
        (t.secondaryEmail ?? '').toLocaleLowerCase('tr').includes(q) ||
        (t.allEmails ?? []).some((em) => em.toLocaleLowerCase('tr').includes(q)) ||
        t.teamNames.some((name) => name.toLocaleLowerCase('tr').includes(q)) ||
        t.roleDetailLabel.toLocaleLowerCase('tr').includes(q)
      );
    });
  }, [targets, query, roleFilter]);

  // Security guard: never render for non-super-admins
  if (realProfile?.role !== 'super_admin') return null;

  const handleSelect = (target: PreviewTarget) => {
    startPreview(target, { teams, members: allMembers });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-950/70 dark:text-sky-400">
              <Eye className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Gözüyle Gör (Önizleme)</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Gerçek oturumunuz kapanmadan bir üyenin arayüzünü birebir test edin.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-slate-200 p-4 space-y-3 dark:border-slate-800">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ad-soyad, takım, görev veya e-posta ara..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all' as const, label: `Tümü (${targets.length})` },
                ...(isFounder
                  ? [
                      {
                        id: 'super_admin' as const,
                        label: `Süper Adminler (${targets.filter((t) => t.effectiveRole === 'super_admin').length})`,
                      },
                    ]
                  : []),
                {
                  id: 'captain' as const,
                  label: `Kaptanlar (${targets.filter((t) => t.effectiveRole === 'captain').length})`,
                },
                {
                  id: 'member' as const,
                  label: `Üyeler (${targets.filter((t) => t.effectiveRole === 'member').length})`,
                },
              ]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setRoleFilter(f.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  roleFilter === f.id
                    ? 'bg-slate-900 text-white dark:bg-sky-600'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
          {filteredTargets.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Aramanızla eşleşen kayıtlı üye bulunamadı.
            </div>
          ) : (
            filteredTargets.map((target) => (
              <button
                key={target.key}
                type="button"
                onClick={() => handleSelect(target)}
                className="w-full flex items-center justify-between gap-3 px-5 py-3 text-left hover:bg-sky-50/70 dark:hover:bg-sky-950/30 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {target.fullName}
                    </span>
                    <span
                      className={`shrink-0 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                        target.effectiveRole === 'super_admin'
                          ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300'
                          : target.effectiveRole === 'captain'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {target.effectiveRole === 'super_admin' ? (
                        <ShieldCheck className="h-2.5 w-2.5" />
                      ) : target.effectiveRole === 'captain' ? (
                        <Shield className="h-2.5 w-2.5" />
                      ) : (
                        <User className="h-2.5 w-2.5" />
                      )}
                      {target.roleDetailLabel}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                    {target.teamNames.length > 0 ? target.teamNames.join(', ') : 'Takım bilgisi yok'}
                    {target.email
                      ? ` • ${target.email}${target.secondaryEmail ? `, ${target.secondaryEmail}` : ''}`
                      : ' • E-posta yok (Google ile giriş yapamaz)'}
                  </p>
                </div>
                <span className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  Önizle
                </span>
              </button>
            ))
          )}
        </div>

        <div className="border-t border-slate-200 bg-slate-50 px-5 py-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
          Önizleme modunda tüm formlar ve butonlar test edilebilir; veritabanına hiçbir yazma yapılmaz.
        </div>
      </div>
    </div>
  );
}

export function PreviewFloatingBadge() {
  const { isPreviewMode, previewTarget, exitPreview } = useAuth();

  if (!isPreviewMode || !previewTarget) return null;

  return (
    <div
      role="region"
      aria-label="Önizleme Modu Bilgisi"
      className="fixed bottom-4 left-4 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-amber-300/90 bg-white/95 p-3.5 shadow-xl backdrop-blur dark:border-amber-700/70 dark:bg-slate-900/95"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300">
            <Eye className="h-3.5 w-3.5" />
          </span>
          <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
            Önizleme: {previewTarget.fullName} ({previewTarget.roleBadgeLabel})
          </p>
        </div>
      </div>

      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
        Bu bölüm sadece test amaçlıdır; diğer rollerle empati sağlar, hiçbir değişiklik veritabanına kaydedilmez.
      </p>

      {!previewTarget.email && !previewTarget.secondaryEmail && (
        <p className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
          Bu üyenin e-postası kayıtlı değil (Google ile giriş yapamaz)
        </p>
      )}

      <div className="mt-2.5 flex justify-end">
        <button
          type="button"
          onClick={exitPreview}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          Önizlemeden Çık
        </button>
      </div>
    </div>
  );
}
