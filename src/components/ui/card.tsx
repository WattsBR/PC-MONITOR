import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.ComponentProps<"section">) {
  return (
    <section
      className={cn(
        "relative min-w-0 overflow-hidden rounded-[28px] border border-border bg-card p-5 text-card-foreground shadow-sm sm:p-6",
        className,
      )}
      {...props}
    />
  );
}

export function CardLabel({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("text-[13px] tracking-[-0.01em] text-muted-foreground", className)} {...props} />;
}

export function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex items-center justify-between gap-3", className)} {...props} />;
}

export function BigValue({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("mt-2.5 font-mono text-[38px] font-medium leading-none tracking-[-0.04em] tnum sm:text-[44px]", className)}
      {...props}
    />
  );
}

/** `wrap` lets long values break onto more lines instead of being cut with an ellipsis. */
export function KV({ k, v, className, wrap }: { k: React.ReactNode; v: React.ReactNode; className?: string; wrap?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 border-t border-border py-[10px] text-[13px]", className)}>
      <span className="shrink-0 tracking-[-0.01em] text-muted-foreground">{k}</span>
      <span className={cn("text-right font-mono tracking-[-0.03em] tnum", wrap ? "min-w-0 break-words" : "truncate")}>{v}</span>
    </div>
  );
}

export function Pill({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      className={cn("inline-flex h-8 items-center gap-2 rounded-xl border border-border bg-card px-3 font-mono text-xs tracking-[-0.02em]", className)}
      {...props}
    />
  );
}
