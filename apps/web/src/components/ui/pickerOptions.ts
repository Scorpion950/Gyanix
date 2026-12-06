export interface PickerOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export function filterOptions(options: readonly PickerOption[], query: string) {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return options.filter(({ label }) => {
    const text = label.toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

export function nextOption(options: readonly PickerOption[], active: number, direction: 1 | -1) {
  const start = active < 0 && direction === -1 ? options.length : active;
  for (let index = start + direction; index >= 0 && index < options.length; index += direction) {
    if (!options[index]?.disabled) return index;
  }
  return active;
}
