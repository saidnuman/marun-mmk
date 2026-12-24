import { Fragment, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import EventRepeatOutlinedIcon from '@mui/icons-material/EventRepeatOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FolderOpenOutlinedIcon from '@mui/icons-material/FolderOpenOutlined';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import type { AcademicTerm, TermSnapshot } from '../types/database';
import { IsgBadge, MemberEmailCell, RoleBadge, TeamStatusBadge } from './StatusBadge';

interface TermHistoryTabProps {
  terms: AcademicTerm[];
  snapshots: TermSnapshot[];
  activeTerm: AcademicTerm | null;
  canManageTerms?: boolean;
  canViewTcNo?: boolean;
  onOpenTransitionModal: () => void;
}

export function TermHistoryTab({
  terms,
  snapshots,
  activeTerm,
  canManageTerms = false,
  canViewTcNo = false,
  onOpenTransitionModal,
}: TermHistoryTabProps) {
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string>(snapshots[0]?.id ?? '');
  const [expandedTeamId, setExpandedTeamId] = useState<string | null>(null);

  const termMap = useMemo(() => new Map(terms.map((t) => [t.id, t])), [terms]);

  const effectiveSnapshotId = useMemo(() => {
    if (selectedSnapshotId && snapshots.some((s) => s.id === selectedSnapshotId)) {
      return selectedSnapshotId;
    }
    return snapshots[0]?.id ?? '';
  }, [selectedSnapshotId, snapshots]);

  const selectedSnapshot = useMemo(
    () => snapshots.find((s) => s.id === effectiveSnapshotId) ?? null,
    [snapshots, effectiveSnapshotId],
  );

  const selectedTerm = selectedSnapshot ? termMap.get(selectedSnapshot.term_id) ?? null : null;

  const snapshotStats = useMemo(() => {
    if (!selectedSnapshot) return { teamCount: 0, memberCount: 0, isgOk: 0, isgPct: 0, formerCount: 0 };
    const teamsList = selectedSnapshot.teams_snapshot ?? [];
    const memberCount = teamsList.reduce((acc, t) => acc + (t.member_count ?? t.members?.length ?? 0), 0);
    const isgOk = teamsList.reduce((acc, t) => acc + (t.isg_completed_count ?? 0), 0);
    const isgPct = memberCount > 0 ? Math.round((isgOk / memberCount) * 100) : 0;
    return {
      teamCount: teamsList.length,
      memberCount,
      isgOk,
      isgPct,
      formerCount: (selectedSnapshot.former_members_snapshot ?? []).length,
    };
  }, [selectedSnapshot]);

  return (
    <Stack spacing={2.5}>
      <Paper sx={{ p: 2.5 }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 2 }}>
          <Box>
            <Stack direction="row" spacing={1.25} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <CalendarMonthOutlinedIcon color="primary" fontSize="small" />
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                Dönem Geçmişi ve Sezon Yönetimi
              </Typography>
              {activeTerm && (
                <Chip
                  label={`Aktif Dönem: ${activeTerm.label}`}
                  color="success"
                  variant="outlined"
                  size="small"
                />
              )}
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
              Kapanan dönemlerin salt okunur arşivlerini inceleyebilir veya yeni döneme kontrollü geçiş yapabilirsiniz.
            </Typography>
          </Box>

          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
            {activeTerm?.drive_folder_id && (
              <Button
                component="a"
                href={`https://drive.google.com/drive/folders/${activeTerm.drive_folder_id}`}
                target="_blank"
                rel="noreferrer"
                variant="outlined"
                color="inherit"
                size="small"
                startIcon={<FolderOpenOutlinedIcon fontSize="small" color="primary" />}
                endIcon={<OpenInNewIcon sx={{ fontSize: 14 }} />}
                sx={{ borderColor: 'divider' }}
              >
                Aktif Dönem Drive
              </Button>
            )}
            {canManageTerms && (
              <Button
                variant="contained"
                size="small"
                disabled={!activeTerm}
                startIcon={<EventRepeatOutlinedIcon fontSize="small" />}
                onClick={onOpenTransitionModal}
              >
                Yeni Döneme Geç
              </Button>
            )}
          </Stack>
        </Stack>
      </Paper>

      {snapshots.length === 0 ? (
        <Paper sx={{ p: 6, textAlign: 'center', borderStyle: 'dashed' }}>
          <CalendarMonthOutlinedIcon sx={{ fontSize: 36, color: 'text.disabled', mb: 1 }} />
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            Henüz kapanmış dönem arşivi bulunmuyor.
          </Typography>
          <Typography variant="caption" color="text.secondary">
            İlk dönem geçişini yaptığınızda kapanan dönemin salt okunur anlık görüntüsü burada listelenir.
          </Typography>
        </Paper>
      ) : (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', lg: '280px 1fr' },
            gap: 2.5,
            alignItems: 'start',
          }}
        >
          {/* Sol: Kapanmış Dönemler */}
          <Paper sx={{ overflow: 'hidden' }}>
            <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider', bgcolor: 'background.default' }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: 'uppercase' }}>
                Arşivlenen Dönemler ({snapshots.length})
              </Typography>
            </Box>
            <List disablePadding>
              {snapshots.map((snap, idx) => {
                const isSelected = snap.id === effectiveSnapshotId;
                return (
                  <ListItemButton
                    key={snap.id}
                    selected={isSelected}
                    divider={idx < snapshots.length - 1}
                    onClick={() => {
                      setSelectedSnapshotId(snap.id);
                      setExpandedTeamId(null);
                    }}
                    sx={{
                      borderLeft: 3,
                      borderLeftColor: isSelected ? 'primary.main' : 'transparent',
                    }}
                  >
                    <ListItemText
                      primary={<Typography variant="body2" sx={{ fontWeight: 600 }}>{snap.term_label}</Typography>}
                      secondary={
                        <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                          Kapanış: {new Date(snap.created_at).toLocaleDateString('tr-TR')} •{' '}
                          {(snap.teams_snapshot ?? []).length} takım
                        </Typography>
                      }
                    />
                  </ListItemButton>
                );
              })}
            </List>
          </Paper>

          {/* Sağ: Seçili Dönem Salt Okunur İnceleme */}
          {selectedSnapshot && (
            <Stack spacing={2}>
              <Paper sx={{ p: 2.5 }}>
                <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 2 }}>
                  <Box>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Typography variant="h6">{selectedSnapshot.term_label} Dönemi Arşivi</Typography>
                      <Chip
                        icon={<LockOutlinedIcon sx={{ fontSize: 13 }} />}
                        label="Salt Okunur"
                        size="small"
                        variant="outlined"
                      />
                    </Stack>
                    <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      Arşivleme: {new Date(selectedSnapshot.created_at).toLocaleString('tr-TR')} • İşlemi yapan:{' '}
                      {selectedSnapshot.created_by_email}
                    </Typography>
                  </Box>

                  {selectedTerm?.drive_folder_id && (
                    <Button
                      component="a"
                      href={`https://drive.google.com/drive/folders/${selectedTerm.drive_folder_id}`}
                      target="_blank"
                      rel="noreferrer"
                      variant="outlined"
                      size="small"
                      startIcon={<FolderOpenOutlinedIcon fontSize="small" />}
                      endIcon={<OpenInNewIcon sx={{ fontSize: 14 }} />}
                    >
                      Dönem Drive Klasörü
                    </Button>
                  )}
                </Stack>

                <Box
                  sx={{
                    mt: 2.5,
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, 1fr)' },
                    gap: 1.5,
                  }}
                >
                  {[
                    { label: 'Toplam Takım', value: String(snapshotStats.teamCount), color: 'text.primary' },
                    { label: 'Toplam Üye', value: String(snapshotStats.memberCount), color: 'text.primary' },
                    {
                      label: 'İSG Tamamlanma',
                      value: `%${snapshotStats.isgPct} (${snapshotStats.isgOk}/${snapshotStats.memberCount})`,
                      color: 'success.main',
                    },
                    { label: 'Eski Üye Arşivi', value: String(snapshotStats.formerCount), color: 'text.primary' },
                  ].map((stat) => (
                    <Paper key={stat.label} sx={{ px: 2, py: 1.25, bgcolor: 'background.default' }}>
                      <Typography variant="caption" color="text.secondary">
                        {stat.label}
                      </Typography>
                      <Typography
                        variant="subtitle1"
                        color={stat.color}
                        sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                      >
                        {stat.value}
                      </Typography>
                    </Paper>
                  ))}
                </Box>
              </Paper>

              <TableContainer component={Paper}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2.5, py: 1.75, borderBottom: 1, borderColor: 'divider' }}>
                  <GroupOutlinedIcon fontSize="small" color="action" />
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    Dönem Kapanış Takımları ({(selectedSnapshot.teams_snapshot ?? []).length})
                  </Typography>
                </Stack>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Takım</TableCell>
                      <TableCell>Kategori</TableCell>
                      <TableCell>Kaptan(lar)</TableCell>
                      <TableCell>Üye</TableCell>
                      <TableCell>İSG Oranı</TableCell>
                      <TableCell>Durum</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(selectedSnapshot.teams_snapshot ?? []).map((team) => {
                      const isExpanded = expandedTeamId === team.id;
                      const count = team.member_count ?? team.members?.length ?? 0;
                      const isgOk = team.isg_completed_count ?? 0;
                      const pct = count > 0 ? Math.round((isgOk / count) * 100) : 0;

                      return (
                        <Fragment key={team.id}>
                          <TableRow
                            hover
                            onClick={() => setExpandedTeamId(isExpanded ? null : team.id)}
                            sx={{ cursor: 'pointer' }}
                          >
                            <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                                {isExpanded ? (
                                  <ExpandMoreIcon fontSize="small" color="action" />
                                ) : (
                                  <ChevronRightIcon fontSize="small" color="action" />
                                )}
                                <span>{team.name}</span>
                              </Stack>
                            </TableCell>
                            <TableCell>
                              <Typography variant="caption" color="text.secondary">
                                {team.category || '—'}
                              </Typography>
                            </TableCell>
                            <TableCell>
                              <Typography variant="caption" color="text.secondary">
                                {(team.captains ?? []).join(', ') || '—'}
                              </Typography>
                            </TableCell>
                            <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              <Typography variant="caption" sx={{ fontWeight: 600 }}>
                                {count}
                              </Typography>
                            </TableCell>
                            <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              <Typography variant="caption" color="text.secondary">
                                %{pct} ({isgOk}/{count})
                              </Typography>
                            </TableCell>
                            <TableCell>
                              <TeamStatusBadge status={team.status} />
                            </TableCell>
                          </TableRow>
                          {isExpanded && (
                            <TableRow sx={{ bgcolor: 'background.default' }}>
                              <TableCell colSpan={6} sx={{ p: 2 }}>
                                {team.members && team.members.length > 0 ? (
                                  <TableContainer component={Paper}>
                                    <Table size="small">
                                      <TableHead>
                                        <TableRow>
                                          <TableCell>Ad-Soyad</TableCell>
                                          <TableCell>Görev</TableCell>
                                          <TableCell>İletişim</TableCell>
                                          <TableCell>Öğrenci / Bölüm</TableCell>
                                          {canViewTcNo && <TableCell>T.C. Kimlik No</TableCell>}
                                          <TableCell>İSG</TableCell>
                                        </TableRow>
                                      </TableHead>
                                      <TableBody>
                                        {team.members.map((m) => (
                                          <TableRow key={m.id}>
                                            <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                                              {m.full_name}
                                            </TableCell>
                                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                              <RoleBadge role={m.role as never} />
                                            </TableCell>
                                            <TableCell>
                                              <Stack spacing={0.25}>
                                                <Typography variant="caption" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                                  {m.phone || '—'}
                                                </Typography>
                                                <MemberEmailCell
                                                  email={m.email}
                                                  secondaryEmail={m.secondary_email}
                                                  muted
                                                />
                                              </Stack>
                                            </TableCell>
                                            <TableCell>
                                              <Typography variant="caption" sx={{ display: 'block', fontVariantNumeric: 'tabular-nums' }}>
                                                {m.student_no || '—'}
                                              </Typography>
                                              <Typography variant="caption" color="text.secondary">
                                                {m.department || ''}
                                              </Typography>
                                            </TableCell>
                                            {canViewTcNo && (
                                              <TableCell sx={{ fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                                                <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'inherit' }}>
                                                  {m.tc_no || '—'}
                                                </Typography>
                                              </TableCell>
                                            )}
                                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                              <IsgBadge status={m.isg_status} />
                                            </TableCell>
                                          </TableRow>
                                        ))}
                                      </TableBody>
                                    </Table>
                                  </TableContainer>
                                ) : (
                                  <Typography variant="caption" color="text.secondary">
                                    Bu takımda kayıtlı üye yoktu.
                                  </Typography>
                                )}
                              </TableCell>
                            </TableRow>
                          )}
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </Stack>
          )}
        </Box>
      )}
    </Stack>
  );
}
