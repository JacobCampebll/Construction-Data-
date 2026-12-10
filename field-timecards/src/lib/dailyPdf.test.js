import { describe, it, expect } from 'vitest';
import { dailyReportPdf } from './pdf.js';

// jsPDF writes text uncompressed by default, so the page text can be read back.
const pdfText = (doc) => doc.output().replace(/\\([()])/g, '$1');

const card = (id, foreman, extra = {}) => ({
  card: { id, work_date: '2026-12-10', job_number: '125428', job_name: 'John Preece Rec Center', foreman_name: foreman, shift: 1, status: 'approved', diary: extra.diary || '' },
  cols: [{ id: `K-${id}`, code: '572100', description: 'Asphalt surface', quantity: 300, unit: 'ton' }],
  emps: [{ id: `CE-${id}`, employee: { employee_no: '07345', first_name: 'Richard', last_name: 'Correll' } }],
  eqs: [],
  hours: [{ card_cost_code_id: `K-${id}`, card_employee_id: `CE-${id}`, hours: 8 }],
  mats: extra.mats || [],
  subs: [],
  signs: [],
});

describe('Daily Report PDF (D10)', () => {
  it('prints one block per job per day with HeavyJob\'s heading, sections and two M/S/E tables', () => {
    const doc = dailyReportPdf([
      card('A', 'Richard Curtis', { diary: 'Paved lane 1.', mats: [{ id: 'm1', item: 'Asphalt', unit: 'ton', quantity: 20, received_installed: 'received' }] }),
      card('B', 'Ana Lopez'),
    ], { foremanCodes: new Map([['A', '10625']]) });
    const t = pdfText(doc);
    expect(t).toContain('Daily Report - JOHN PREECE REC CENTER (125428)');
    expect(t).toContain('Date: 12/10/2026');
    expect(t).toContain('Richard Curtis (10625)');
    for (const s of ['Diary', 'Notes', 'Time Card', 'Materials, Subcontract Items, Expenses', 'Received Quantity', 'Installed Quantity', 'Labor Hours']) expect(t).toContain(s);
    // Card B has no diary, no notes and no materials.
    expect(t).toContain('No data available');
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });

  it('breaks the page between jobs unless asked not to', () => {
    const other = card('C', 'Tom Reed');
    other.card = { ...other.card, job_number: '226436', job_name: 'US 60' };
    const two = dailyReportPdf([card('A', 'Richard Curtis'), other], { options: ['timecard'] });
    expect(two.getNumberOfPages()).toBe(2);
    const one = dailyReportPdf([card('A', 'Richard Curtis'), other], { options: ['timecard'], pageBreak: false, orientation: 'portrait' });
    expect(one.getNumberOfPages()).toBe(1);
    expect(pdfText(one)).toContain('Daily Report - US 60 (226436)');
  });
});
