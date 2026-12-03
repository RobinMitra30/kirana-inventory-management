import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Menu, X, Store } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  LANDING_SECTION_IDS,
  LandingSectionId,
  prefersReducedMotion,
  scrollToLandingSection,
} from '@/lib/scrollToSection';

const LANDING_PATHS = new Set(['/', '/home', '/landing']);

const NAV_LINKS: Array<{ label: string; id: LandingSectionId }> = [
  { label: 'Features', id: 'features' },
  { label: 'Modules', id: 'modules' },
  { label: 'How It Works', id: 'how-it-works' },
  { label: 'About', id: 'about' },
  { label: 'Contact', id: 'contact' },
];

export function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const isLandingRoute = LANDING_PATHS.has(location.pathname);

  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<LandingSectionId | ''>('');

  const navRef = useRef<HTMLElement>(null);
  const manualLockRef = useRef<{ id: LandingSectionId; expiresAt: number } | null>(null);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!isLandingRoute) {
      setActiveSection('');
      return;
    }

    const hashId = location.hash.replace(/^#/, '') as LandingSectionId;
    if (LANDING_SECTION_IDS.includes(hashId)) {
      setActiveSection(hashId);
      manualLockRef.current = { id: hashId, expiresAt: Date.now() + 900 };
    }
  }, [isLandingRoute, location.hash]);

  useEffect(() => {
    const updateScrollAndActiveSection = () => {
      setIsScrolled(window.scrollY > 10);

      if (!isLandingRoute) {
        return;
      }

      const lock = manualLockRef.current;
      if (lock && Date.now() < lock.expiresAt) {
        return;
      }

      if (window.scrollY < 160) {
        setActiveSection('');
        return;
      }

      const threshold = 160;
      let current: LandingSectionId | '' = '';

      for (const id of LANDING_SECTION_IDS) {
        const el = document.getElementById(id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= threshold) {
          current = id;
        }
      }

      if (
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 24
      ) {
        current = 'contact';
      }

      setActiveSection(current);
    };

    updateScrollAndActiveSection();
    window.addEventListener('scroll', updateScrollAndActiveSection, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', updateScrollAndActiveSection, { capture: true });
    };
  }, [isLandingRoute]);

  useEffect(() => {
    if (!mobileMenuOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };

    const handleClickOutside = (event: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setMobileMenuOpen(false);
      }
    };

    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        setMobileMenuOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('resize', handleResize);
    };
  }, [mobileMenuOpen]);

  const handleSectionClick = (event: React.MouseEvent<HTMLAnchorElement>, sectionId: LandingSectionId) => {
    event.preventDefault();
    setMobileMenuOpen(false);
    setActiveSection(sectionId);
    manualLockRef.current = { id: sectionId, expiresAt: Date.now() + 900 };

    if (isLandingRoute) {
      window.requestAnimationFrame(() => {
        scrollToLandingSection(sectionId);
      });
      return;
    }

    navigate(`/#${sectionId}`);
  };

  const handleBrandClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    setMobileMenuOpen(false);
    if (!isLandingRoute) {
      return;
    }

    event.preventDefault();
    setActiveSection('');
    manualLockRef.current = null;
    if (window.location.hash) {
      window.history.replaceState(null, '', `${location.pathname}${location.search}`);
    }
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  };

  return (
    <nav
      ref={navRef}
      aria-label="Primary navigation"
      className={cn(
        'sticky top-0 w-full z-50 transition-all duration-300 border-b',
        isScrolled
          ? 'bg-white/70 backdrop-blur-xl border-slate-200/60 shadow-lg shadow-teal-950/5 py-4'
          : 'bg-transparent border-transparent py-6'
      )}
    >
      <div className="max-w-7xl mx-auto px-6 flex items-center justify-between">
        <Link
          to="/"
          onClick={handleBrandClick}
          className="flex items-center gap-3 cursor-pointer hover:opacity-90 transition-opacity rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
        >
          <div className="w-10 h-10 rounded-xl bg-teal-600 flex items-center justify-center text-white font-bold text-xl shadow-lg shadow-teal-600/20">
            <Store className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 font-sans">
            Kirana Inventory
          </h1>
        </Link>

        {/* Desktop Menu */}
        <div className="hidden lg:flex items-center gap-6">
          {NAV_LINKS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <a
                key={item.id}
                href={`/#${item.id}`}
                onClick={(e) => handleSectionClick(e, item.id)}
                aria-current={isActive ? 'location' : undefined}
                className={cn(
                  'px-2.5 py-1.5 rounded-lg text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2',
                  isActive
                    ? 'text-teal-700 bg-white/60 shadow-xs'
                    : 'text-slate-700 hover:text-teal-700 hover:bg-white/40'
                )}
              >
                {item.label}
              </a>
            );
          })}
        </div>

        <div className="hidden md:flex items-center gap-4">
          <Link
            to="/login"
            className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
          >
            <Button
              variant="ghost"
              className="rounded-xl font-bold text-slate-700 hover:text-teal-900 hover:bg-white/50 transition-all"
            >
              Login
            </Button>
          </Link>
          <Link
            to="/login"
            className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
          >
            <Button className="rounded-xl font-bold px-6 bg-teal-600 hover:bg-teal-700 shadow-lg shadow-teal-600/20 text-white">
              Get Started
            </Button>
          </Link>
        </div>

        {/* Mobile Toggle */}
        <button
          type="button"
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileMenuOpen}
          aria-controls="landing-mobile-menu"
          className="lg:hidden p-2 text-slate-700 hover:bg-white/30 rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
        >
          {mobileMenuOpen ? <X /> : <Menu />}
        </button>
      </div>

      {/* Mobile Menu */}
      {mobileMenuOpen && (
        <div
          id="landing-mobile-menu"
          className="lg:hidden absolute top-full left-0 w-full bg-white/95 backdrop-blur-xl border-b border-slate-200 shadow-xl py-6 px-6 flex flex-col gap-2"
        >
          {NAV_LINKS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <a
                key={item.id}
                href={`/#${item.id}`}
                onClick={(e) => handleSectionClick(e, item.id)}
                aria-current={isActive ? 'location' : undefined}
                className={cn(
                  'py-2.5 px-3 rounded-xl font-bold border-b border-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600',
                  isActive
                    ? 'text-teal-700 bg-teal-50'
                    : 'text-slate-800 hover:text-teal-700 hover:bg-teal-50/70'
                )}
              >
                {item.label}
              </a>
            );
          })}
          <div className="flex flex-col gap-3 pt-4">
            <Link to="/login" onClick={() => setMobileMenuOpen(false)}>
              <Button
                variant="outline"
                className="w-full justify-center rounded-xl bg-white border-slate-200 font-bold text-slate-700 shadow-sm"
              >
                Login
              </Button>
            </Link>
            <Link to="/login" onClick={() => setMobileMenuOpen(false)}>
              <Button className="w-full justify-center rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold shadow-md shadow-teal-600/20">
                Get Started
              </Button>
            </Link>
          </div>
        </div>
      )}
    </nav>
  );
}
