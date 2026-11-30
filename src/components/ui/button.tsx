import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cx } from "@/lib/cx";

export type ButtonVariant = "primary" | "secondary" | "ghost";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leadingIcon?: LucideIcon;
  trailingIcon?: LucideIcon;
  fullWidth?: boolean;
  children: ReactNode;
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-action text-action-ink border border-transparent hover:bg-action-hover active:translate-y-px",
  secondary:
    "bg-surface text-ink border border-hairline hover:bg-elevated active:translate-y-px",
  ghost: "bg-transparent text-muted border border-transparent hover:bg-elevated hover:text-ink",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 gap-1.5 px-3 text-xs",
  md: "h-9 gap-2 px-4 text-sm",
};

/** BoardUI action button: 8px radius, monochrome, icon-by-reference. */
export function Button({
  variant = "primary",
  size = "md",
  leadingIcon: LeadingIcon,
  trailingIcon: TrailingIcon,
  fullWidth = false,
  className,
  type = "button",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        "inline-flex select-none items-center justify-center rounded-control font-medium transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50",
        VARIANTS[variant],
        SIZES[size],
        fullWidth && "w-full",
        className,
      )}
      {...rest}
    >
      {LeadingIcon ? <LeadingIcon aria-hidden="true" className="size-4 shrink-0" /> : null}
      <span className="truncate">{children}</span>
      {TrailingIcon ? <TrailingIcon aria-hidden="true" className="size-4 shrink-0" /> : null}
    </button>
  );
}
