import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import FilterPanel, { presetRange, DATE_PRESETS } from '../FilterPanel.jsx';

const sections = [
  { key: 'date', label: 'Date', icon: 'calendar', type: 'date' },
  { key: 'jobs', label: 'Jobs', icon: 'jobs', type: 'radio', options: [['active', 'Active'], ['tags', 'By Job Tags'], ['custom', 'Custom']], renderCustom: () => <span>pick jobs</span> },
  { key: 'status', label: 'Status', icon: 'status', type: 'checks', options: [['draft', 'Draft'], ['approved', 'Approved']] },
];

describe('presetRange', () => {
  // 2026-12-09 is a Wednesday.
  const t = '2026-12-09';
  it('covers every preset', () => {
    expect(DATE_PRESETS.map(([k]) => k)).toEqual(['today', 'last7', 'last30', 'thisPayWeek', 'lastPayWeek', 'thisMonth', 'lastMonth', 'custom']);
    expect(presetRange('today', t)).toEqual({ from: t, to: t });
    expect(presetRange('last7', t)).toEqual({ from: '2026-12-03', to: t });
    expect(presetRange('thisPayWeek', t, 1)).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(presetRange('lastPayWeek', t, 1)).toEqual({ from: '2026-11-30', to: '2026-12-06' });
    expect(presetRange('thisPayWeek', t, 0)).toEqual({ from: '2026-12-06', to: '2026-12-12' });
    expect(presetRange('thisMonth', t)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(presetRange('lastMonth', t)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(presetRange('lastMonth', '2026-03-15')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(presetRange('custom', t)).toBeNull();
  });
});

describe('FilterPanel', () => {
  it('opens from the orange handle and closes with the X', () => {
    render(<FilterPanel sections={sections} />);
    const handle = screen.getByRole('button', { name: 'Open filters' });
    expect(screen.getByLabelText('Filters', { selector: 'aside' }).getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(handle);
    expect(handle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(handle.getAttribute('aria-expanded')).toBe('false');
  });

  it('renders uppercase section bars for each section', () => {
    render(<FilterPanel sections={sections} defaultOpen />);
    for (const l of ['Date', 'Jobs', 'Status']) expect(screen.getByText(l, { selector: '.hj-section-bar' })).toBeTruthy();
  });

  it('applies the draft only on Apply', () => {
    const onApply = vi.fn();
    render(<FilterPanel sections={sections} defaultOpen onApply={onApply} today="2026-12-09" />);
    fireEvent.change(screen.getByLabelText('Date range'), { target: { value: 'lastMonth' } });
    fireEvent.click(screen.getByRole('radio', { name: 'By Job Tags' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Approved' }));
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Apply/ }));
    expect(onApply).toHaveBeenCalledWith({
      date: { preset: 'lastMonth', from: '2026-11-01', to: '2026-11-30' },
      jobs: 'tags',
      status: ['approved'],
    });
    expect(screen.getByRole('button', { name: 'Open filters' })).toBeTruthy();
  });

  it('typing a date switches the preset to Custom', () => {
    const onApply = vi.fn();
    render(<FilterPanel sections={[sections[0]]} defaultOpen onApply={onApply} today="2026-12-09" />);
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
    expect(screen.getByLabelText('Date range').value).toBe('custom');
    fireEvent.click(screen.getByRole('button', { name: /Apply/ }));
    expect(onApply.mock.calls[0][0].date).toEqual({ preset: 'custom', from: '2026-12-01', to: '2026-12-13' });
  });

  it('shows the custom picker when Custom is chosen', () => {
    render(<FilterPanel sections={sections} defaultOpen />);
    expect(screen.queryByText('pick jobs')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Custom' }));
    expect(screen.getByText('pick jobs')).toBeTruthy();
  });

  it('supports the orange report outline mode', () => {
    render(<FilterPanel sections={sections} variant="report" />);
    expect(screen.getByLabelText('Filters', { selector: 'aside' }).className).toContain('report');
  });
});
