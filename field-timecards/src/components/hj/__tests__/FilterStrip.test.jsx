import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import FilterStrip from '../FilterStrip.jsx';

describe('FilterStrip', () => {
  it('renders label-over-value cells, defaulting blank values to All', () => {
    render(<FilterStrip cells={[{ key: 'd', label: 'Date', value: 'This Pay Week', icon: 'calendar' }, { key: 'j', label: 'Jobs', value: '' }]} />);
    expect(screen.getByText('Date')).toBeTruthy();
    expect(screen.getByText('This Pay Week')).toBeTruthy();
    expect(screen.getByText('All')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('makes clickable cells buttons', () => {
    const onClick = vi.fn();
    render(<FilterStrip cells={[{ key: 'f', label: 'Foremen', value: 'Reed', onClick }]}><span>extra</span></FilterStrip>);
    fireEvent.click(screen.getByRole('button', { name: /Foremen/ }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByText('extra')).toBeTruthy();
  });
});
