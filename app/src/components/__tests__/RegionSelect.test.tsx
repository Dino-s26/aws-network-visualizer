// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RegionSelect } from '../RegionSelect';

afterEach(cleanup);

function setup(value = 'us-east-1') {
  const onChange = vi.fn();
  render(<RegionSelect id="r" value={value} onChange={onChange} light={true} className="" />);
  return onChange;
}

describe('RegionSelect', () => {
  it('shows the code and location name, closed by default', () => {
    setup('ap-southeast-3');
    expect(screen.getByRole('button').textContent).toContain('Asia Pacific (Jakarta)');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('filters by city and picks with Enter', () => {
    const onChange = setup();
    fireEvent.click(screen.getByRole('button'));
    const search = screen.getByRole('combobox', { name: 'Search regions' });
    fireEvent.change(search, { target: { value: 'jakarta' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('ap-southeast-3');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('moves with the arrow keys and picks a row by click', () => {
    const onChange = setup('us-east-1');
    fireEvent.click(screen.getByRole('button'));
    const search = screen.getByRole('combobox', { name: 'Search regions' });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('us-east-2');
    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(screen.getByRole('option', { name: /eu-west-1/ }));
    expect(onChange).toHaveBeenLastCalledWith('eu-west-1');
  });

  it('closes on Escape without letting the key reach the dialog around it', () => {
    setup();
    const outer = vi.fn();
    document.body.addEventListener('keydown', outer);
    fireEvent.click(screen.getByRole('button'));
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search regions' }), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(outer).not.toHaveBeenCalled();
    document.body.removeEventListener('keydown', outer);
  });

  it('says so when nothing matches', () => {
    setup();
    fireEvent.click(screen.getByRole('button'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search regions' }), { target: { value: 'atlantis' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('No region matches')).toBeTruthy();
  });
});
