import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Onboarding",
  description: "Set up a secure Aurels workspace and verify your first protected action.",
  alternates: { canonical: "/onboarding" },
  robots: { index: false, follow: false },
};

export default function OnboardingLayout({ children }: Readonly<{ children: ReactNode }>) {
  return children;
}
