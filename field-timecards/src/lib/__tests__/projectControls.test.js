import { describe, it, expect } from 'vitest';
import {
  PC_SECTIONS, PC_TEMPLATE_DEFS, pcTemplates, pcReady, pcTemplateRows, pcItems, pcStatus, pcClosed, pcNewRow, pcMissing, pcFilter, isPcTemplate,
} from '../projectControls.js';

const T = (kind, id = kind) => ({ id, kind: 'other', name: PC_TEMPLATE_DEFS[kind].name, version: 1, active: true, fields: PC_TEMPLATE_DEFS[kind].fields });

describe('Project Controls helpers (FB-PC)', () => {
  it('five sections in HeavyJob order', () => {
    expect(PC_SECTIONS.map((s) => s.label)).toEqual(['Issues', 'Potential Change Orders', 'RFIs', 'Submittals', 'Dig Permits']);
  });

  it('templates: found by name, missing ones listed for setup', () => {
    const tpl = pcTemplates([T('issue'), { id: 'x', name: 'Daily JSA', active: true }]);
    expect(Object.keys(tpl)).toEqual(['issue']);
    expect(pcReady(tpl)).toBe(false);
    expect(pcTemplateRows(tpl).map((r) => r.name)).toEqual(['Project Controls · RFI', 'Project Controls · Dig Permit']);
    expect(pcTemplateRows(tpl).every((r) => r.kind === 'other')).toBe(true);
    expect(pcReady(pcTemplates([T('issue'), T('rfi'), T('dig_permit')]))).toBe(true);
    expect(isPcTemplate(T('rfi'))).toBe(true);
  });

  it('the issue template has the brief fields', () => {
    expect(PC_TEMPLATE_DEFS.issue.fields.map((f) => f.label)).toEqual(['Title', 'Description', 'Priority', 'Assigned to', 'Due date', 'Status']);
    expect(PC_TEMPLATE_DEFS.rfi.fields.filter((f) => f.required).map((f) => f.key)).toEqual(['subject', 'question']);
    expect(PC_TEMPLATE_DEFS.dig_permit.fields.find((f) => f.key === 'status').options).toEqual(['Requested', 'Clear', 'Expired']);
  });

  it('a new item is a submitted safety_form tagged _pc with the job', () => {
    const row = pcNewRow('issue', T('issue', 't1'), '100800', { title: 'Culvert washed out' }, { date: '2026-12-10' });
    expect(row).toMatchObject({ template_id: 't1', kind: 'other', job_number: '100800', work_date: '2026-12-10', status: 'submitted' });
    expect(row.answers).toEqual({ title: 'Culvert washed out', status: 'Open', _pc: 'issue' });
    expect(pcMissing(T('issue'), {})).toEqual(['Title']);
  });

  it('items by kind and job; status, closed and search', () => {
    const forms = [
      { id: '1', job_number: '100800', answers: { _pc: 'issue', title: 'Culvert', status: 'Open' }, created_at: '2026-12-01' },
      { id: '2', job_number: '100800', answers: { _pc: 'issue', title: 'Fence', status: 'Closed' }, created_at: '2026-12-02' },
      { id: '3', job_number: '226436', answers: { _pc: 'issue', title: 'Other job' } },
      { id: '4', job_number: '100800', answers: { _pc: 'rfi', subject: 'Pipe size' } },
    ];
    const items = pcItems(forms, 'issue', '100800');
    expect(items.map((r) => r.id)).toEqual(['2', '1']);
    expect(pcStatus(forms[3])).toBe('Open');
    expect(pcClosed(forms[1])).toBe(true);
    expect(pcFilter(items, { chip: 'open' }).map((r) => r.id)).toEqual(['1']);
    expect(pcFilter(items, { chip: 'all', q: 'culvert' }).map((r) => r.id)).toEqual(['1']);
    expect(pcFilter(items, { chip: 'closed' }).map((r) => r.id)).toEqual(['2']);
  });
});
