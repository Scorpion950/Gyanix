import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useThemeStore, type ThemePreference } from '@/stores/themeStore.ts';
import { ActionMenu, ActionMenuContent, ActionMenuTrigger } from './ActionMenu.tsx';

const preferences = {
  light: { label: 'Light', Icon: Sun },
  dark: { label: 'Dark', Icon: Moon },
  system: { label: 'System', Icon: Monitor },
};

export function ThemeToggle() {
  const { theme, setTheme } = useThemeStore();
  const { label, Icon } = preferences[theme];

  return (
    <ActionMenu>
      <ActionMenuTrigger asChild>
        <button
          type="button"
          className="grid size-11 shrink-0 place-items-center rounded-control border border-border bg-surface text-text-secondary transition-colors hover:bg-surface-subtle hover:text-text-default"
          aria-label={`Appearance: ${label}`}
          title={`Appearance: ${label}`}
        >
          <Icon size={17} aria-hidden="true" />
        </button>
      </ActionMenuTrigger>
      <ActionMenuContent aria-label="Appearance" className="[--action-menu-width:9rem]">
        <DropdownMenu.RadioGroup
          value={theme}
          onValueChange={(value) => setTheme(value as ThemePreference)}
        >
          {Object.entries(preferences).map(([value, option]) => (
            <DropdownMenu.RadioItem key={value} value={value} className="dropdown-option">
              <option.Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="dropdown-option-label">{option.label}</span>
              <DropdownMenu.ItemIndicator className="dropdown-check">
                <Check size={15} aria-hidden="true" />
              </DropdownMenu.ItemIndicator>
            </DropdownMenu.RadioItem>
          ))}
        </DropdownMenu.RadioGroup>
      </ActionMenuContent>
    </ActionMenu>
  );
}
