import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import Breadcrumb from '../Breadcrumb.jsx';
import { Spinner, NothingToDisplay, NoData } from '../Feedback.jsx';
import ReportSheet, { ReportTemplateBar } from '../ReportSheet.jsx';

describe('Breadcrumb', () => {
  it('renders the trail with the last item as the current page', () => {
    render(<Breadcrumb trail={['Tools', 'Photos & Docs']} icon="tools" />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['Tools', 'Photos & Docs']);
    expect(items[1].getAttribute('aria-current')).toBe('page');
    expect(items[0].getAttribute('aria-current')).toBeNull();
  });

  it('renders nothing for an empty trail', () => {
    const { container } = render(<Breadcrumb trail={[]} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('feedback and report chrome', () => {
  it('uses HeavyJob empty strings', () => {
    render(<><Spinner /><NothingToDisplay /><NoData /></>);
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
    expect(screen.getByText('Nothing to display')).toBeTruthy();
    expect(screen.getByText('No data')).toBeTruthy();
  });

  it('report sheet has a print button and grouped template select', () => {
    let printed = 0;
    let picked = '';
    render(
      <ReportSheet title="Job summary" onPrint={() => { printed += 1; }} toolbar={<ReportTemplateBar label="Report" value="job" groups={[['Jobs', [['job', 'Job summary'], ['end', 'End of job']]]]} onChange={(v) => { picked = v; }} />}>
        <p>body</p>
      </ReportSheet>,
    );
    screen.getByRole('button', { name: /Print/ }).click();
    expect(printed).toBe(1);
    const sel = screen.getByLabelText('Report');
    expect(sel.querySelector('optgroup').label).toBe('Jobs');
    sel.value = 'end';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(picked).toBe('end');
    expect(screen.getByRole('button', { name: 'Favorite' })).toBeTruthy();
  });
});
