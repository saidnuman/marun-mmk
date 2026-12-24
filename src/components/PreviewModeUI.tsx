import { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  InputAdornment,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import LogoutIcon from '@mui/icons-material/Logout';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlined';
import SearchIcon from '@mui/icons-material/Search';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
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

  if (realProfile?.role !== 'super_admin') return null;

  const handleSelect = (target: PreviewTarget) => {
    startPreview(target, { teams, members: allMembers });
    onClose();
  };

  const filterChips = [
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
  ];

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
          <VisibilityOutlinedIcon color="primary" fontSize="small" />
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
              Gözüyle Gör (Önizleme)
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Gerçek oturumunuz kapanmadan bir üyenin arayüzünü birebir test edin.
            </Typography>
          </Box>
        </Stack>
        <IconButton size="small" onClick={onClose} aria-label="Kapat">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ p: 0 }}>
        <Stack spacing={1.5} sx={{ p: 2, borderBottom: 1, borderColor: 'divider' }}>
          <TextField
            autoFocus
            fullWidth
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ad-soyad, takım, görev veya e-posta ara..."
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" color="action" />
                  </InputAdornment>
                ),
              },
            }}
          />
          <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap' }}>
            {filterChips.map((f) => (
              <Chip
                key={f.id}
                label={f.label}
                clickable
                color={roleFilter === f.id ? 'primary' : 'default'}
                variant={roleFilter === f.id ? 'filled' : 'outlined'}
                onClick={() => setRoleFilter(f.id)}
              />
            ))}
          </Stack>
        </Stack>

        <Box sx={{ maxHeight: 380, overflowY: 'auto' }}>
          {filteredTargets.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 5 }}>
              Aramanızla eşleşen kayıtlı üye bulunamadı.
            </Typography>
          ) : (
            <List disablePadding>
              {filteredTargets.map((target, idx) => (
                <ListItemButton
                  key={target.key}
                  divider={idx < filteredTargets.length - 1}
                  onClick={() => handleSelect(target)}
                  sx={{ py: 1.25, px: 2.5 }}
                >
                  <ListItemText
                    primary={
                      <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {target.fullName}
                        </Typography>
                        <Chip
                          size="small"
                          variant="outlined"
                          color={
                            target.effectiveRole === 'super_admin'
                              ? 'primary'
                              : target.effectiveRole === 'captain'
                                ? 'warning'
                                : 'default'
                          }
                          icon={
                            target.effectiveRole === 'super_admin' ? (
                              <VerifiedUserOutlinedIcon sx={{ fontSize: 13 }} />
                            ) : target.effectiveRole === 'captain' ? (
                              <ShieldOutlinedIcon sx={{ fontSize: 13 }} />
                            ) : (
                              <PersonOutlineIcon sx={{ fontSize: 13 }} />
                            )
                          }
                          label={target.roleDetailLabel}
                          sx={{ height: 20, fontSize: '0.68rem' }}
                        />
                      </Stack>
                    }
                    secondary={
                      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', mt: 0.25 }}>
                        {target.teamNames.length > 0 ? target.teamNames.join(', ') : 'Takım bilgisi yok'}
                        {target.email
                          ? ` • ${target.email}${target.secondaryEmail ? `, ${target.secondaryEmail}` : ''}`
                          : ' • E-posta yok (Google ile giriş yapamaz)'}
                      </Typography>
                    }
                  />
                  <Chip label="Önizle" size="small" variant="outlined" sx={{ ml: 1.5 }} />
                </ListItemButton>
              ))}
            </List>
          )}
        </Box>

        <Divider />
        <Box sx={{ px: 2.5, py: 1.25, bgcolor: 'background.default' }}>
          <Typography variant="caption" color="text.secondary">
            Önizleme modunda tüm formlar ve butonlar test edilebilir; veritabanına hiçbir yazma yapılmaz.
          </Typography>
        </Box>
      </DialogContent>
    </Dialog>
  );
}

export function PreviewFloatingBadge() {
  const { isPreviewMode, previewTarget, exitPreview } = useAuth();

  if (!isPreviewMode || !previewTarget) return null;

  return (
    <Box
      role="region"
      aria-label="Önizleme Modu Bilgisi"
      sx={{
        position: 'sticky',
        top: 0,
        zIndex: (theme) => theme.zIndex.appBar + 10,
      }}
    >
      <Alert
        severity="warning"
        variant="filled"
        icon={<VisibilityOutlinedIcon fontSize="small" />}
        action={
          <Button
            color="inherit"
            size="small"
            variant="outlined"
            startIcon={<LogoutIcon fontSize="small" />}
            onClick={exitPreview}
            sx={{ whiteSpace: 'nowrap', borderColor: 'rgba(255,255,255,0.6)' }}
          >
            Önizlemeden Çık
          </Button>
        }
        sx={{
          borderRadius: 0,
          py: 0.5,
          px: { xs: 2, sm: 3 },
          alignItems: 'center',
        }}
      >
        <Typography variant="caption" sx={{ fontWeight: 500, display: 'block', lineHeight: 1.4 }}>
          <strong>
            Önizleme: {previewTarget.fullName} ({previewTarget.roleBadgeLabel})
          </strong>{' '}
          — Bu bölüm sadece test amaçlıdır; diğer rollerle empati sağlar, hiçbir değişiklik veritabanına
          kaydedilmez.
          {!previewTarget.email && !previewTarget.secondaryEmail && (
            <> • Bu üyenin e-postası kayıtlı değil (Google ile giriş yapamaz).</>
          )}
        </Typography>
      </Alert>
    </Box>
  );
}
