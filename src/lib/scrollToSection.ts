export const LANDING_SECTION_IDS = [
  'features',
  'modules',
  'how-it-works',
  'about',
  'contact',
] as const;

export type LandingSectionId = (typeof LANDING_SECTION_IDS)[number];

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function scrollToLandingSection(sectionId: string): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return false;
  }

  const target = document.getElementById(sectionId);
  if (!target) {
    return false;
  }

  const behavior: ScrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth';
  target.scrollIntoView({ behavior, block: 'start' });

  const nextHash = `#${sectionId}`;
  if (window.location.hash !== nextHash) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${nextHash}`);
  }

  return true;
}
