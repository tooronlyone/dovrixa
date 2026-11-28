'use client';
import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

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
    <footer ref={footerRef} className="brand-footer" aria-label="D-HAG & Orvexa Platform Footer">
      <div className="brand-footer-inner">
        {/* Left: Brand Identity */}
        <div className="brand-footer-left">
          <a href="https://d-hag.com" target="_blank" rel="noopener noreferrer" className="brand-logo-link">
            <span className="brand-pill">D-HAG</span>
            <span className="brand-sep">×</span>
            <span className="brand-product">Orvexa</span>
          </a>
          <span className="brand-tagline">Digital Human Harmony AI Grid</span>
        </div>

        {/* Center: Live Trust / Micro-status */}
        <div className="brand-footer-center">
          <span className="secure-badge">
            <span className="pulse-dot"></span>
            End-to-End Encrypted MCP Workspace
          </span>
        </div>

        {/* Right: Connected Social Networks */}
        <div className="brand-footer-right">
          <span className="social-label">Connect:</span>
          <div className="social-links">
            {/* WhatsApp */}
            <a
              href="https://wa.me/923347893449"
              target="_blank"
              rel="noopener noreferrer"
              className="social-btn whatsapp"
              title="WhatsApp: +92 334 7893449"
              aria-label="WhatsApp"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.711 2.598 2.669-.699c.969.586 1.761.948 2.791.948 3.182 0 5.768-2.587 5.769-5.766.001-3.182-2.585-5.768-5.77-5.768zm0 10.372c-.895 0-1.734-.233-2.457-.663l-.176-.104-1.579.414.421-1.54-.115-.184c-.473-.755-.73-1.635-.729-2.529.001-2.539 2.066-4.604 4.606-4.604 2.539 0 4.605 2.065 4.606 4.604-.001 2.54-2.067 4.606-4.607 4.606zm2.525-3.447c-.138-.07-.818-.404-.945-.45-.127-.046-.22-.07-.312.07-.093.138-.358.45-.44.542-.08.093-.162.105-.3.035-.139-.07-.585-.216-1.114-.688-.412-.368-.69-.822-.771-.961-.081-.139-.009-.214.061-.283.062-.062.139-.162.208-.243.07-.081.093-.139.139-.232.047-.093.023-.174-.012-.243-.035-.07-.312-.753-.428-1.031-.113-.27-.228-.233-.313-.238l-.267-.005c-.093 0-.243.035-.37.174-.127.139-.486.475-.486 1.158 0 .684.498 1.344.568 1.437.07.093.98 1.496 2.374 2.098.332.143.591.229.793.293.333.106.637.091.877.055.267-.04.818-.335.934-.658.116-.324.116-.601.081-.658-.035-.058-.127-.093-.265-.163z"/>
              </svg>
              <span>WhatsApp</span>
            </a>

            {/* Facebook */}
            <a
              href="https://www.facebook.com/profile.php?id=1465839036609436"
              target="_blank"
              rel="noopener noreferrer"
              className="social-btn facebook"
              title="Facebook: D-HAG official"
              aria-label="Facebook"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
              </svg>
              <span>Facebook</span>
            </a>

            {/* Instagram */}
            <a
              href="https://www.instagram.com/d_hag_official/"
              target="_blank"
              rel="noopener noreferrer"
              className="social-btn instagram"
              title="Instagram: @d_hag_official"
              aria-label="Instagram"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
              </svg>
              <span>Instagram</span>
            </a>

            {/* LinkedIn */}
            <a
              href="https://www.linkedin.com/company/d-hag"
              target="_blank"
              rel="noopener noreferrer"
              className="social-btn linkedin"
              title="LinkedIn: Digital Human Harmony AI Grid"
              aria-label="LinkedIn"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"/>
              </svg>
              <span>LinkedIn</span>
            </a>

            {/* D-HAG Suite */}
            <a
              href="https://tools.d-hag.com"
              target="_blank"
              rel="noopener noreferrer"
              className="social-btn suite"
              title="D-HAG Tools Suite"
              aria-label="D-HAG Tools"
            >
              <span>⚡ Free Tools</span>
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
