import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils.ts';
import './dropdown.css';

export { Root as ActionMenu, Trigger as ActionMenuTrigger } from '@radix-ui/react-dropdown-menu';

export function ActionMenuContent({
  className,
  ...props
}: ComponentProps<typeof DropdownMenu.Content>) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align="end"
        sideOffset={4}
        collisionPadding={8}
        className={cn('dropdown-surface dropdown-menu', className)}
        {...props}
      />
    </DropdownMenu.Portal>
  );
}
