'use client';
import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { SupportApp } from '@/lib/native';
import { WEB_BUILD } from '@/lib/release';

export default function UpdateNotice() {
  const footer = useRef<HTMLElement>(null);
  const [webUpdate, setWebUpdate] = useState(false);
  const [apk, setApk] = useState<{ versionName: string; url: string } | null>(null);
  const [status, setStatus] = useState('');
  async function check(manual = false) {
    try {
      if (manual) setStatus('Checking…');
      const response = await fetch('/api/app-version', { cache: 'no-store' });
      if (!response.ok) throw new Error();
      const release = await response.json();
      const changed = release.webBuild !== WEB_BUILD;
      setWebUpdate(changed);
      let newer = false;
      if (Capacitor.isNativePlatform()) {
        const installed = await SupportApp.version().catch(() => ({ versionCode: 0 }));
        const url = new URL(release.android.url);
        if (url.origin !== 'https://downloads.d-hag.com' || !/^\/chatbox\/dhag-support-chat-v[\d.]+\.apk$/.test(url.pathname) || url.search || url.hash) throw new Error();
        newer = Number.isInteger(release.android.versionCode) && release.android.versionCode > installed.versionCode;
        setApk(newer ? release.android : null);
      }
      if (manual) setStatus(changed || newer ? 'Update available' : 'You are up to date');
    } catch { if (manual) setStatus('Update check failed. Please try again.'); }
  }
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--update-height', `${footer.current?.offsetHeight || 34}px`);
    });
    if (footer.current) observer.observe(footer.current);
    const initial = setTimeout(() => void check(), 0);
    const visible = () => { if (!document.hidden) void check(); };
    document.addEventListener('visibilitychange', visible);
    const timer = setInterval(visible, 60000);
    return () => { clearTimeout(initial); observer.disconnect(); clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, []);
  async function download() {
    if (!apk) return;
    try { await SupportApp.openUpdate({ url: apk.url }); }
    catch { window.location.href = apk.url; }
  }
  return <aside ref={footer} className="update-notice" aria-label="App updates">
    {webUpdate && <button type="button" onClick={() => { if (window.confirm('Load the latest version? Send any unsent message first.')) window.location.reload(); }}>New version available — refresh</button>}
    {apk && <button type="button" onClick={download}>Download app update {apk.versionName}</button>}
    <button type="button" onClick={() => void check(true)}>Check for updates</button>
    <span role="status">{status}</span>
  </aside>;
}
