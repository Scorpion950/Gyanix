import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils.ts';
import './dropdown.css';

export function ActionMenu({
  modal = false,
  ...props
}: ComponentProps<typeof DropdownMenu.Root>) {
  return <DropdownMenu.Root modal={modal} {...props} />;
}

export {
  Trigger as ActionMenuTrigger,
  Item as ActionMenuItem,
  Separator as ActionMenuSeparator,
} from '@radix-ui/react-dropdown-menu';

export function ActionMenuContent({
  className,
  onClick,
  ...props
}: ComponentProps<typeof DropdownMenu.Content>) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align="end"
        sideOffset={6}
        collisionPadding={12}
        onClick={(event) => {
          event.stopPropagation();
          onClick?.(event);
        }}
        className={cn('dropdown-surface dropdown-menu', className)}
        {...props}
      />
    </DropdownMenu.Portal>
  );
}
