import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  animate,
  m as motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  useVelocity,
} from 'motion/react';

export interface LiquidTab {
  key: string;
  label: string;
  to: string;
  /** Icon shown on the inactive tab, in the muted dock colour. */
  icon: React.ReactNode;
  /** Optional icon shown in white inside the active bubble. */
  activeIcon?: React.ReactNode;
  /** Optional count badge (unread likes or chat messages). */
  badge?: number;
}

interface LiquidNavProps {
  tabs: LiquidTab[];
  activeKey: string;
  /** Sound / haptic feedback kept from the old dock. */
  onPointerDown?: React.PointerEventHandler<HTMLElement>;
}

/* The dock is drawn in a coordinate space that matches real pixels: the SVG is
   measured with the bar, so the bump and the bubble stay aligned at any width. */
const BAR_TOP = 36;
const BUMP = 3;
const HW = 46;
const RADIUS = 26;
const BAR_BOTTOM = 96;
const BUBBLE = 54;
const BUBBLE_TOP = 31;

/** Rounded dock path with a convex bump centred on the active tab. */
function pathFor(cx: number, width: number): string {
  const crest = BAR_TOP - BUMP;
  const left = Math.max(RADIUS, Math.min(width - RADIUS, cx - HW));
  const right = Math.max(left, Math.min(width - RADIUS, cx + HW));
  const lc1 = Math.max(RADIUS, cx - 30);
  const lc2 = Math.max(RADIUS, cx - 32);
  const rc1 = Math.min(width - RADIUS, cx + 32);
  const rc2 = Math.min(width - RADIUS, cx + 30);

  return [
    `M ${RADIUS} ${BAR_TOP}`,
    `H ${left}`,
    `C ${lc1} ${BAR_TOP} ${lc2} ${crest} ${cx} ${crest}`,
    `C ${rc1} ${crest} ${rc2} ${BAR_TOP} ${right} ${BAR_TOP}`,
    `H ${width - RADIUS}`,
    `Q ${width} ${BAR_TOP} ${width} ${BAR_TOP + RADIUS}`,
    `V ${BAR_BOTTOM - RADIUS}`,
    `Q ${width} ${BAR_BOTTOM} ${width - RADIUS} ${BAR_BOTTOM}`,
    `H ${RADIUS}`,
    `Q 0 ${BAR_BOTTOM} 0 ${BAR_BOTTOM - RADIUS}`,
    `V ${BAR_TOP + RADIUS}`,
    `Q 0 ${BAR_TOP} ${RADIUS} ${BAR_TOP}`,
    'Z',
  ].join(' ');
}

/** Remembers the last tab across page shells so a route change still slides. */
let lastActiveKey: string | null = null;
/** Set when a tab is chosen with the keyboard, so focus follows it to the new page. */
let pendingFocusKey: string | null = null;

function CountBadge({ count, active }: { count: number; active: boolean }) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none flex h-5 min-w-5 items-center justify-center rounded-full bg-gold px-1 text-[0.75rem] font-bold leading-none text-[#241703] ring-2 ring-[#16100F] ${
        active ? 'absolute -right-1 -top-1' : 'absolute left-[36px] top-[31px]'
      }`}
    >
      {count > 9 ? '9+' : count}
    </span>
  );
}

/**
 * The member bottom bar: a floating dark-glass dock with a sliding bubble.
 * It keeps the existing tabs, order, routes and pointer feedback. The bubble
 * and the bump in the dock's top edge share one spring, so they move together.
 */
export const LiquidNav: React.FC<LiquidNavProps> = ({ tabs, activeKey, onPointerDown }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const reduce = useReducedMotion();

  const found = tabs.findIndex((tab) => tab.key === activeKey);
  const activeIndex = found < 0 ? 0 : found;
  const count = Math.max(tabs.length, 1);
  const centerFor = (index: number, measured = width) => ((index + 0.5) * measured) / count;
  const targetX = centerFor(activeIndex);

  const cx = useMotionValue(0);
  const bob = useMotionValue(0);
  const bubbleX = useTransform(cx, (value) => value - BUBBLE / 2);
  const bubblePath = useTransform(cx, (value) => pathFor(value, width));
  const clipPath = useTransform(bubblePath, (value) => `path("${value}")`);

  // A little liquid stretch while the bubble is moving, back to 1 at rest.
  const speed = useVelocity(cx);
  const velocityScaleX = useTransform(speed, [-900, 0, 900], [1.14, 1, 1.14], { clamp: true });
  const velocityScaleY = useTransform(speed, [-900, 0, 900], [0.85, 1, 0.85], { clamp: true });

  // The dock is responsive: measure its real width instead of stretching the SVG.
  useLayoutEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const measure = () => setWidth(node.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const initialized = useRef(false);
  const lastWidth = useRef(0);
  // Read once, during mount: the tab the member was on before this page.
  const arrivedFrom = useRef<string | null>(lastActiveKey);

  useEffect(() => {
    if (!width) return;
    const next = centerFor(activeIndex, width);
    const widthChanged = lastWidth.current !== width;
    lastWidth.current = width;

    bob.set(0);

    if (!initialized.current) {
      initialized.current = true;
      const fromKey = arrivedFrom.current;
      const fromIndex = fromKey ? tabs.findIndex((tab) => tab.key === fromKey) : -1;
      lastActiveKey = activeKey;

      // Each page carries its own shell, so a route change mounts a new dock.
      // Start the new bubble at the old tab and let it slide into place.
      if (fromKey && fromKey !== activeKey && fromIndex >= 0 && !reduce) {
        cx.set(centerFor(fromIndex, width));
      } else {
        cx.set(next);
        return;
      }
    } else if (reduce || widthChanged) {
      // Reduced motion: no spring, squash or settle bob; the bubble just moves.
      cx.set(next);
      return;
    }

    let cancelled = false;
    const travel = animate(cx, next, {
      type: 'spring',
      stiffness: 380,
      damping: 30,
      mass: 1,
      restDelta: 0.5,
      restSpeed: 8,
    });

    void travel.then(() => {
      if (cancelled) return;
      // A small drop into the seat once the bubble arrives.
      void animate(bob, [0, 5, 0], {
        duration: 0.34,
        times: [0, 0.45, 1],
        ease: 'easeInOut',
      });
    });

    return () => {
      cancelled = true;
      travel.stop();
    };
  }, [activeIndex, activeKey, width, reduce, cx, bob]);

  // Focus follows keyboard navigation across the page shell remount.
  useLayoutEffect(() => {
    if (!width || !pendingFocusKey || pendingFocusKey !== activeKey) return;
    pendingFocusKey = null;
    const link = wrapRef.current?.querySelector<HTMLAnchorElement>(
      `[role="tab"][data-tab="${activeKey}"]`
    );
    link?.focus({ preventScroll: true });
  }, [width, activeKey]);

  const selectFromKey = (event: React.KeyboardEvent<HTMLAnchorElement>, index: number) => {
    const last = tabs.length - 1;
    let next = index;
    if (event.key === 'ArrowRight') next = index >= last ? 0 : index + 1;
    else if (event.key === 'ArrowLeft') next = index <= 0 ? last : index - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else return;

    event.preventDefault();
    const links = wrapRef.current?.querySelectorAll<HTMLAnchorElement>('[role="tab"]');
    const target = links?.[next];
    if (!target) return;
    target.focus();
    pendingFocusKey = tabs[next]?.key ?? null;
    target.click();
  };

  return (
    <div
      ref={wrapRef}
      data-testid="liquid-nav"
      className="pointer-events-none fixed left-3 right-3 z-[45] md:hidden"
      style={{
        bottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)',
        height: BAR_BOTTOM,
      }}
      onPointerDown={onPointerDown}
    >
      {width > 0 && (
        <>
          {/* The blurred glass fill is clipped to the same path as the outline. */}
          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              clipPath,
              backgroundColor: 'rgba(22, 16, 15, 0.92)',
              backdropFilter: 'blur(14px)',
              WebkitBackdropFilter: 'blur(14px)',
            }}
          />
          <svg
            aria-hidden
            viewBox={`0 0 ${width} ${BAR_BOTTOM}`}
            width={width}
            height={BAR_BOTTOM}
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 overflow-visible"
          >
            <motion.path
              data-testid="liquid-bump"
              d={bubblePath}
              fill="none"
              stroke="rgba(255, 255, 255, 0.08)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </>
      )}

      <nav role="tablist" aria-label="Member navigation" aria-orientation="horizontal" className="absolute inset-0">
        {tabs.map((tab, index) => {
          const active = index === activeIndex;
          const left = width ? centerFor(index) : `${((index + 0.5) / count) * 100}%`;
          return (
            <Link
              key={tab.key}
              to={tab.to}
              role="tab"
              aria-label={tab.label}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              data-tab={tab.key}
              onKeyDown={(event) => selectFromKey(event, index)}
              className="liquid-nav-tab pointer-events-auto group absolute top-[46px] h-12 w-12 -translate-x-1/2 rounded-full grid place-items-center focus-visible:ring-2 focus-visible:ring-amber-400"
              style={{ left }}
            >
              {/* Inactive icon sits in the bar; the active one lives in the bubble. */}
              <span
                aria-hidden
                className={`pointer-events-none flex h-6 w-6 items-center justify-center transition-colors duration-200 ${
                  active
                    ? 'opacity-0'
                    : 'text-[#8A7076] group-hover:text-[#D9C2C7] group-active:text-[#D9C2C7]'
                }`}
              >
                {tab.icon}
              </span>
              {!active && tab.badge ? <CountBadge count={tab.badge} active={false} /> : null}
            </Link>
          );
        })}
      </nav>

      {width > 0 && (
        <motion.div
          aria-hidden
          data-testid="liquid-bubble"
          className="pointer-events-none absolute left-0 flex h-14 w-14 items-center justify-center rounded-full text-white"
          style={{
            top: BUBBLE_TOP,
            x: bubbleX,
            y: bob,
            scaleX: reduce ? 1 : velocityScaleX,
            scaleY: reduce ? 1 : velocityScaleY,
            background: 'linear-gradient(135deg, #E0859F, #9B2348)',
            boxShadow:
              'inset 0 0 0 1.5px rgba(245, 181, 68, 0.6), 0 10px 24px rgba(0, 0, 0, 0.35)',
            transformOrigin: 'center',
          }}
        >
          <span className="flex h-6 w-6 items-center justify-center">
            {tabs[activeIndex]?.activeIcon ?? tabs[activeIndex]?.icon}
          </span>
          {tabs[activeIndex]?.badge ? (
            <CountBadge count={tabs[activeIndex].badge as number} active />
          ) : null}
        </motion.div>
      )}
    </div>
  );
};
