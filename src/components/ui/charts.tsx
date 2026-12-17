import * as React from "react";
import { cn } from "@/lib/utils";

/* SVG-only live charts, adapted from the analytics bento: smooth area line,
   mirrored wave, ring gauge and meters. Colors are any CSS color. */

const ease = (t: number) => 1 - Math.pow(1 - t, 3);

export function useReducedMotion() {
  const [r, setR] = React.useState(false);
  React.useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    setR(m.matches);
    const on = () => setR(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return r;
}

export function useSize() {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const [size, setSize] = React.useState({ w: 0, h: 0 });
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width), h = Math.round(e.contentRect.height);
      setSize((p) => (p.w === w && p.h === h ? p : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** smooth path through points (catmull-rom as cubic beziers) */
function smooth(P: [number, number][]) {
  const n = P.length;
  if (n < 2) return "";
  const g = (i: number) => P[Math.max(0, Math.min(n - 1, i))];
  let d = `M${P[0][0]},${P[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2), k = 0.18;
    d += `C${p1[0] + (p2[0] - p0[0]) * k},${p1[1] + (p2[1] - p0[1]) * k} ${p2[0] - (p3[0] - p1[0]) * k},${p2[1] - (p3[1] - p1[1]) * k} ${p2[0]},${p2[1]}`;
  }
  return d;
}

/** Animated number; `format` turns the in-flight value into text. */
export function CountUp({ value, format, duration = 700 }: { value: number; format: (v: number) => string; duration?: number }) {
  const ref = React.useRef<HTMLSpanElement | null>(null);
  const from = React.useRef(0);
  const fmt = React.useRef(format);
  fmt.current = format;
  const reduce = useReducedMotion();
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce || !Number.isFinite(value)) { el.textContent = fmt.current(value); from.current = value; return; }
    const a = from.current, t0 = performance.now();
    let raf = 0;
    const f = (now: number) => {
      const t = Math.min(1, (now - t0) / duration), v = a + (value - a) * ease(t);
      el.textContent = fmt.current(v);
      from.current = v;
      if (t < 1) raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, reduce]);
  return <span ref={ref}>{format(0)}</span>;
}

/* ---------------- tooltip ---------------- */

export type Tip = { title: string; rows: { label: string; value: string; color?: string }[] };
type TipApi = { show: (x: number, y: number, t: Tip) => void; hide: () => void };
const TipContext = React.createContext<React.MutableRefObject<TipApi | null> | null>(null);

export function TooltipProvider({ children }: { children: React.ReactNode }) {
  const api = React.useRef<TipApi | null>(null);
  return (
    <TipContext.Provider value={api}>
      {children}
      <TooltipLayer api={api} />
    </TipContext.Provider>
  );
}

export function useTip() {
  const api = React.useContext(TipContext);
  return React.useMemo(
    () => ({ show: (x: number, y: number, t: Tip) => api?.current?.show(x, y, t), hide: () => api?.current?.hide() }),
    [api],
  );
}

function TooltipLayer({ api }: { api: React.MutableRefObject<TipApi | null> }) {
  const [tip, setTip] = React.useState<(Tip & { x: number; y: number }) | null>(null);
  const [pos, setPos] = React.useState({ l: 0, t: 0 });
  const box = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    api.current = { show: (x, y, t) => setTip({ ...t, x, y }), hide: () => setTip(null) };
    return () => { api.current = null; };
  }, [api]);
  React.useLayoutEffect(() => {
    if (!tip || !box.current) return;
    const r = box.current.getBoundingClientRect();
    let l = tip.x + 14, t = tip.y - r.height - 12;
    if (l + r.width > window.innerWidth - 8) l = tip.x - r.width - 14;
    if (t < 8) t = tip.y + 16;
    setPos({ l, t });
  }, [tip]);
  return (
    <div
      ref={box}
      role="tooltip"
      className={cn(
        "pointer-events-none fixed z-50 whitespace-nowrap rounded-xl border border-border bg-popover/95 px-2.5 py-2 text-xs text-popover-foreground shadow-lg backdrop-blur-md transition-opacity duration-150",
        tip ? "opacity-100" : "opacity-0",
      )}
      style={{ left: pos.l, top: pos.t }}
    >
      {tip && (
        <>
          <div className="mb-1 text-muted-foreground">{tip.title}</div>
          {tip.rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                {r.color && <i className="inline-block size-2 rounded-[2px]" style={{ background: r.color }} />}
                {r.label}
              </span>
              <b className="font-mono font-medium tnum">{r.value}</b>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

const ago = (n: number, i: number) => (i === n - 1 ? "agora" : `há ${n - 1 - i}s`);

/* ---------------- area line (live history) ---------------- */

export function AreaChart({
  values, max, colors, caption, label, format, className, axis = true,
}: {
  values: number[]; max?: number; colors: [string, string]; caption?: string; label: string;
  format: (v: number) => string; className?: string; axis?: boolean;
}) {
  const [ref, { w: W, h: H }] = useSize();
  const [hover, setHover] = React.useState<number | null>(null);
  const tip = useTip();
  const id = React.useId().replace(/:/g, "");
  const n = values.length;
  const hi = max ?? Math.max(1, ...values) * 1.15;
  const top = axis || caption ? 26 : 8, bot = 8, left = 8, right = axis ? 40 : 12;
  const X = (i: number) => left + (n > 1 ? i / (n - 1) : 1) * (W - left - right);
  const Y = (v: number) => top + (1 - Math.min(v, hi) / hi) * (H - top - bot);
  const P = values.map((v, i) => [X(i), Y(v)] as [number, number]);
  const d = W && n > 1 ? smooth(P) : "";
  const last = P[n - 1];
  const ticks = max ? [max * 0.25, max * 0.5, max * 0.75, max] : [hi * 0.33, hi * 0.66];

  const move = (e: React.PointerEvent) => {
    const r = (e.currentTarget as SVGRectElement).ownerSVGElement!.getBoundingClientRect();
    const i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - left) / (W - left - right)) * (n - 1))));
    setHover(i);
    tip.show(r.left + P[i][0], r.top + P[i][1], { title: ago(n, i), rows: [{ label, value: format(values[i]), color: colors[1] }] });
  };

  return (
    <div ref={ref} className={cn("relative min-h-[140px] flex-1 overflow-hidden rounded-[18px] border border-border bg-muted/40 dark:bg-muted/30", className)}>
      {caption && <div className="pointer-events-none absolute left-3 top-2.5 text-[11px] tracking-[-0.01em] text-muted-foreground">{caption}</div>}
      {W > 0 && n > 1 && (
        <svg width={W} height={H} className="block" role="img" aria-label={`${label}: ${format(values[n - 1])}`}>
          <defs>
            <linearGradient id={`${id}l`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" style={{ stopColor: colors[0] }} />
              <stop offset="1" style={{ stopColor: colors[1] }} />
            </linearGradient>
            <linearGradient id={`${id}a`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" style={{ stopColor: colors[1], stopOpacity: 0.22 }} />
              <stop offset="1" style={{ stopColor: colors[1], stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          {axis && ticks.map((v) => (
            <g key={v}>
              <line x1={0} x2={W} y1={Y(v)} y2={Y(v)} className="stroke-border" strokeWidth={1} />
              <text x={W - 8} y={Y(v) - 4} textAnchor="end" fontSize={10} className="fill-muted-foreground font-mono">{format(v)}</text>
            </g>
          ))}
          <path d={`${d}L${last[0]},${H}L${P[0][0]},${H}Z`} fill={`url(#${id}a)`} />
          <path d={d} fill="none" stroke={`url(#${id}l)`} strokeWidth={2.5} strokeLinecap="round" />
          <circle cx={last[0]} cy={last[1]} r={4.5} style={{ fill: colors[1] }} className="stroke-card" strokeWidth={2} />
          {hover !== null && (
            <>
              <line x1={P[hover][0]} x2={P[hover][0]} y1={0} y2={H} className="stroke-muted-foreground/50" strokeWidth={1} />
              <circle cx={P[hover][0]} cy={P[hover][1]} r={4.5} style={{ fill: colors[1] }} className="stroke-card" strokeWidth={2} />
            </>
          )}
          <rect width={W} height={H} fill="transparent" onPointerMove={move} onPointerLeave={() => { setHover(null); tip.hide(); }} />
        </svg>
      )}
    </div>
  );
}

/* ---------------- mirrored wave: one series up, one down ---------------- */

export function MirrorWave({
  up, down, labels, colors, format, className,
}: {
  up: number[]; down: number[]; labels: [string, string]; colors: { up: [string, string]; down: [string, string] };
  format: (v: number) => string; className?: string;
}) {
  const [ref, { w: W, h: H }] = useSize();
  const [hover, setHover] = React.useState<number | null>(null);
  const tip = useTip();
  const id = React.useId().replace(/:/g, "");
  const n = up.length;
  const max = Math.max(1, ...up, ...down);
  const pad = 14, mid = H / 2, amp = H / 2 - 12;
  const X = (i: number) => pad + (n > 1 ? i / (n - 1) : 1) * (W - 2 * pad);
  const path = (a: number[], dir: number) => smooth(a.map((v, i) => [X(i), mid + dir * (2 + (v / max) * amp)] as [number, number]));

  const move = (e: React.PointerEvent) => {
    const r = (e.currentTarget as SVGRectElement).ownerSVGElement!.getBoundingClientRect();
    const i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - pad) / (W - 2 * pad)) * (n - 1))));
    setHover(i);
    tip.show(r.left + X(i), r.top + 12, {
      title: ago(n, i),
      rows: [
        { label: labels[0], value: format(up[i]), color: colors.up[1] },
        { label: labels[1], value: format(down[i]), color: colors.down[1] },
      ],
    });
  };

  return (
    <div ref={ref} className={cn("relative min-h-[120px] flex-1 overflow-hidden rounded-[18px] border border-border bg-muted/40 dark:bg-muted/30", className)}>
      {W > 0 && n > 1 && (
        <svg width={W} height={H} className="block" role="img" aria-label={`${labels[0]} e ${labels[1]}`}>
          <defs>
            <linearGradient id={`${id}u`} x1="0" x2="1" y1="0" y2="0">
              <stop offset=".1" style={{ stopColor: colors.up[0] }} />
              <stop offset=".9" style={{ stopColor: colors.up[1] }} />
            </linearGradient>
            <linearGradient id={`${id}d`} x1="0" x2="1" y1="0" y2="0">
              <stop offset=".1" style={{ stopColor: colors.down[0] }} />
              <stop offset=".9" style={{ stopColor: colors.down[1] }} />
            </linearGradient>
          </defs>
          {Array.from({ length: 9 }, (_, i) => 8 + ((H - 16) * i) / 8).map((y) => (
            <g key={y} className="stroke-muted-foreground/40">
              <line x1={4} x2={9} y1={y} y2={y} strokeWidth={1} />
              <line x1={W - 9} x2={W - 4} y1={y} y2={y} strokeWidth={1} />
            </g>
          ))}
          <line x1={pad} x2={W - pad} y1={mid} y2={mid} className="stroke-border" strokeWidth={1} />
          <path d={path(up, -1)} fill="none" stroke={`url(#${id}u)`} strokeWidth={2.2} strokeLinecap="round" />
          <path d={path(down, 1)} fill="none" stroke={`url(#${id}d)`} strokeWidth={2.2} strokeLinecap="round" />
          {hover !== null && <line x1={X(hover)} x2={X(hover)} y1={4} y2={H - 4} className="stroke-muted-foreground/60" strokeWidth={1} />}
          <rect width={W} height={H} fill="transparent" onPointerMove={move} onPointerLeave={() => { setHover(null); tip.hide(); }} />
        </svg>
      )}
    </div>
  );
}

/* ---------------- ring gauge ---------------- */

export function Ring({ value, size = 44, stroke = 5, color, children }: { value: number; size?: number; stroke?: number; color: string; children?: React.ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" className="stroke-border" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round"
          style={{ stroke: color, strokeDasharray: c, strokeDashoffset: c * (1 - Math.max(0, Math.min(1, value))), transition: "stroke-dashoffset .6s cubic-bezier(.2,.9,.25,1)" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

/* ---------------- meter bar ---------------- */

export function Meter({ value, color, className, height = 8 }: { value: number; color: string; className?: string; height?: number }) {
  return (
    <div className={cn("w-full overflow-hidden rounded-full bg-muted", className)} style={{ height }}>
      <div
        className="h-full rounded-full transition-[width] duration-700 [transition-timing-function:cubic-bezier(.2,.9,.25,1)]"
        style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }}
      />
    </div>
  );
}

export const heat = (pct: number) => (pct > 70 ? "var(--c-orange)" : pct > 40 ? "var(--c-amber)" : "var(--c-green)");
export const tempColor = (c: number) => (c >= 80 ? "var(--c-orange)" : c >= 60 ? "var(--c-amber)" : "var(--c-green)");
