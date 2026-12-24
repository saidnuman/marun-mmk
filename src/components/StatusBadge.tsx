import { Chip, Stack, Typography } from '@mui/material';
import { getMemberEmailList } from '../lib/emailUtils';
import type { MemberRole, TeamStatus } from '../types/database';

export function TeamStatusBadge({ status }: { status: TeamStatus }) {
  const colorMap: Record<TeamStatus, 'success' | 'default' | 'warning'> = {
    Aktif: 'success',
    Pasif: 'default',
    Belirsiz: 'warning',
  };

  return (
    <Chip
      label={status}
      size="small"
      variant="outlined"
      color={colorMap[status]}
      sx={{ height: 22, fontSize: '0.72rem', fontWeight: 600 }}
    />
  );
}

export function RoleBadge({ role }: { role: MemberRole | string }) {
  const isCaptain = role === 'Takım Kaptanı';
  const isLead = role.includes('Başkanı') || role === 'Kaptan Yardımcısı';
  const isUnitMember = role.includes('Birimi');

  const color = isCaptain ? 'primary' : isLead ? 'info' : isUnitMember ? 'secondary' : 'default';

  return (
    <Chip
      label={role}
      size="small"
      variant={isCaptain ? 'filled' : 'outlined'}
      color={color}
      sx={{
        height: 22,
        fontSize: '0.72rem',
        fontWeight: isCaptain ? 600 : 500,
      }}
    />
  );
}

export function IsgBadge({ status }: { status: boolean | null }) {
  if (status === null) {
    return (
      <Typography variant="caption" color="text.disabled">
        —
      </Typography>
    );
  }
  return (
    <Chip
      label={status ? 'Tamamlandı' : 'Eksik'}
      size="small"
      variant="outlined"
      color={status ? 'success' : 'error'}
      sx={{ height: 22, fontSize: '0.72rem', fontWeight: 600 }}
    />
  );
}

export function MemberEmailCell({
  email,
  secondaryEmail,
  muted = false,
}: {
  email?: string | null;
  secondaryEmail?: string | null;
  muted?: boolean;
}) {
  const emails = getMemberEmailList(email, secondaryEmail);

  if (emails.length === 0) {
    return (
      <Chip
        label="E-posta yok"
        size="small"
        variant="outlined"
        sx={{ height: 20, fontSize: '0.68rem', color: 'text.secondary' }}
      />
    );
  }

  return (
    <Stack spacing={0.25}>
      {emails.map((addr, idx) => (
        <Typography
          key={addr}
          variant="caption"
          color={idx === 0 ? (muted ? 'text.secondary' : 'text.primary') : 'text.secondary'}
          sx={{
            fontSize: idx === 0 ? '0.75rem' : '0.69rem',
            wordBreak: 'break-all',
            lineHeight: 1.3,
          }}
        >
          {addr}
        </Typography>
      ))}
    </Stack>
  );
}
