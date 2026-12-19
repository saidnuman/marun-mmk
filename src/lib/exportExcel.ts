import * as XLSX from 'xlsx';
import type { FormerMember, Member, Team } from '../types/database';
import { formatMemberEmailsForExport } from './emailUtils';

export interface TeamSummaryRow {
  team: Team;
  captains: string;
  contactPhone: string;
  memberCount: number;
  isgCompleted: number;
  isgRate: string;
}

export function computeTeamSummaryRows(teams: Team[], allMembers: Member[]): TeamSummaryRow[] {
  return teams.map((team) => {
    const teamMembers = allMembers.filter((m) => m.team_id === team.id);
    const captainList = teamMembers.filter((m) => m.role === 'Takım Kaptanı');
    const captains = captainList.map((c) => c.full_name).join(', ') || '—';
    const contactPhone =
      captainList.find((c) => c.phone)?.phone ||
      team.contact_note ||
      '—';
    const memberCount = teamMembers.length;
    const isgCompleted = teamMembers.filter((m) => m.isg_status === true).length;
    const isgRate =
      memberCount > 0 ? `%${Math.round((isgCompleted / memberCount) * 100)} (${isgCompleted}/${memberCount})` : '%0 (0/0)';

    return {
      team,
      captains,
      contactPhone,
      memberCount,
      isgCompleted,
      isgRate,
    };
  });
}

function sanitizeSheetName(name: string, used: Set<string>): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, '').trim().slice(0, 28) || 'Takim';
  let candidate = cleaned;
  let i = 2;
  while (used.has(candidate)) {
    candidate = `${cleaned.slice(0, 25)}_${i}`;
    i += 1;
  }
  used.add(candidate);
  return candidate;
}

function formatDateTr(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('tr-TR');
  } catch {
    return '';
  }
}

function applyMultilineEmailSheetLayout(
  ws: XLSX.WorkSheet,
  emailColIndex: number,
  emailValues: string[],
  baseCols: XLSX.ColInfo[],
): void {
  const cols: XLSX.ColInfo[] = baseCols.map((c) => ({ ...c }));

  // E-posta sütun genişliğini en uzun tekil e-postaya göre hesapla
  let maxEmailLen = cols[emailColIndex]?.wch ?? 28;
  for (const val of emailValues) {
    for (const part of val.split('\n')) {
      const len = part.trim().length;
      if (len + 4 > maxEmailLen) {
        maxEmailLen = Math.min(len + 4, 48);
      }
    }
  }
  if (cols[emailColIndex]) {
    cols[emailColIndex].wch = maxEmailLen;
  }
  ws['!cols'] = cols;

  // Satır yüksekliklerini 2 e-postalı satırlarda çakışmayı önleyecek şekilde otomatik ayarla
  const rowHeights: XLSX.RowInfo[] = [{ hpt: 24 }];
  for (let i = 0; i < emailValues.length; i += 1) {
    const val = emailValues[i] ?? '';
    const lineCount = val.split('\n').length;
    rowHeights.push({ hpt: lineCount >= 2 ? 36 : 20 });

    const cellRef = XLSX.utils.encode_cell({ r: i + 1, c: emailColIndex });
    const cell = ws[cellRef] as (XLSX.CellObject & { s?: Record<string, unknown> }) | undefined;
    if (cell) {
      cell.s = {
        ...(cell.s ?? {}),
        alignment: {
          wrapText: true,
          vertical: 'center',
        },
      };
    }
  }
  ws['!rows'] = rowHeights;
}

const TEAM_MEMBER_COLS: XLSX.ColInfo[] = [
  { wch: 4 },
  { wch: 24 },
  { wch: 15 },
  { wch: 22 },
  { wch: 16 },
  { wch: 30 },
  { wch: 14 },
  { wch: 26 },
  { wch: 12 },
  { wch: 34 },
];

function membersToSheetRows(members: Member[]) {
  return members.map((m, idx) => ({
    '#': idx + 1,
    'Ad-Soyad': m.full_name,
    'T.C. Kimlik No': m.tc_no || '',
    Görev: m.role,
    Telefon: m.phone || '',
    'E-posta': formatMemberEmailsForExport(m.email, m.secondary_email, '-'),
    'Öğrenci No': m.student_no || '',
    Bölüm: m.department || '',
    'İSG Durumu': m.isg_status ? 'Evet' : 'Hayır',
    'İSG Form Linki': m.isg_form_link || '',
  }));
}

export function buildSummaryWorkbook(teams: Team[], allMembers: Member[]): XLSX.WorkBook {
  const rows = computeTeamSummaryRows(teams, allMembers).map((r, idx) => ({
    '#': idx + 1,
    Takım: r.team.name,
    Kategori: r.team.category || '',
    'Kaptan(lar)': r.captains,
    'İrtibat No': r.contactPhone,
    'Üye Sayısı': r.memberCount,
    'İSG Tamamlanma Oranı': r.isgRate,
    Durum: r.team.status,
    'İletişim / Durum Notu': r.team.contact_note || '',
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 4 },
    { wch: 24 },
    { wch: 20 },
    { wch: 26 },
    { wch: 18 },
    { wch: 12 },
    { wch: 22 },
    { wch: 12 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Tüm Takımlar');
  return wb;
}

export function buildSingleTeamWorkbook(team: Team, teamMembers: Member[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const rows = membersToSheetRows(teamMembers);
  const ws = XLSX.utils.json_to_sheet(rows);
  applyMultilineEmailSheetLayout(
    ws,
    5,
    rows.map((r) => r['E-posta']),
    TEAM_MEMBER_COLS,
  );
  const used = new Set<string>();
  XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(team.name, used));
  return wb;
}

export function buildAllTeamsDetailedWorkbook(teams: Team[], allMembers: Member[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  for (const team of teams) {
    const teamMembers = allMembers.filter((m) => m.team_id === team.id);
    const rows = membersToSheetRows(teamMembers);
    const ws = XLSX.utils.json_to_sheet(rows);
    applyMultilineEmailSheetLayout(
      ws,
      5,
      rows.map((r) => r['E-posta']),
      TEAM_MEMBER_COLS,
    );
    XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(team.name, used));
  }
  if (teams.length === 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([]), 'Bos');
  }
  return wb;
}

export function buildMissingIsgWorkbook(teams: Team[], allMembers: Member[]): XLSX.WorkBook {
  const teamNameMap = new Map(teams.map((t) => [t.id, t.name]));
  const missing = allMembers
    .filter((m) => !m.isg_status)
    .sort((a, b) => {
      const ta = teamNameMap.get(a.team_id) || '';
      const tb = teamNameMap.get(b.team_id) || '';
      return ta.localeCompare(tb, 'tr') || a.full_name.localeCompare(b.full_name, 'tr');
    });

  const rows = missing.map((m, idx) => ({
    '#': idx + 1,
    Takım: teamNameMap.get(m.team_id) || '—',
    'Ad-Soyad': m.full_name,
    'T.C. Kimlik No': m.tc_no || '',
    Görev: m.role,
    Telefon: m.phone || '',
    'E-posta': formatMemberEmailsForExport(m.email, m.secondary_email, '-'),
    'Öğrenci No': m.student_no || '',
    Bölüm: m.department || '',
    'İSG Durumu': 'Hayır',
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  applyMultilineEmailSheetLayout(
    ws,
    6,
    rows.map((r) => r['E-posta']),
    [
      { wch: 4 },
      { wch: 22 },
      { wch: 24 },
      { wch: 15 },
      { wch: 22 },
      { wch: 16 },
      { wch: 30 },
      { wch: 14 },
      { wch: 26 },
      { wch: 12 },
    ],
  );
  XLSX.utils.book_append_sheet(wb, ws, 'İSG Eksik Üyeler');
  return wb;
}

const FORMER_MEMBER_HEADERS = [
  'Sıra No',
  'Ad-Soyad',
  'T.C. Kimlik No',
  'E-posta',
  'Telefon',
  'Öğrenci No',
  'Bölüm',
  'İSG Durumu',
  'Takım',
  'Görev',
  'Dönem',
  'Göreve Başlangıç Tarihi',
  'Ayrılış Tarihi',
];

const FORMER_MEMBER_COLS = [
  { wch: 8 },
  { wch: 24 },
  { wch: 15 },
  { wch: 28 },
  { wch: 16 },
  { wch: 14 },
  { wch: 26 },
  { wch: 12 },
  { wch: 22 },
  { wch: 22 },
  { wch: 14 },
  { wch: 22 },
  { wch: 16 },
];

export function buildFormerMembersWorkbook(
  formerMembers: FormerMember[],
  activeSeasonLabel?: string,
): XLSX.WorkBook {
  const grouped = new Map<string, FormerMember[]>();

  for (const fm of formerMembers) {
    const season = fm.season_name?.trim() || '2026-2027';
    const list = grouped.get(season) ?? [];
    list.push(fm);
    grouped.set(season, list);
  }

  const normalizedActive = activeSeasonLabel?.trim();
  if (normalizedActive && !grouped.has(normalizedActive)) {
    grouped.set(normalizedActive, []);
  }

  if (grouped.size === 0) {
    grouped.set(normalizedActive || '2026-2027', []);
  }

  const sortedSeasons = Array.from(grouped.keys()).sort((a, b) => a.localeCompare(b, 'tr'));
  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>();

  for (const season of sortedSeasons) {
    const list = grouped.get(season) ?? [];
    const rows = list.map((fm, idx) => ({
      'Sıra No': idx + 1,
      'Ad-Soyad': fm.full_name,
      'T.C. Kimlik No': fm.tc_no || '',
      'E-posta': formatMemberEmailsForExport(fm.email, fm.secondary_email, '-'),
      Telefon: fm.phone || '',
      'Öğrenci No': fm.student_no || '',
      Bölüm: fm.department || '',
      'İSG Durumu': fm.isg_status ? 'Evet' : 'Hayır',
      Takım: fm.team_name,
      Görev: fm.role,
      Dönem: season,
      'Göreve Başlangıç Tarihi': formatDateTr(fm.joined_at),
      'Ayrılış Tarihi': formatDateTr(fm.left_at),
    }));

    const ws =
      rows.length > 0
        ? XLSX.utils.json_to_sheet(rows)
        : XLSX.utils.aoa_to_sheet([FORMER_MEMBER_HEADERS]);
    applyMultilineEmailSheetLayout(
      ws,
      3,
      rows.map((r) => r['E-posta']),
      FORMER_MEMBER_COLS,
    );
    XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(season, usedSheetNames));
  }

  return wb;
}

export function workbookToXlsxBlob(wb: XLSX.WorkBook): Blob {
  const arrayBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true });
  return new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function downloadSummaryExcel(teams: Team[], allMembers: Member[]) {
  const wb = buildSummaryWorkbook(teams, allMembers);
  XLSX.writeFile(wb, 'MMK_Tum_Takimlar_Ozet.xlsx', { cellStyles: true });
}

export function downloadTeamDetailedExcel(teams: Team[], allMembers: Member[], selectedTeam?: Team) {
  if (selectedTeam) {
    const teamMembers = allMembers.filter((m) => m.team_id === selectedTeam.id);
    const wb = buildSingleTeamWorkbook(selectedTeam, teamMembers);
    const safeName = selectedTeam.name.replace(/[^\p{L}\p{N}_-]+/gu, '_');
    XLSX.writeFile(wb, `MMK_${safeName}_Uyeler_ISG.xlsx`, { cellStyles: true });
    return;
  }
  const wb = buildAllTeamsDetailedWorkbook(teams, allMembers);
  XLSX.writeFile(wb, 'MMK_Tum_Takimlar_Detayli_Uyeler.xlsx', { cellStyles: true });
}

export function downloadMissingIsgExcel(teams: Team[], allMembers: Member[]) {
  const wb = buildMissingIsgWorkbook(teams, allMembers);
  XLSX.writeFile(wb, 'MMK_ISG_Eksik_Uyeler.xlsx', { cellStyles: true });
}

export function downloadFormerMembersExcel(
  formerMembers: FormerMember[],
  activeSeasonLabel?: string,
) {
  const wb = buildFormerMembersWorkbook(formerMembers, activeSeasonLabel);
  XLSX.writeFile(wb, 'eski_uyeler_tumdonem.xlsx', { cellStyles: true });
}
