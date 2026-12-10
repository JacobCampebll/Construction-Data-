import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { passFilter, filterRows, FILTER_OPS } from '../../../components/hj/DataGrid.jsx';
import { numberPages } from '../../../components/hj/PickTableModal.jsx';
import { q3, h2 } from '../../reports/kit.jsx';
import { TABLE_COLUMNS, DEFAULT_HIDDEN, loadHiddenColumns, saveHiddenColumns } from '../columns.jsx';
import { dayLink } from '../DetailsTree.jsx';
import { codeFilterSummary } from '../CodeFilter.jsx';

describe('number formats (G4, H2)', () => {
  it('quantities 3 decimals, hours 2, thousands separators from 1,000', () => {
    expect(q3(2)).toBe('2.000');
    expect(q3(11923)).toBe('11,923.000');
    expect(q3(0)).toBe('0.000');
    expect(h2(39)).toBe('39.00');
    expect(h2(60.18)).toBe('60.18');
    expect(q3(null)).toBe('');
  });
});

describe('filter operators (H3)', () => {
  it('text: contains / starts with / equals', () => {
    expect(FILTER_OPS.text.map(([k]) => k)).toEqual(['contains', 'starts', 'equals']);
    expect(passFilter('CLEARING & GRUBBING', 'grub')).toBe(true);
    expect(passFilter('CLEARING & GRUBBING', 'grub', 'starts')).toBe(false);
    expect(passFilter('ACR', 'acr', 'equals')).toBe(true);
  });
  it('number: = < > ≠', () => {
    expect(FILTER_OPS.number.map(([, , s]) => s)).toEqual(['=', '<', '>', '≠']);
    expect(passFilter(60.18, '10', 'gt')).toBe(true);
    expect(passFilter(5, '10', 'gt')).toBe(false);
    expect(passFilter(5, '10', 'lt')).toBe(true);
    expect(passFilter(10, '10', 'eq')).toBe(true);
    expect(passFilter(10, '10', 'ne')).toBe(false);
    expect(passFilter(null, '10', 'gt')).toBe(false);
  });
  it('filterRows applies the column operator', () => {
    const cols = [{ key: 'pct', filterOps: 'number' }];
    const rows = [{ pct: 60.18 }, { pct: 4 }, { pct: null }];
    expect(filterRows(rows, cols, { pct: '10' }, '', { pct: 'gt' })).toEqual([{ pct: 60.18 }]);
    expect(filterRows(rows, cols, { pct: '4' }, '')).toEqual([{ pct: 4 }]); // default '='
  });
});

describe('Select Job pager (E3)', () => {
  it('first 3 pages, an ellipsis and the last page', () => {
    expect(numberPages(1, 351)).toEqual([1, 2, 3, '…', 351]);
    expect(numberPages(10, 351)).toEqual([1, '…', 9, 10, 11, '…', 351]);
    expect(numberPages(351, 351)).toEqual([1, '…', 349, 350, 351]);
    expect(numberPages(1, 4)).toEqual([1, 2, 3, 4]);
  });
});

describe('cost code table columns (H2, H5)', () => {
  it('default and hidden columns in HeavyJob order; Cost Code is not in the Show/Hide list', () => {
    expect(TABLE_COLUMNS.filter((c) => !c.hidden).map((c) => c.label)).toEqual([
      'Cost Code', 'Description', 'Unit', 'Budgeted Quantity', 'To-Date Quantity', 'Remaining Quantity', '% Complete',
      '2 Week Target Quantity', '2 Week Target Labor Hours', 'Edit Targets',
    ]);
    expect(TABLE_COLUMNS.filter((c) => c.hidden).map((c) => c.label)).toEqual([
      'Budgeted Labor Hours', 'To-Date Labor Hours', 'Remaining Labor Hours', 'Budgeted Labor Hours/Unit',
      'To-Date Labor Hours/Unit', 'Budgeted Units/Labor Hour', 'To-Date Units/Labor Hour',
    ]);
    expect(TABLE_COLUMNS.find((c) => c.key === 'code').chooser).toBe(false);
  });
  it('renders the HeavyJob example row', () => {
    const r = { code: '511300.01.410', description: 'CLEARING & GRUBBING', unit: 'ACR', budget_qty: 9.97, qty_to_date: 6, remaining: 3.97, pct: 60.18, tw_qty: 0, tw_hours: 0 };
    const out = TABLE_COLUMNS.slice(3, 9).map((c) => c.render(r));
    expect(out).toEqual(['9.970', '6.000', '3.970', '60.18', '0.000', '0.00']);
  });
  it('keeps the Show/Hide choice in localStorage', () => {
    const store = new Map();
    const s = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    expect([...loadHiddenColumns(s)]).toEqual(DEFAULT_HIDDEN);
    saveHiddenColumns(new Set(['unit', 'code']), s);
    expect([...loadHiddenColumns(s)]).toEqual(['unit']); // Cost Code can't be hidden
  });
});

describe('Details date link (G2) and filter summary (E4)', () => {
  it('one card opens the card, otherwise the digest day', () => {
    expect(dayLink('126425', '2026-12-09', ['c1'])).toBe('/card/c1');
    expect(dayLink('126425', '2026-12-09', ['c1', 'c2'])).toBe('/digest?job=126425&d=2026-12-09');
  });
  it('summarizes the cost code selection', () => {
    expect(codeFilterSummary({ mode: 'tags', tags: ['t1'] }, [{ id: 't1', name: 'Paving' }])).toBe('Tags: Paving');
    expect(codeFilterSummary({ mode: 'custom', codes: ['1', '2', '3'] })).toBe('3 cost codes');
    expect(codeFilterSummary({ mode: 'all' })).toBe('All Cost Codes');
  });
});

describe('palette guardrail', () => {
  it('quantities.css uses Allen tokens and grays only (no blue or purple)', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/pages/quantities/quantities.css'), 'utf8');
    const hexes = [...css.matchAll(/#([0-9a-f]{3,8})\b/gi)].map((m) => m[1].toLowerCase());
    const gray = (h) => { const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6); return f.slice(0, 2) === f.slice(2, 4) && f.slice(2, 4) === f.slice(4, 6); };
    expect(hexes.filter((h) => !gray(h))).toEqual([]);
    expect(css).not.toMatch(/1f6fb2|blue|purple/i);
  });
});
