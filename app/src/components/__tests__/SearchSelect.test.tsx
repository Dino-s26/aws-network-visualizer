// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SearchSelect } from '../SearchSelect';
import { filterOptions } from '../../utils/search-options';

afterEach(cleanup);

const OPTIONS = [
  { value: '111111111111', label: 'network-prod', hint: '111111111111' },
  { value: '222222222222', label: 'network-dev', hint: '222222222222' },
  { value: '333333333333', label: 'São Paulo shared', hint: '333333333333' },
];

function setup(value = '') {
  const onChange = vi.fn();
  render(
    <SearchSelect
      id="s"
      value={value}
      onChange={onChange}
      options={OPTIONS}
      light={false}
      className=""
      placeholder="Select an account..."
      searchLabel="Search accounts"
      searchPlaceholder="Search name or ID"
      listLabel="Accounts"
      emptyText="No account matches"
    />,
  );
  return onChange;
}

describe('filterOptions', () => {
  it('matches every word in value, label or hint, ignoring case and accents', () => {
    expect(filterOptions('', OPTIONS)).toHaveLength(3);
    expect(filterOptions('NETWORK dev', OPTIONS).map((o) => o.value)).toEqual(['222222222222']);
    expect(filterOptions('2222', OPTIONS).map((o) => o.value)).toEqual(['222222222222']);
    expect(filterOptions('sao', OPTIONS).map((o) => o.value)).toEqual(['333333333333']);
  });
});

describe('SearchSelect', () => {
  it('shows the placeholder until something is picked, then the label and hint', () => {
    setup();
    expect(screen.getByRole('button').textContent).toContain('Select an account...');
    cleanup();
    setup('111111111111');
    expect(screen.getByRole('button').textContent).toContain('network-prod');
    expect(screen.getByRole('button').textContent).toContain('111111111111');
  });

  it('filters by ID and picks with Enter', () => {
    const onChange = setup();
    fireEvent.click(screen.getByRole('button'));
    const search = screen.getByRole('combobox', { name: 'Search accounts' });
    fireEvent.change(search, { target: { value: '3333' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('333333333333');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('picks a row by click and says so when nothing matches', () => {
    const onChange = setup();
    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(screen.getByRole('option', { name: /network-dev/ }));
    expect(onChange).toHaveBeenCalledWith('222222222222');
    fireEvent.click(screen.getByRole('button'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search accounts' }), { target: { value: 'nope' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('No account matches')).toBeTruthy();
  });
});
