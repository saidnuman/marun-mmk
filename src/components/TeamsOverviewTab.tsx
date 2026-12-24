import {
  Box,
  Chip,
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
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import type { Member, Team } from '../types/database';
import { TeamStatusBadge } from './StatusBadge';

interface TeamsOverviewTabProps {
  teams: Team[];
  allMembers: Member[];
  pendingTeamIds: Set<string>;
  onSelectTeam: (teamId: string) => void;
}

export function TeamsOverviewTab({
  teams,
  allMembers,
  pendingTeamIds,
  onSelectTeam,
}: TeamsOverviewTabProps) {
  return (
    <TableContainer component={Paper}>
      <Box sx={{ px: 2.5, py: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
          Genel Özet — Takımlar &amp; Kaptanlar ({teams.length})
        </Typography>
        <Typography variant="caption" color="text.secondary">
          Detaylarını ve üye listesini görüntülemek için herhangi bir takım satırına tıklayın.
        </Typography>
      </Box>

      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Takım Adı</TableCell>
            <TableCell>Kategori</TableCell>
            <TableCell>Takım Kaptanı</TableCell>
            <TableCell>Kaptan İrtibat No</TableCell>
            <TableCell align="center">Kişi Sayısı</TableCell>
            <TableCell align="center">İSG Durumu</TableCell>
            <TableCell>Durum</TableCell>
            <TableCell width={36} />
          </TableRow>
        </TableHead>
        <TableBody>
          {teams.map((team) => {
            const tMembers = allMembers.filter((m) => m.team_id === team.id);
            const captains = tMembers.filter((m) => m.role === 'Takım Kaptanı');
            const isgOk = tMembers.filter((m) => m.isg_status === true).length;
            const isgAllDone = tMembers.length > 0 && isgOk === tMembers.length;
            const hasPending = pendingTeamIds.has(team.id);

            return (
              <TableRow
                key={team.id}
                hover
                onClick={() => onSelectTeam(team.id)}
                sx={{ cursor: 'pointer' }}
              >
                <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <span>{team.name}</span>
                    {hasPending && (
                      <Chip
                        label="Onay Bekliyor"
                        color="warning"
                        size="small"
                        variant="outlined"
                        sx={{ height: 20, fontSize: '0.68rem' }}
                      />
                    )}
                  </Stack>
                </TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                  <Typography variant="caption" color="text.secondary">
                    {team.category || '—'}
                  </Typography>
                </TableCell>
                <TableCell>
                  {captains.length > 0 ? (
                    <Stack spacing={0.5}>
                      {captains.map((c) => (
                        <Chip
                          key={c.id}
                          label={c.full_name}
                          size="small"
                          color="primary"
                          variant="outlined"
                          sx={{ width: 'fit-content', height: 22, fontSize: '0.72rem' }}
                        />
                      ))}
                    </Stack>
                  ) : (
                    <Typography variant="caption" color="text.disabled">
                      Atanmamış
                    </Typography>
                  )}
                </TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                  {captains.length > 0 ? (
                    <Stack spacing={0.25}>
                      {captains.map((c) => (
                        <Typography key={c.id} variant="caption" color="text.secondary">
                          {c.phone || '—'}
                        </Typography>
                      ))}
                    </Stack>
                  ) : (
                    <Typography variant="caption" color="text.secondary">
                      {team.contact_note || '—'}
                    </Typography>
                  )}
                </TableCell>
                <TableCell align="center" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                  {tMembers.length}
                </TableCell>
                <TableCell align="center" sx={{ whiteSpace: 'nowrap' }}>
                  <Chip
                    label={`${isgOk}/${tMembers.length}`}
                    size="small"
                    variant="outlined"
                    color={isgAllDone ? 'success' : tMembers.length === 0 ? 'default' : 'warning'}
                    sx={{ height: 22, fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums' }}
                  />
                </TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                  <TeamStatusBadge status={team.status} />
                </TableCell>
                <TableCell align="right">
                  <ChevronRightIcon fontSize="small" color="action" />
                </TableCell>
              </TableRow>
            );
          })}
          {teams.length === 0 && (
            <TableRow>
              <TableCell colSpan={8} align="center" sx={{ py: 5 }}>
                <Typography variant="body2" color="text.secondary">
                  Filtreye uygun takım bulunamadı.
                </Typography>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
