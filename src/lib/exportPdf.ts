import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Member, Team } from '../types/database';
import { computeTeamSummaryRows } from './exportExcel';
import { formatMemberEmailsForExport } from './emailUtils';

let cachedRegularFontBase64: string | null = null;
let cachedBoldFontBase64: string | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function ensureTurkishFontsLoaded(doc: jsPDF): Promise<void> {
  if (!cachedRegularFontBase64) {
    const res = await fetch('./fonts/DejaVuSans.ttf');
    if (!res.ok) throw new Error('Türkçe PDF fontu (DejaVuSans.ttf) yüklenemedi.');
    cachedRegularFontBase64 = arrayBufferToBase64(await res.arrayBuffer());
  }
  if (!cachedBoldFontBase64) {
    const res = await fetch('./fonts/DejaVuSans-Bold.ttf');
    if (!res.ok) throw new Error('Türkçe PDF fontu (DejaVuSans-Bold.ttf) yüklenemedi.');
    cachedBoldFontBase64 = arrayBufferToBase64(await res.arrayBuffer());
  }

  doc.addFileToVFS('DejaVuSans.ttf', cachedRegularFontBase64);
  doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');
  doc.addFileToVFS('DejaVuSans-Bold.ttf', cachedBoldFontBase64);
  doc.addFont('DejaVuSans-Bold.ttf', 'DejaVuSans', 'bold');
  doc.setFont('DejaVuSans', 'normal');
}

function addPdfHeader(doc: jsPDF, title: string, subtitle?: string, termLabel?: string) {
  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  const headerMain = termLabel
    ? `Marmara Üniversitesi Mekatronik Kulübü (MMK) — ${termLabel} Dönemi`
    : 'Marmara Üniversitesi Mekatronik Kulübü (MMK)';
  doc.text(headerMain, 14, 15);

  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(3, 105, 161);
  doc.text(title, 14, 22);

  doc.setFont('DejaVuSans', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  const dateText = `Oluşturma Tarihi: ${new Date().toLocaleString('tr-TR')}`;
  doc.text(subtitle ? `${subtitle}  •  ${dateText}` : dateText, 14, 27.5);
}

export async function downloadSummaryPdf(teams: Team[], allMembers: Member[], termLabel?: string) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  await ensureTurkishFontsLoaded(doc);
  addPdfHeader(doc, 'Tüm Takımlar Özet Raporu', `Toplam ${teams.length} Takım`, termLabel);

  const rows = computeTeamSummaryRows(teams, allMembers);
  autoTable(doc, {
    startY: 32,
    head: [['#', 'Takım', 'Kategori', 'Kaptan(lar)', 'İrtibat No', 'Üye Sayısı', 'İSG Tamamlanma', 'Durum']],
    body: rows.map((r, idx) => [
      String(idx + 1),
      r.team.name,
      r.team.category || '—',
      r.captains,
      r.contactPhone,
      String(r.memberCount),
      r.isgRate,
      r.team.status,
    ]),
    styles: {
      font: 'DejaVuSans',
      fontSize: 8.5,
      cellPadding: 2.5,
    },
    headStyles: {
      font: 'DejaVuSans',
      fontStyle: 'bold',
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  doc.save('MMK_Tum_Takimlar_Ozet.pdf');
}

export async function downloadTeamDetailedPdf(
  teams: Team[],
  allMembers: Member[],
  selectedTeam?: Team,
  termLabel?: string,
) {
  const targetTeams = selectedTeam ? [selectedTeam] : teams;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  await ensureTurkishFontsLoaded(doc);

  targetTeams.forEach((team, pageIdx) => {
    if (pageIdx > 0) doc.addPage();
    const teamMembers = allMembers.filter((m) => m.team_id === team.id);
    const isgOk = teamMembers.filter((m) => m.isg_status === true).length;
    addPdfHeader(
      doc,
      `Takım Üye ve İSG Listesi — ${team.name}`,
      `Kategori: ${team.category || '—'} | Durum: ${team.status} | Üye: ${teamMembers.length} | İSG: ${isgOk}/${teamMembers.length}`,
      termLabel,
    );

    autoTable(doc, {
      startY: 32,
      head: [['#', 'Ad-Soyad', 'Görev', 'Telefon', 'E-posta', 'Öğrenci No', 'Bölüm', 'İSG']],
      body:
        teamMembers.length > 0
          ? teamMembers.map((m, idx) => [
              String(idx + 1),
              m.full_name,
              m.role,
              m.phone || '-',
              formatMemberEmailsForExport(m.email, m.secondary_email, '-'),
              m.student_no || '-',
              m.department || '-',
              m.isg_status ? 'Evet' : 'Hayır',
            ])
          : [['—', 'Bu takımda kayıtlı üye bulunmuyor.', '', '', '', '', '', '']],
      styles: {
        font: 'DejaVuSans',
        fontSize: 8,
        cellPadding: 2.5,
        overflow: 'linebreak',
        valign: 'middle',
      },
      columnStyles: {
        0: { cellWidth: 9 },
        4: { cellWidth: 54, overflow: 'linebreak', valign: 'middle' },
        7: { cellWidth: 16 },
      },
      headStyles: {
        font: 'DejaVuSans',
        fontStyle: 'bold',
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
    });
  });

  const fileName = selectedTeam
    ? `MMK_${selectedTeam.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}_Uyeler_ISG.pdf`
    : 'MMK_Tum_Takimlar_Detayli_Uyeler.pdf';
  doc.save(fileName);
}

export async function downloadMissingIsgPdf(teams: Team[], allMembers: Member[], termLabel?: string) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  await ensureTurkishFontsLoaded(doc);

  const teamNameMap = new Map(teams.map((t) => [t.id, t.name]));
  const missing = allMembers
    .filter((m) => !m.isg_status)
    .sort((a, b) => {
      const ta = teamNameMap.get(a.team_id) || '';
      const tb = teamNameMap.get(b.team_id) || '';
      return ta.localeCompare(tb, 'tr') || a.full_name.localeCompare(b.full_name, 'tr');
    });

  addPdfHeader(doc, 'İSG Eksik Olan Üyeler Raporu', `Toplam ${missing.length} Üye`, termLabel);

  autoTable(doc, {
    startY: 32,
    head: [['#', 'Takım', 'Ad-Soyad', 'Görev', 'Telefon', 'E-posta', 'Öğrenci No', 'Bölüm']],
    body:
      missing.length > 0
        ? missing.map((m, idx) => [
            String(idx + 1),
            teamNameMap.get(m.team_id) || '-',
            m.full_name,
            m.role,
            m.phone || '-',
            formatMemberEmailsForExport(m.email, m.secondary_email, '-'),
            m.student_no || '-',
            m.department || '-',
          ])
        : [['—', 'İSG eksiği olan üye bulunmuyor.', '', '', '', '', '', '']],
    styles: {
      font: 'DejaVuSans',
      fontSize: 8,
      cellPadding: 2.5,
      overflow: 'linebreak',
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 9 },
      5: { cellWidth: 52, overflow: 'linebreak', valign: 'middle' },
    },
    headStyles: {
      font: 'DejaVuSans',
      fontStyle: 'bold',
      fillColor: [185, 28, 28],
      textColor: [255, 255, 255],
    },
    alternateRowStyles: {
      fillColor: [254, 242, 242],
    },
  });

  doc.save('MMK_ISG_Eksik_Uyeler.pdf');
}
