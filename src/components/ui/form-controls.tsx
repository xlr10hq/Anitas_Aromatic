import {
  cloneElement,
  isValidElement,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
} from "react";

import { cx } from "@/lib/cx";

const CONTROL_BASE =
  "w-full rounded-lg border border-hairline bg-canvas text-[13px] text-ink placeholder:text-muted transition-colors focus:border-ink/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/15 disabled:cursor-not-allowed disabled:opacity-60";

const INVALID_CONTROL = "border-status-critical-line focus-visible:ring-status-critical/20";

export interface FormFieldProps {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

/** Label + hint + error wrapper shared by every masters drawer field. */
export function FormField({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  className,
}: FormFieldProps) {
  const messageId = error ? `${htmlFor}-error` : hint ? `${htmlFor}-hint` : undefined;

  const control =
    messageId && isValidElement(children)
      ? cloneElement(
          children as ReactElement<{ "aria-describedby"?: string }>,
          {
            "aria-describedby": [
              (children as ReactElement<{ "aria-describedby"?: string }>).props[
                "aria-describedby"
              ],
              messageId,
            ]
              .filter(Boolean)
              .join(" "),
          },
        )
      : children;

  return (
    <div className={cx("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="flex items-center gap-1 text-xs font-medium text-ink">
        {label}
        {required ? (
          <span aria-hidden="true" className="text-status-critical">
            *
          </span>
        ) : null}
      </label>
      {control}
      {error ? (
        <p id={`${htmlFor}-error`} className="text-[11px] leading-5 text-status-critical">
          {error}
        </p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className="text-[11px] leading-5 text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface TextInputProps extends ComponentPropsWithoutRef<"input"> {
  invalid?: boolean;
}

export function TextInput({ className, invalid, ...props }: TextInputProps) {
  return (
    <input
      {...props}
      aria-invalid={invalid || undefined}
      className={cx("h-9 px-3", CONTROL_BASE, invalid && INVALID_CONTROL, className)}
    />
  );
}

export interface TextAreaProps extends ComponentPropsWithoutRef<"textarea"> {
  invalid?: boolean;
}

export function TextArea({ className, invalid, ...props }: TextAreaProps) {
  return (
    <textarea
      {...props}
      aria-invalid={invalid || undefined}
      className={cx("min-h-24 px-3 py-2", CONTROL_BASE, invalid && INVALID_CONTROL, className)}
    />
  );
}

export interface SelectInputProps extends ComponentPropsWithoutRef<"select"> {
  invalid?: boolean;
}

export function SelectInput({ className, invalid, children, ...props }: SelectInputProps) {
  return (
    <select
      {...props}
      aria-invalid={invalid || undefined}
      className={cx("h-9 px-2.5 pe-8", CONTROL_BASE, invalid && INVALID_CONTROL, className)}
    >
      {children}
    </select>
  );
}

export interface ToggleFieldProps {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** Compact switch used for `is_active` in the three masters drawers. */
export function ToggleField({
  id,
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
}: ToggleFieldProps) {
  const descriptionId = `${id}-description`;

  return (
    <div className="flex items-start justify-between gap-4 rounded-control border border-hairline bg-canvas px-3 py-2.5">
      <div className="min-w-0 space-y-0.5">
        <label htmlFor={id} className="block text-xs font-medium text-ink">
          {label}
        </label>
        {description ? (
          <p id={descriptionId} className="text-[11px] leading-5 text-muted">
            {description}
          </p>
        ) : null}
      </div>
      <label
        htmlFor={id}
        className={cx(
          "relative mt-0.5 inline-flex shrink-0",
          disabled ? "cursor-not-allowed" : "cursor-pointer",
        )}
      >
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(event) => onCheckedChange(event.target.checked)}
          disabled={disabled}
          aria-describedby={description ? descriptionId : undefined}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className={cx(
            "flex h-5 w-9 items-center rounded-full border p-0.5 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ink/20 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-canvas",
            checked ? "justify-end border-action bg-action" : "justify-start border-hairline bg-elevated",
            disabled && "opacity-60",
          )}
        >
          <span
            className={cx(
              "size-4 rounded-full transition-colors",
              checked ? "bg-action-ink" : "bg-muted",
            )}
          />
        </span>
      </label>
    </div>
  );
}
