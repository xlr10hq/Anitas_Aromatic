"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCheckIcon } from "@solar-icons/react/linear";

import {
  hasUncertainSubmission,
  setUncertainSubmission,
  uncertainStorageKey,
} from "@/components/inventory/uncertain-submit";
import { Button } from "@/components/ui/button";
import { FormField, TextArea, TextInput, ToggleField } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { formatMasterError } from "@/lib/format-master-error";
import { formatDateOnly } from "@/lib/masters";
import { formatClaimMonth, formatSignedInr } from "@/lib/distributors";
import { getMonthlyDistributorClaims, settleDistributorClaim } from "@/modules/distributors/claims";
import {
  formatZodError,
  settleDistributorClaimSchema,
} from "@/modules/distributors/schemas";
import type {
  DistributorMonthlyClaimGroup,
  DistributorSettlementResult,
} from "@/modules/distributors/types";

export interface SettleClaimDrawerProps {
  open: boolean;
  group: DistributorMonthlyClaimGroup;
  claimMonth: string;
  onClose: () => void;
  onSettled: (result: DistributorSettlementResult) => void;
}

function formatUncertainTime(value: number | null): string {
  if (!value) {
    return "";
  }

  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function SettleClaimDrawer({
  open,
  group,
  claimMonth,
  onClose,
  onSettled,
}: SettleClaimDrawerProps) {
  const formId = useId();
  const router = useRouter();

  const [exactGroup, setExactGroup] = useState<DistributorMonthlyClaimGroup | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [paymentReference, setPaymentReference] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<DistributorSettlementResult | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [reconcile, setReconcile] = useState(false);
  const [uncertainAt, setUncertainAt] = useState<number | null>(null);
  const [reloadedAfterUncertain, setReloadedAfterUncertain] = useState(false);
  const reloadAfterUncertainRef = useRef(false);

  // Freeze the billing month when the drawer opens. Background filter changes
  // must never retarget an in-flight settlement or its reconciliation lock.
  const [pinnedMonth, setPinnedMonth] = useState(claimMonth);

  useEffect(() => {
    if (open) {
      setPinnedMonth(claimMonth);
    }
  }, [open, group.buyer_id]);

  const lockKey = uncertainStorageKey([
    "claim_settlement",
    group.buyer_id,
    pinnedMonth,
  ]);

  useEffect(() => {
    if (!open) {
      return;
    }

    setPaymentReference("");
    setNotes("");
    setPending(false);
    setError(null);
    setSubmitted(null);
    setUncertain(false);
    setReconcile(false);
    setUncertainAt(null);
    setReloadedAfterUncertain(false);
    reloadAfterUncertainRef.current = false;
  }, [open, group.buyer_id]);

  useEffect(() => {
    setUncertain(hasUncertainSubmission(lockKey));
    setReconcile(false);
  }, [lockKey]);

  // Settlement always checks the unfiltered month/buyer totals, never the
  // filtered table that opened this drawer.
  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setExactGroup(null);

    getMonthlyDistributorClaims({
      claim_month: pinnedMonth,
      buyer_id: group.buyer_id,
    })
      .then((result) => {
        if (cancelled) {
          return;
        }

        if (result.error || !result.data) {
          setLoadError(
            formatMasterError(result.error, "Could not verify this month's pending claims."),
          );
          return;
        }

        setExactGroup(
          result.data.distributors.find(
            (distribution) => distribution.buyer_id === group.buyer_id,
          ) ?? null,
        );

        if (reloadAfterUncertainRef.current) {
          reloadAfterUncertainRef.current = false;
          setReloadedAfterUncertain(true);
        }
      })
      .catch((cause) => {
        if (!cancelled) {
          setLoadError(
            formatMasterError(cause, "Could not verify this month's pending claims."),
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, group.buyer_id, pinnedMonth, reloadToken]);

  const pendingItems = (exactGroup?.items ?? []).filter(
    (item) => item.status === "pending",
  );
  const pendingCount = exactGroup?.pending_count ?? 0;
  const canSettle = pendingCount > 0;

  // Already-loaded settlement headers/items power the reconciliation check;
  // no extra backend read is issued for this list.
  const referenceSource = exactGroup ?? group;
  const recordedReferences = Array.from(
    new Set(
      [
        ...referenceSource.settlements.map((settlement) => settlement.payment_reference),
        ...referenceSource.items.map((item) => item.payment_reference),
      ]
        .map((reference) => reference?.trim() ?? "")
        .filter((reference) => reference !== ""),
    ),
  );

  function dismissUncertain(): void {
    setUncertainSubmission(lockKey, false);
    setUncertain(false);
    setReconcile(false);
    setError(null);
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (pending || submitted || !canSettle) {
      return;
    }

    setError(null);

    const parsed = settleDistributorClaimSchema.safeParse({
      buyer_id: group.buyer_id,
      claim_month: pinnedMonth,
      payment_reference: paymentReference,
      notes,
    });

    if (!parsed.success) {
      setError(formatZodError(parsed.error));
      return;
    }

    setUncertainSubmission(lockKey, true);
    setPending(true);

    try {
      const result = await settleDistributorClaim(parsed.data);

      if (result.error || !result.data) {
        // Settlement is final and a generic/transport error may still have
        // committed. Keep the lock until the operator reloads the month or
        // explicitly dismisses it.
        setUncertainSubmission(lockKey, true);
        setUncertain(true);
        setReconcile(false);
        setUncertainAt(Date.now());
        setReloadedAfterUncertain(false);
        reloadAfterUncertainRef.current = false;
        setError(
          `${formatMasterError(result.error, "Could not settle distributor claims.")} Reload the month before retrying.`,
        );
        return;
      }

      setUncertainSubmission(lockKey, false);
      setUncertain(false);
      setReconcile(false);
      setUncertainAt(null);
      setReloadedAfterUncertain(false);
      reloadAfterUncertainRef.current = false;
      setSubmitted(result.data);
      router.refresh();
      onSettled(result.data);
    } catch (cause) {
      const detail = formatMasterError(cause, "");
      setUncertainSubmission(lockKey, true);
      setUncertain(true);
      setReconcile(false);
      setUncertainAt(Date.now());
      setReloadedAfterUncertain(false);
      reloadAfterUncertainRef.current = false;
      setError(
        `The settlement status is uncertain — the server may already have settled this month. Reload before retrying.${
          detail ? ` ${detail}` : ""
        }`,
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <SlideOverDrawer
      open={open}
      onClose={() => {
        if (!pending) {
          onClose();
        }
      }}
      closeDisabled={pending}
      size="lg"
      eyebrow="Distributors · Claim settlement"
      title={submitted ? `Settlement ${submitted.settlement_number}` : `Settle ${group.company_name}`}
      description={`${formatClaimMonth(pinnedMonth)} · net variance settles every pending claim for the month.`}
      footer={
        submitted ? (
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button
              type="submit"
              form={formId}
              leadingIcon={ClipboardCheckIcon}
              disabled={
                pending ||
                loading ||
                Boolean(loadError) ||
                !canSettle ||
                (uncertain && !reconcile)
              }
            >
              {pending ? "Settling…" : "Settle claims"}
            </Button>
          </>
        )
      }
    >
      {submitted ? (
        <div className="space-y-4">
          <InlineNotice tone="healthy" title="Distributor claims settled">
            <span className="tnum">{submitted.settlement_number}</span> settled{" "}
            {submitted.settled_claim_count} claim
            {submitted.settled_claim_count === 1 ? "" : "s"} for a net{" "}
            {formatSignedInr(submitted.net_variance_amount)} on{" "}
            {formatDateOnly(submitted.settled_at)} · {formatClaimMonth(pinnedMonth)}.
          </InlineNotice>
          <p className="text-[12px] leading-5 text-muted">
            This settlement is final. Reload the month to see the updated claim statuses.
          </p>
        </div>
      ) : (
        <form id={formId} onSubmit={handleSubmit} className="space-y-5" noValidate>
          <fieldset disabled={pending} className="m-0 min-w-0 space-y-5 border-0 p-0">
            {error ? (
              <InlineNotice tone="critical" title="Could not settle these claims">
                {error}
              </InlineNotice>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone="neutral" label={formatClaimMonth(pinnedMonth)} />
              <StatusPill tone="neutral" label={`Base discount ${group.base_discount_pct}%`} />
              {exactGroup ? (
                <StatusPill
                  tone={pendingCount > 0 ? "warning" : "healthy"}
                  label={`${pendingCount} pending`}
                />
              ) : null}
            </div>

            {loading ? (
              <div
                className="rounded-control border border-hairline bg-surface px-4 py-8 text-center"
                aria-busy="true"
              >
                <div className="mx-auto h-3 w-44 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
                <p className="mt-2 text-[12px] text-muted">
                  Verifying the unfiltered month totals…
                </p>
              </div>
            ) : loadError ? (
              <div className="space-y-3">
                <InlineNotice tone="critical" title="Could not verify pending claims">
                  {loadError}
                </InlineNotice>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setReloadToken((token) => token + 1)}
                >
                  Retry
                </Button>
              </div>
            ) : exactGroup ? (
              <>
                <dl className="grid grid-cols-2 gap-3 text-[12px] sm:grid-cols-3">
                  <div className="min-w-0 space-y-0.5">
                    <dt className="text-[11px] uppercase tracking-wider text-muted">
                      Pending claims
                    </dt>
                    <dd className="tnum font-medium text-ink">{pendingCount}</dd>
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <dt className="text-[11px] uppercase tracking-wider text-muted">
                      Pending variance
                    </dt>
                    <dd className="tnum font-semibold text-ink">
                      {formatSignedInr(exactGroup.pending_variance)}
                    </dd>
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <dt className="text-[11px] uppercase tracking-wider text-muted">
                      Already settled
                    </dt>
                    <dd className="tnum text-ink">
                      {exactGroup.settled_count} · {formatSignedInr(exactGroup.settled_variance)}
                    </dd>
                  </div>
                </dl>

                {canSettle ? (
                  <section className="space-y-2">
                    <h3 className="text-[13px] font-semibold text-ink">
                      Pending claim entries
                    </h3>
                    <ul className="divide-y divide-hairline overflow-hidden rounded-control border border-hairline">
                      {pendingItems.map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="tnum text-[11px] text-muted">
                              {item.order_number ?? item.order_id} ·{" "}
                              {formatDateOnly(item.order_date)}
                            </p>
                            <p className="truncate text-[12px] text-ink">
                              {item.sku_code ?? "—"} · {item.product_name ?? "Item"}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="tnum text-[11px] text-muted">
                              {item.base_discount_pct}% → {item.final_discount_pct}%
                            </span>
                            <span className="tnum text-[12px] font-medium text-ink">
                              {formatSignedInr(item.rupee_variance)}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : (
                  <InlineNotice tone="healthy" title="No pending claims">
                    This distributor and month has nothing left to settle.
                  </InlineNotice>
                )}
              </>
            ) : (
              <InlineNotice tone="warning" title="No pending claims">
                This distributor and month has nothing left to settle.
              </InlineNotice>
            )}

            <FormField
              label="Payment transaction reference"
              htmlFor={`${formId}-reference`}
              required
              hint="Bank/UPI transaction id or settlement voucher number (1–160 characters)."
            >
              <TextInput
                id={`${formId}-reference`}
                value={paymentReference}
                onChange={(event) => setPaymentReference(event.target.value)}
                maxLength={160}
                className="tnum"
                placeholder="e.g. UPI-20261209-001"
                autoComplete="off"
              />
            </FormField>

            <FormField label="Settlement notes" htmlFor={`${formId}-notes`}>
              <TextArea
                id={`${formId}-notes`}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={2000}
                rows={2}
                placeholder="Optional settlement context."
              />
            </FormField>

            {uncertain ? (
              <div className="space-y-2 rounded-control border border-status-critical-line bg-status-critical-soft/40 p-3">
                <InlineNotice tone="critical" title="Settlement status uncertain">
                  The last attempt
                  {uncertainAt ? ` at ${formatUncertainTime(uncertainAt)}` : ""} may have
                  settled this month even though the response was lost. Reload the claims
                  ledger before retrying.
                </InlineNotice>
                <div className="rounded-control border border-hairline bg-surface px-3 py-2">
                  <p className="text-[11px] uppercase tracking-wider text-muted">
                    Recorded references · {formatClaimMonth(pinnedMonth)}
                  </p>
                  {recordedReferences.length > 0 ? (
                    <p className="tnum mt-1 break-words text-[12px] text-ink">
                      {recordedReferences.join(" · ")}
                    </p>
                  ) : (
                    <p className="mt-1 text-[12px] text-muted">
                      None recorded yet for this distributor and month.
                    </p>
                  )}
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  onClick={() => {
                    reloadAfterUncertainRef.current = true;
                    setReloadedAfterUncertain(false);
                    setReconcile(false);
                    setReloadToken((token) => token + 1);
                    router.refresh();
                  }}
                  disabled={pending || loading}
                >
                  {loading ? "Reloading claims…" : "Reload Claims Ledger"}
                </Button>
                <p
                  className={
                    reloadedAfterUncertain
                      ? "text-[11px] leading-5 text-status-healthy"
                      : "text-[11px] leading-5 text-muted"
                  }
                >
                  {reloadedAfterUncertain
                    ? "Claims ledger reloaded. Confirm the payment reference was not recorded, then acknowledge the retry."
                    : "Reload the claims ledger before acknowledging a retry."}
                </p>
                <ToggleField
                  id={`${formId}-reconcile`}
                  label="I reloaded the month and verified these claims are not already settled"
                  checked={reconcile}
                  disabled={pending || !reloadedAfterUncertain}
                  onCheckedChange={(checked) => {
                    // Acknowledging only unlocks this form session; the lock is
                    // cleared by the replacement submission's response.
                    setReconcile(checked);
                  }}
                />
                <p className="text-[11px] leading-5 text-muted">
                  Already settled? Dismiss the warning without settling twice.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  onClick={dismissUncertain}
                  disabled={pending}
                >
                  Confirmed already posted — dismiss lock
                </Button>
              </div>
            ) : null}
          </fieldset>
        </form>
      )}
    </SlideOverDrawer>
  );
}
