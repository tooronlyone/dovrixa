'use client';
import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, ShieldCheck } from 'lucide-react';

export default function BrandFooter() {
  const pathname = usePathname();
  const footerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (pathname === '/login' || pathname.startsWith('/chat')) {
      document.documentElement.style.setProperty('--update-height', '0px');
      return;
    }
    const updateHeight = () => {
      if (footerRef.current) {
        document.documentElement.style.setProperty(
          '--update-height',
          `${footerRef.current.offsetHeight || 38}px`
        );
      }
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    if (footerRef.current) observer.observe(footerRef.current);
    window.addEventListener('resize', updateHeight);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateHeight);
    };
  }, [pathname]);

  if (pathname === '/login' || pathname.startsWith('/chat')) {
    return null;
  }

  return (
    <footer ref={footerRef} className="brand-footer" aria-label="Dovrixa platform footer">
      <div className="brand-footer-inner">
        <div className="brand-footer-left">
          <a href="https://d-hag.com" target="_blank" rel="noopener noreferrer" className="brand-logo-link" aria-label="Visit D-HAG">
            <Image src="/brand/dovrixa-logo.svg" alt="Dovrixa" width={116} height={35} unoptimized />
          </a>
          <span className="brand-tagline">Built by <strong>D-HAG</strong></span>
          <Link href="/terms" className="mobile-footer-terms">Terms</Link>
        </div>

        <div className="brand-footer-center">
          <span className="secure-badge">
            <ShieldCheck size={14} />
            Private workspace
          </span>
          <span className="footer-dot" aria-hidden="true" />
          <Link href="/terms" className="footer-terms-link">
            Terms
          </Link>
          <span className="footer-dot" aria-hidden="true" />
          <Link href="/privacy" className="footer-terms-link">
            Privacy
          </Link>
          <span className="footer-dot" aria-hidden="true" />
          <span className="footer-copy">© {new Date().getFullYear()} Dovrixa</span>
        </div>

        <div className="brand-footer-right">
          <nav className="social-links" aria-label="Dovrixa social links">
            <a href="https://wa.me/923347893449" target="_blank" rel="noopener noreferrer" className="social-btn whatsapp" title="WhatsApp" aria-label="Open WhatsApp">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20.5 11.6a8.5 8.5 0 0 1-12.6 7.5L3.5 20.5l1.4-4.3a8.5 8.5 0 1 1 15.6-4.6Z" />
                <path d="M8.3 7.9c.2-.4.4-.4.7-.4h.4c.2 0 .4.1.5.4l.8 1.9c.1.3 0 .5-.2.7l-.6.7c-.2.2-.1.4 0 .6.6 1.1 1.5 2 2.6 2.6.2.1.4.2.6 0l.8-1c.2-.2.4-.3.7-.2l1.9.9c.3.1.4.3.4.5 0 .4-.2 1.3-.8 1.8-.6.5-1.4.7-2.3.4-1-.3-2.7-1-4.3-2.5-1.3-1.2-2.2-2.7-2.5-3.7-.3-1-.1-2 .3-2.7Z" />
              </svg>
            </a>
            <a href="https://www.facebook.com/profile.php?id=1465839036609436" target="_blank" rel="noopener noreferrer" className="social-btn facebook" title="Facebook" aria-label="Open Facebook">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
              </svg>
            </a>
            <a href="https://www.instagram.com/d_hag.official/" target="_blank" rel="noopener noreferrer" className="social-btn instagram" title="Instagram" aria-label="Open Instagram">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
              </svg>
            </a>
            <a href="https://www.linkedin.com/company/d-hag" target="_blank" rel="noopener noreferrer" className="social-btn linkedin" title="LinkedIn" aria-label="Open LinkedIn">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"/>
              </svg>
            </a>
          </nav>
            <a href="https://tools.d-hag.com" target="_blank" rel="noopener noreferrer" className="footer-tools" aria-label="Open D-HAG tools">
              Explore tools <ArrowUpRight size={14} />
            </a>
        </div>
      </div>
    </footer>
  );
}
