import { AWS_REGION_CODES, regionName } from '../utils/aws-regions';
import { SearchSelect } from './SearchSelect';

interface Props {
  id: string;
  value: string;
  onChange: (code: string) => void;
  light: boolean;
  /** Classes for the closed field, so it matches the form's other inputs. */
  className: string;
}

/**
 * Compact region chooser for the sign-in forms: the shared SearchSelect with the
 * region list (code and location name). Type to filter by code or city.
 */
export function RegionSelect({ id, value, onChange, light, className }: Props) {
  const codes = AWS_REGION_CODES.includes(value) ? AWS_REGION_CODES : [value, ...AWS_REGION_CODES];
  const options = codes.map((code) => ({ value: code, label: code, hint: regionName(code) || undefined }));
  return (
    <SearchSelect
      id={id}
      value={value}
      onChange={onChange}
      options={options}
      light={light}
      className={className}
      searchLabel="Search regions"
      searchPlaceholder="Search code or city"
      listLabel="Regions"
      emptyText="No region matches"
      monoLabel
    />
  );
}
