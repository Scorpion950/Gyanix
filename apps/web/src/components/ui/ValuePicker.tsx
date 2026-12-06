import * as Popover from '@radix-ui/react-popover';
import * as RadixSelect from '@radix-ui/react-select';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { cn } from '@/lib/utils.ts';
import { filterOptions, nextOption, type PickerOption } from './pickerOptions.ts';
import './dropdown.css';

interface PickerProps {
  options: readonly PickerOption[];
  value?: string | number;
  defaultValue?: string | number;
  onValueChange?: (value: string) => void;
  id?: string;
  name?: string;
  form?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  compact?: boolean;
  placeholder?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

interface ComboboxProps extends PickerProps {
  searchLabel: string;
  emptyMessage: string;
  noMatchesMessage: string;
  loading?: boolean;
  loadError?: boolean;
}

const placement = { align: 'start', sideOffset: 4, collisionPadding: 8 } as const;
const encodeValue = (value: string) => `option:${value}`;

function usePicker(props: PickerProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLSelectElement>(null);
  const tabbing = useRef(false);
  const openRef = useRef(false);
  const [open, setOpenState] = useState(false);
  const [localValue, setLocalValue] = useState(() => props.defaultValue?.toString());
  const [validation, setValidation] = useState('');
  const isControlled = props.value !== undefined;
  const firstValue = props.options.find((option) => !option.disabled)?.value;
  const value = props.value?.toString() ?? localValue ?? firstValue;
  const selected = props.options.find((option) => option.value === value);
  const fieldValue = selected?.value ?? '';
  const defaultValue = props.defaultValue?.toString();
  const resetValue = isControlled ? fieldValue : (defaultValue ?? firstValue ?? '');

  useEffect(() => {
    const form = field.current?.form;
    if (!form) return;
    function reset(event: Event) {
      queueMicrotask(() => {
        if (event.defaultPrevented) return;
        setValidation('');
        if (!isControlled) setLocalValue(defaultValue);
      });
    }
    form.addEventListener('reset', reset);
    return () => form.removeEventListener('reset', reset);
  }, [defaultValue, isControlled, props.form]);

  useEffect(() => {
    const input = field.current;
    if (!input) return;
    for (const option of input.options) option.defaultSelected = option.value === resetValue;
    input.value = fieldValue;
  }, [fieldValue, resetValue, props.options]);

  function choose(value: string) {
    if (!isControlled) setLocalValue(value);
    setValidation('');
    props.onValueChange?.(value);
  }

  useEffect(() => {
    if (!open) return;

    // Handle Escape in the active picker before a parent dialog receives it.
    function dismissOnEscape(event: globalThis.KeyboardEvent) {
      if (!openRef.current || event.key !== 'Escape' || !(event.target instanceof Node)) return;
      if (!popup.current?.contains(event.target) && !trigger.current?.contains(event.target))
        return;
      event.stopPropagation();
      if (event.isComposing) return;
      event.preventDefault();
      setOpen(false);
    }

    window.addEventListener('keydown', dismissOnEscape, true);
    return () => window.removeEventListener('keydown', dismissOnEscape, true);
  }, [open]);

  function setOpen(open: boolean) {
    openRef.current = open;
    setOpenState(open);
  }

  function onTab(event: KeyboardEvent) {
    if (event.key !== 'Tab') return;
    // Anchor the native Tab order at the field rather than in the portaled popup.
    event.stopPropagation();
    tabbing.current = true;
    flushSync(() => setOpen(false));
    trigger.current?.focus();
  }

  function onCloseAutoFocus(event: Event) {
    if (tabbing.current || openRef.current) event.preventDefault();
    tabbing.current = false;
  }

  const fieldControl = (props.name || props.required) && (
    <>
      <select
        ref={field}
        className="dropdown-form-control"
        aria-hidden="true"
        tabIndex={-1}
        name={props.name}
        form={props.form}
        disabled={props.disabled}
        required={props.required}
        value={fieldValue}
        onChange={(event) => choose(event.target.value)}
        onInvalid={(event) => {
          event.preventDefault();
          setValidation(event.currentTarget.validationMessage);
          trigger.current?.focus();
        }}
      >
        {!props.options.some((option) => option.value === '') && <option value="" disabled />}
        {props.options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      {validation && (
        <span id={`${id}-error`} className="dropdown-error" role="alert">
          {validation}
        </span>
      )}
    </>
  );

  return {
    selected,
    choose,
    open,
    setOpen,
    fieldControl,
    contentProps: { ref: popup, onCloseAutoFocus, onKeyDownCapture: onTab },
    triggerProps: {
      id: props.id ?? id,
      ref: trigger,
      className: cn('dropdown-trigger', props.className),
      'data-input-control': '',
      'data-compact': props.compact || undefined,
      'aria-label': props['aria-label'],
      'aria-labelledby': props['aria-labelledby'],
      'aria-describedby':
        [props['aria-describedby'], validation && `${id}-error`].filter(Boolean).join(' ') ||
        undefined,
      'aria-invalid': Boolean(validation) || props['aria-invalid'],
      disabled: props.disabled,
    },
  };
}

export function Select(props: PickerProps) {
  const { selected, choose, open, setOpen, fieldControl, contentProps, triggerProps } =
    usePicker(props);
  return (
    <>
      <RadixSelect.Root
        open={open}
        onOpenChange={setOpen}
        value={selected ? encodeValue(selected.value) : ''}
        onValueChange={(value) => choose(value.slice('option:'.length))}
        disabled={props.disabled}
      >
        <RadixSelect.Trigger {...triggerProps} aria-required={props.required}>
          <span className="dropdown-value">
            <RadixSelect.Value placeholder={props.placeholder ?? 'Choose an option'}>
              {selected?.label}
            </RadixSelect.Value>
          </span>
          <RadixSelect.Icon asChild>
            <ChevronDown className="dropdown-chevron" size={16} aria-hidden="true" />
          </RadixSelect.Icon>
        </RadixSelect.Trigger>
        <RadixSelect.Portal>
          <RadixSelect.Content
            {...placement}
            {...contentProps}
            position="popper"
            className="dropdown-surface dropdown-select"
          >
            <RadixSelect.Viewport className="dropdown-options">
              {props.options.map((option) => (
                <RadixSelect.Item
                  key={option.value}
                  value={encodeValue(option.value)}
                  className="dropdown-option"
                  disabled={option.disabled}
                  aria-selected={selected?.value === option.value}
                >
                  <RadixSelect.ItemText className="dropdown-option-label">
                    {option.label}
                  </RadixSelect.ItemText>
                  <RadixSelect.ItemIndicator className="dropdown-check">
                    <Check size={16} aria-hidden="true" />
                  </RadixSelect.ItemIndicator>
                </RadixSelect.Item>
              ))}
            </RadixSelect.Viewport>
          </RadixSelect.Content>
        </RadixSelect.Portal>
      </RadixSelect.Root>
      {fieldControl}
    </>
  );
}

export function Combobox(props: ComboboxProps) {
  const { selected, choose, open, setOpen, fieldControl, contentProps, triggerProps } =
    usePicker(props);
  const listId = useId();
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const matches = filterOptions(props.options, query);
  const activeIndex = matches.findIndex((option) => option.value === active && !option.disabled);
  const activeId = activeIndex < 0 ? undefined : `${listId}-${activeIndex}`;
  const hasNamedOptions = props.options.some((option) => option.value !== '');
  const status = props.loading
    ? 'Loading options…'
    : props.loadError
      ? 'Options are unavailable.'
      : !hasNamedOptions
        ? props.emptyMessage
        : query.trim() && !matches.some((option) => option.value !== '')
          ? props.noMatchesMessage
          : '';

  function changeOpen(open: boolean) {
    setOpen(open);
    if (open) {
      setQuery('');
      setActive(null);
    }
  }

  function selectOption(option: PickerOption) {
    if (option.disabled) return;
    choose(option.value);
    setOpen(false);
  }

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const index = nextOption(matches, activeIndex, event.key === 'ArrowDown' ? 1 : -1);
      const option = matches[index];
      if (!option) return;
      setActive(option.value);
      document.getElementById(`${listId}-${index}`)?.scrollIntoView({ block: 'nearest' });
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const option = matches[activeIndex];
      if (option) selectOption(option);
    }
  }

  return (
    <>
      <Popover.Root open={open} onOpenChange={changeOpen}>
        <Popover.Trigger {...triggerProps} aria-haspopup="listbox" aria-expanded={open} aria-required={props.required}>
          <span className="dropdown-value" data-placeholder={!selected || undefined}>
            {selected?.label ?? props.placeholder ?? 'Choose an option'}
          </span>
          <ChevronDown className="dropdown-chevron" size={16} aria-hidden="true" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            {...placement}
            {...contentProps}
            aria-label={props.searchLabel}
            className="dropdown-surface dropdown-combobox"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              search.current?.focus();
            }}
          >
            <div className="dropdown-search">
              <Search size={16} aria-hidden="true" />
              <input
                ref={search}
                type="search"
                role="combobox"
                autoComplete="off"
                aria-label={props.searchLabel}
                aria-controls={listId}
                aria-expanded="true"
                aria-autocomplete="list"
                aria-activedescendant={activeId}
                data-input-control
                placeholder={`${props.searchLabel}…`}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(null);
                }}
                onKeyDown={onSearchKeyDown}
              />
            </div>
            <div className="dropdown-results">
              <div
                id={listId}
                role="listbox"
                aria-label={props.searchLabel}
                aria-busy={props.loading}
              >
                {matches.map((option, index) => (
                  <div
                    key={option.value}
                    id={`${listId}-${index}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={option.value === selected?.value}
                    aria-disabled={option.disabled || undefined}
                    data-highlighted={index === activeIndex ? '' : undefined}
                    data-disabled={option.disabled ? '' : undefined}
                    className="dropdown-option"
                    onPointerMove={(event) => {
                      if (event.pointerType === 'mouse') setActive(option.value);
                    }}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectOption(option)}
                  >
                    <span className="dropdown-option-label">{option.label}</span>
                    {option.value === selected?.value && (
                      <Check size={16} className="dropdown-check" aria-hidden="true" />
                    )}
                  </div>
                ))}
              </div>
              {status && (
                <p role="status" className="dropdown-status">
                  {status}
                </p>
              )}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {fieldControl}
    </>
  );
}
