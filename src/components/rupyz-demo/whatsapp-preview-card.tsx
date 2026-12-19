import type { ReactNode } from "react";
import { ChatRoundCheckIcon } from "@solar-icons/react/linear";

import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatDemoTimestamp } from "@/lib/rupyz-demo";

export interface WhatsAppPreviewCardProps {
  kind: "quote" | "confirmation";
  recipientName: string;
  recipientPhone: string;
  message: string;
  sentAt: string | null;
  children?: ReactNode;
  className?: string;
}

/** Token-themed, browser-only WhatsApp message preview for the demo simulator. */
export function WhatsAppPreviewCard({
  kind,
  recipientName,
  recipientPhone,
  message,
  sentAt,
  children,
  className,
}: WhatsAppPreviewCardProps) {
  const isQuote = kind === "quote";
  const title = isQuote
    ? "Customer WhatsApp Quote Preview"
    : "Customer Order Confirmation WhatsApp Preview";
  const statusLabel = isQuote ? "Quote Sent" : "Confirmation Sent";

  return (
    <section
      aria-label={title}
      className={cx(
        "rounded-xl border border-hairline bg-canvas p-3.5",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <ChatRoundCheckIcon
            aria-hidden="true"
            size={16}
            className="mt-0.5 shrink-0 text-status-healthy"
          />
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-ink">{title}</p>
            <p className="text-[11px] leading-5 text-muted">
              Simulated delivery to{" "}
              <span className="tabular-nums text-ink">{recipientPhone}</span>
            </p>
          </div>
        </div>
        <StatusPill tone={isQuote ? "neutral" : "healthy"} label={statusLabel} />
      </div>

      <div className="mt-3 overflow-hidden rounded-xl border border-status-healthy-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-status-healthy-soft px-3.5 py-2">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="size-2 rounded-full bg-status-healthy" />
            <p className="text-[11px] font-medium text-ink">WhatsApp · {recipientName}</p>
          </div>
          {sentAt ? (
            <p className="text-[11px] tabular-nums text-muted">
              {formatDemoTimestamp(sentAt)}
            </p>
          ) : null}
        </div>
        <p className="whitespace-pre-wrap px-3.5 py-3 text-[13px] leading-6 text-ink tabular-nums">
          {message}
        </p>
      </div>

      {children ? <div className="mt-3 flex flex-wrap gap-2">{children}</div> : null}
    </section>
  );
}
