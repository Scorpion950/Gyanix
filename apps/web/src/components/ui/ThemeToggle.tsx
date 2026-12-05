import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useThemeStore, type ThemePreference } from '@/stores/themeStore.ts';

const preferences = {
  light: { label: 'Light', Icon: Sun },
  dark: { label: 'Dark', Icon: Moon },
  system: { label: 'System', Icon: Monitor },
};

export function ThemeToggle() {
  const { theme, setTheme } = useThemeStore();
  const { label, Icon } = preferences[theme];

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="grid size-11 shrink-0 place-items-center rounded-control border border-border bg-surface text-text-secondary transition-colors hover:bg-surface-subtle hover:text-text-default"
          aria-label={`Appearance: ${label}`}
          title={`Appearance: ${label}`}
        >
          <Icon size={17} aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label="Appearance"
          className="z-[100] min-w-36 rounded-control border border-border bg-surface p-1.5 text-sm text-text-default shadow-lg"
        >
          <DropdownMenu.RadioGroup
            value={theme}
            onValueChange={(value) => setTheme(value as ThemePreference)}
          >
            {Object.entries(preferences).map(([value, option]) => (
              <DropdownMenu.RadioItem
                key={value}
                value={value}
                className="flex min-h-10 cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 outline-none data-[highlighted]:bg-surface-subtle"
              >
                <option.Icon size={16} aria-hidden="true" />
                {option.label}
                <DropdownMenu.ItemIndicator className="ml-auto text-primary">
                  <Check size={15} aria-hidden="true" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
