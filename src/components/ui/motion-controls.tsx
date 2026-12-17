import React from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import {
  LazyMotion,
  domAnimation,
  m,
  useReducedMotion,
  type HTMLMotionProps,
} from 'motion/react';

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Loads only the small animation feature set once for the whole app, so the
 * motion library stays light on mobile.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      {children}
    </LazyMotion>
  );
}

/**
 * A button with a short, gentle press. Motion is switched off for visitors who
 * ask for reduced motion. `glow` adds the soft shimmer sweep (primary actions).
 */
export const MotionButton = React.forwardRef<
  HTMLButtonElement,
  HTMLMotionProps<'button'> & { glow?: boolean }
>(function MotionButton({ glow, className, children, ...props }, ref) {
  const reduce = useReducedMotion();
  return (
    <m.button
      ref={ref}
      whileTap={reduce ? undefined : { scale: 0.97 }}
      transition={{ duration: 0.14, ease: EASE }}
      className={glow ? `btn-glow ${className ?? ''}` : className}
      {...props}
    >
      {children}
    </m.button>
  );
});

const MotionRouterLink = m.create(Link);

/** The same gentle press for link-style actions (Upgrade / plans). */
export function MotionLink({
  glow,
  className,
  children,
  ...props
}: LinkProps & { glow?: boolean; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <MotionRouterLink
      whileTap={reduce ? undefined : { scale: 0.98 }}
      transition={{ duration: 0.14, ease: EASE }}
      className={glow ? `btn-glow ${className ?? ''}` : className}
      {...(props as object)}
    >
      {children}
    </MotionRouterLink>
  );
}
