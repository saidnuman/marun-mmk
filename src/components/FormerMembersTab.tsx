import { useMemo, useState } from 'react';
import {
  Box,
  Button,
  FormControl,
  InputAdornment,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import ArchiveOutlinedIcon from '@mui/icons-material/ArchiveOutlined';
import SearchIcon from '@mui/icons-material/Search';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import { downloadFormerMembersExcel } from '../lib/exportExcel';
import { useToast } from '../contexts/ToastContext';
import type { FormerMember } from '../types/database';
import { IsgBadge, MemberEmailCell, RoleBadge } from './StatusBadge';

interface FormerMembersTabProps {
  formerMembers: FormerMember[];
  activeSeasonLabel?: string;
  canExport?: boolean;
  canViewTcNo?: boolean;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('tr-TR');
  } catch {
    return '—';
  }
}

export function FormerMembersTab({
  formerMembers,
  activeSeasonLabel,
  canExport = false,
  canViewTcNo = false,
}: FormerMembersTabProps) {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState('ALL');

  const teamNames = useMemo(() => {
    const set = new Set<string>();
    for (const fm of formerMembers) {
      if (fm.team_name?.trim()) set.add(fm.team_name.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [formerMembers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr');
    return formerMembers.filter((fm) => {
      if (teamFilter !== 'ALL' && fm.team_name.trim() !== teamFilter) return false;
      if (!q) return true;
      return (
        fm.full_name.toLocaleLowerCase('tr').includes(q) ||
        (fm.email ?? '').toLocaleLowerCase('tr').includes(q) ||
        (fm.secondary_email ?? '').toLocaleLowerCase('tr').includes(q) ||
        (fm.phone ?? '').toLocaleLowerCase('tr').includes(q) ||
        (canViewTcNo && (fm.tc_no ?? '').includes(q)) ||
        (fm.student_no ?? '').toLocaleLowerCase('tr').includes(q) ||
        (fm.department ?? '').toLocaleLowerCase('tr').includes(q) ||
        fm.team_name.toLocaleLowerCase('tr').includes(q) ||
        fm.role.toLocaleLowerCase('tr').includes(q)
      );
    });
  }, [formerMembers, search, teamFilter, canViewTcNo]);

  const handleDownloadExcel = () => {
    if (!canExport) return;
    try {
      downloadFormerMembersExcel(filtered, activeSeasonLabel);
      showToast('eski_uyeler_tumdonem.xlsx indirildi.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Excel indirilemedi.', 'error');
    }
  };

  return (
    <Stack spacing={2.5}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 2 }}>
        <Box>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <ArchiveOutlinedIcon fontSize="small" color="action" />
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              Eski Üyeler Arşivi ({formerMembers.length})
            </Typography>
          </Stack>
          <Typography variant="caption" color="text.secondary">
            Takımlardan ayrılan veya çıkarılan üyeler kronolojik olarak arşivlenir. Yalnızca Süper Admin görebilir.
          </Typography>
        </Box>

        {canExport && (
          <Button
            variant="outlined"
            color="success"
            size="small"
            startIcon={<TableChartOutlinedIcon fontSize="small" />}
            onClick={handleDownloadExcel}
          >
            Excel İndir (eski_uyeler_tumdonem.xlsx)
          </Button>
        )}
      </Stack>

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField
          fullWidth
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            canViewTcNo
              ? 'Ad-Soyad, T.C., öğrenci no, bölüm, e-posta veya takım ara...'
              : 'Ad-Soyad, öğrenci no, bölüm, e-posta veya takım ara...'
          }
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
        <FormControl size="small" sx={{ minWidth: { xs: '100%', sm: 240 } }}>
          <Select
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            inputProps={{ 'aria-label': 'Takım Filtresi' }}
          >
            <MenuItem value="ALL">Tüm Takımlar ({formerMembers.length})</MenuItem>
            {teamNames.map((name) => (
              <MenuItem key={name} value={name}>
                {name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </Stack>

      <TableContainer component={Paper}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Ad-Soyad</TableCell>
              {canViewTcNo && <TableCell>T.C. Kimlik No</TableCell>}
              <TableCell>Takım / Görev</TableCell>
              <TableCell>İletişim</TableCell>
              <TableCell>Öğrenci No / Bölüm</TableCell>
              <TableCell>İSG</TableCell>
              <TableCell>Başlangıç / Ayrılış</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filtered.map((fm) => (
              <TableRow key={fm.id} hover>
                <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{fm.full_name}</TableCell>
                {canViewTcNo && (
                  <TableCell sx={{ fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'inherit' }}>
                      {fm.tc_no || '—'}
                    </Typography>
                  </TableCell>
                )}
                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                  <Typography variant="caption" sx={{ fontWeight: 600, display: 'block', mb: 0.5 }}>
                    {fm.team_name}
                  </Typography>
                  <RoleBadge role={fm.role} />
                </TableCell>
                <TableCell>
                  <Stack spacing={0.25}>
                    <Typography variant="caption" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {fm.phone || '—'}
                    </Typography>
                    <MemberEmailCell email={fm.email} secondaryEmail={fm.secondary_email} muted />
                  </Stack>
                </TableCell>
                <TableCell>
                  <Typography variant="caption" sx={{ display: 'block', fontVariantNumeric: 'tabular-nums' }}>
                    {fm.student_no || '—'}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {fm.department || ''}
                  </Typography>
                </TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                  <IsgBadge status={fm.isg_status} />
                </TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    Başlangıç: {formatDate(fm.joined_at)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    Ayrılış: <Box component="strong" sx={{ color: 'text.primary' }}>{formatDate(fm.left_at)}</Box>
                  </Typography>
                </TableCell>
              </TableRow>
            ))}
            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={canViewTcNo ? 7 : 6} align="center" sx={{ py: 5 }}>
                  <Typography variant="body2" color="text.secondary">
                    {formerMembers.length === 0
                      ? 'Henüz arşivlenmiş eski üye kaydı bulunmuyor.'
                      : 'Arama kriterlerine uygun eski üye bulunamadı.'}
                  </Typography>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Stack>
  );
}
