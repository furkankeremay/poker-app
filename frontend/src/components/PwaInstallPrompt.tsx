'use client';

import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const dismissed = sessionStorage.getItem('pwa-prompt-dismissed');
    if (dismissed) return;

    function handler(e: Event) {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    }
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (!visible || !deferredPrompt) return null;

  async function install() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') sessionStorage.setItem('pwa-prompt-dismissed', '1');
    setVisible(false);
    setDeferredPrompt(null);
  }

  function dismiss() {
    sessionStorage.setItem('pwa-prompt-dismissed', '1');
    setVisible(false);
  }

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9999] w-[calc(100vw-32px)] max-w-sm bg-[#0d1a10] border border-[#1a3320] rounded-2xl shadow-2xl p-4 flex items-center gap-3">
      <span className="text-3xl leading-none shrink-0">🃏</span>
      <div className="flex-1 min-w-0">
        <p className="text-white font-semibold text-sm">Ana Ekrana Ekle</p>
        <p className="text-slate-400 text-xs">91 Poker&apos;ı ana ekrana ekleyerek hızlıca aç</p>
      </div>
      <div className="flex flex-col gap-1.5 shrink-0">
        <button
          onClick={install}
          className="bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors"
        >
          Ekle
        </button>
        <button
          onClick={dismiss}
          className="text-slate-500 hover:text-slate-300 text-xs transition-colors text-center"
        >
          Hayır
        </button>
      </div>
    </div>
  );
}
