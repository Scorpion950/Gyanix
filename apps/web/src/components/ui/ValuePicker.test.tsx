import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Combobox, Select } from './ValuePicker.tsx';
import { filterOptions, nextOption } from './pickerOptions.ts';

const options = [
  { value: '', label: 'No collection' },
  { value: 'alpha-id', label: 'Long shared collection title ending in Alpha' },
  { value: 'beta-id', label: 'Long shared collection title ending in Beta' },
] as const;

describe('dropdown options', () => {
  it('matches an ending by label and preserves the stable value', () => {
    expect(filterOptions(options, '  SHARED beta ')).toEqual([options[2]]);
    expect(filterOptions(options, 'gamma')).toEqual([]);
    expect(filterOptions(options, ' ')).toEqual(options);
  });

  it('moves through results in both directions and skips disabled rows', () => {
    const choices = [options[0], { ...options[1], disabled: true }, options[2]];
    expect(nextOption(choices, -1, 1)).toBe(0);
    expect(nextOption(choices, -1, -1)).toBe(2);
    expect(nextOption(choices, 0, 1)).toBe(2);
    expect(nextOption(choices, 2, -1)).toBe(0);
    expect(nextOption(choices, 0, -1)).toBe(0);
    expect(nextOption(choices, 2, 1)).toBe(2);
    expect(nextOption([], -1, 1)).toBe(-1);
  });
});

describe('dropdown form controls', () => {
  it('keeps the clear value in the named form field and preserves validation', () => {
    const html = renderToStaticMarkup(
      <Select id="collection" name="pathId" options={options} required defaultValue="" />,
    );
    expect(html).toContain('id="collection"');
    expect(html).toContain('aria-required="true"');
    expect(html).toContain('name="pathId"');
    expect(html).toContain('<option value="" selected="">No collection</option>');
  });

  it('renders the full saved label and original ID for a disabled searchable field', () => {
    const html = renderToStaticMarkup(
      <Combobox
        name="pathId"
        options={options}
        value="beta-id"
        searchLabel="Find a collection"
        emptyMessage="No collections yet"
        noMatchesMessage="No matching collections"
        disabled
      />,
    );
    expect(html).toContain('disabled=""');
    expect(html).toContain('<option value="beta-id" selected="">' + options[2].label + '</option>');
    expect(html).toContain('class="dropdown-value">' + options[2].label + '</span>');
  });
});
