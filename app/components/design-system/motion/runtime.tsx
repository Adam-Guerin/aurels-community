"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";

const reducedQuery = "(prefers-reduced-motion: reduce)";
const getReduced = () => window.matchMedia(reducedQuery).matches;
const serverReduced = () => false;
function subscribeReduced(listener: () => void) {
  const media = window.matchMedia(reducedQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

const MotionSettings = createContext({ reduce: false, speed: 1 });
export function MotionScope({ reduce = false, speed = 1, children }: {
  reduce?: boolean; speed?: number; children: ReactNode;
}) {
  return <MotionSettings.Provider value={{ reduce, speed }}>
    <div data-au-motion-speed data-au-motion-reduce={reduce || undefined}
      style={{ "--au-motion-speed": speed } as CSSProperties}>{children}</div>
  </MotionSettings.Provider>;
}

export function useMotion() {
  const settings = useContext(MotionSettings);
  const systemReduced = useSyncExternalStore(subscribeReduced, getReduced, serverReduced);
  return { reduced: settings.reduce || systemReduced || settings.speed === 0, speed: settings.speed };
}

export function useVisible(ref: RefObject<Element | null>, enabled = true) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!enabled || !ref.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, enabled]);
  return enabled && visible;
}

export function motionMilliseconds(css: CSSStyleDeclaration, token: string) {
  const value = css.getPropertyValue(`--au-motion-${token}`).trim();
  const number = parseFloat(value);
  return (Number.isFinite(number) ? number : 0) * (value.endsWith("ms") ? 1 : 1000);
}

export function timing(node: HTMLElement, token: "micro" | "standard" | "enter", speed: number) {
  const css = getComputedStyle(node);
  const duration = motionMilliseconds(css, token) * speed;
  return { duration, easing: css.getPropertyValue("--au-ease-enter").trim() };
}

export const tiltSpring = { stiffness: 245, damping: 26, mass: .85, maxDegrees: 5 };
