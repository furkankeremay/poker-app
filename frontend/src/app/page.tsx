'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

const NAV_LINKS = [
  'Poker', 'Masalar', 'Bonuslar', 'Destek',
  'Giriş', 'İletişim', 'Çekim', 'Yatırım', 'SSS', 'Üyelik',
];

export default function HomePage() {
  const { user, logout } = useAuthStore();
  const [mounted, setMounted] = useState(false);
  const [activePlayerCount, setActivePlayerCount] = useState<number | null>(null);

  useEffect(() => { setMounted(true); }, []);

  // Fetch active player count once auth is available
  useEffect(() => {
    if (!mounted || !user) return;
    api.get<Array<{ playerCount: number }>>('/rooms')
      .then(({ data }) => {
        const total = data.reduce((sum, r) => sum + r.playerCount, 0);
        setActivePlayerCount(total);
      })
      .catch(() => {});
  }, [mounted, user]);

  const loggedIn = mounted && !!user;

  return (
    <div className="min-h-screen flex flex-col" style={{ background: '#070b18' }}>

      {/* ── Top navbar ─────────────────────────────────────────────────────── */}
      <header style={{ background: '#0a0f1e', borderBottom: '1px solid rgba(212,175,55,0.15)' }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">

          <Link href="/" className="flex items-center gap-2">
            <Image src="/logo-transparent.png" alt="91 Poker" width={120} height={120} priority />
            <span className="text-white font-extrabold text-xl tracking-tight">91 Poker</span>
          </Link>

          {loggedIn ? (
            <div className="flex items-center gap-3">
              <span className="text-lg leading-none">{user!.avatar}</span>
              <span className="text-slate-300 text-sm font-medium hidden sm:block">{user!.username}</span>
              <Link href="/lobby" className="btn-gold" style={{ padding: '9px 22px', fontSize: '13px' }}>
                Masalara Git
              </Link>
              <button onClick={() => logout()} className="text-slate-500 hover:text-slate-300 text-sm transition-colors">
                Çıkış
              </button>
            </div>
          ) : (
            <Link href="/login" className="btn-gold" style={{ padding: '10px 28px', fontSize: '14px' }}>
              Giriş Yap
            </Link>
          )}
        </div>

        <nav style={{ background: '#0d1528', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <ul className="flex items-center overflow-x-auto">
              {NAV_LINKS.map(label => {
                let href: string;
                if (label === 'Giriş') href = '/login';
                else if (label === 'Poker') href = '/register'; // unchanged for now
                else if (label === 'Masalar') href = loggedIn ? '/lobby' : '/login';
                else href = loggedIn ? '/lobby' : '/login'; // all others
                return (
                <li key={label}>
                  <Link
                    href={href}
                    className="block px-4 py-3 text-sm font-medium whitespace-nowrap text-slate-400 hover:text-[#D4AF37] transition-colors"
                  >
                    {label}
                  </Link>
                </li>
                );
              })}
            </ul>
          </div>
        </nav>
      </header>

      {/* ── Hero banner ─────────────────────────────────────────────────────── */}
      <section className="relative flex-1 overflow-hidden" style={{ minHeight: '520px' }}>

        <div className="absolute inset-0" style={{
          background: 'linear-gradient(135deg, #060c1a 0%, #0a1535 35%, #0f2060 65%, #07111e 100%)',
        }} />
        <div className="bokeh-orb bokeh-1" />
        <div className="bokeh-orb bokeh-2" />
        <div className="bokeh-orb bokeh-3" />

        {/* RIGHT: logo fills right 55% of hero, edge-to-edge vertically */}
        <div
          className="hidden lg:block absolute top-0 bottom-0 right-0"
          style={{ width: '55%', pointerEvents: 'none', overflow: 'hidden' }}
        >
          <div className="relative w-full h-full">
            <Image
              src="/logo-transparent.png"
              alt="91 Poker"
              fill
              className="logo-glow"
              priority
              style={{ objectFit: 'contain', objectPosition: 'center' }}
            />
          </div>
          <p
            className="absolute bottom-6 left-1/2 -translate-x-1/2 text-sm tracking-[0.3em] uppercase font-semibold whitespace-nowrap"
            style={{ color: '#64748b' }}
          >
            Online Poker Sitesi
          </p>
        </div>

        {/* LEFT: text + CTA */}
        <div
          className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 flex items-center"
          style={{ minHeight: '520px' }}
        >
          <div className="max-w-xl py-16">

            {/* Badge */}
            <div
              className="inline-flex items-center gap-2 mb-6 px-4 py-1.5 rounded-full text-xs font-semibold tracking-wider uppercase"
              style={{ background: 'rgba(212,175,55,0.12)', border: '1px solid rgba(212,175,55,0.3)', color: '#D4AF37' }}
            >
              <span>★</span>
              <span>BİLKENT POKERİN GURURU</span>
            </div>

            <h1 className="font-black leading-none mb-2 text-white" style={{ fontSize: 'clamp(2.4rem, 5vw, 3.8rem)' }}>
              TÜRKİYE&apos;NİN
            </h1>
            <h1
              className="font-black leading-none mb-6"
              style={{
                fontSize: 'clamp(2.6rem, 6vw, 4.2rem)',
                background: 'linear-gradient(90deg, #D4AF37 0%, #F5DC6A 50%, #D4AF37 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text',
              }}
            >
              EN İYİ POKER SİTESİ
            </h1>

            <p className="text-lg mb-8 leading-relaxed" style={{ color: '#94a3b8', maxWidth: '440px' }}>
              Texas Hold&apos;em masalarına katıl, turnuvalarda rekabet et, büyük pot&apos;ları kazan.
            </p>

            {/* CTA — auth-aware */}
            {loggedIn ? (
              <div className="flex flex-wrap items-center gap-4 mb-10">
                <div
                  className="flex items-center gap-3 px-4 py-2.5 rounded-xl"
                  style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}
                >
                  <span className="text-2xl">{user!.avatar}</span>
                  <div className="text-white font-bold text-sm">{user!.username}</div>
                </div>
                <Link href="/lobby" className="btn-gold">Masalara Git</Link>
              </div>
            ) : (
              <div className="flex flex-wrap gap-4 mb-10">
                <Link href="/register" className="btn-gold">Hemen Başla</Link>
                <Link href="/login" className="btn-royal">Giriş Yap</Link>
              </div>
            )}

            {/* Stats */}
            <div className="flex flex-wrap gap-6">
              <div>
                <div className="text-xl font-extrabold" style={{ color: '#D4AF37' }}>
                  {loggedIn ? `🪙 ${user!.chipBalance.toLocaleString()}` : '—'}
                </div>
                <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>Çipiniz</div>
              </div>
              <div>
                <div className="text-xl font-extrabold" style={{ color: '#D4AF37' }}>
                  {activePlayerCount !== null ? activePlayerCount : '—'}
                </div>
                <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>Aktif Oyuncu</div>
              </div>
              <div>
                <div className="text-xl font-extrabold" style={{ color: '#D4AF37' }}>7/24</div>
                <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>Canlı Oyun</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Features strip ─────────────────────────────────────────────────── */}
      <section style={{ background: '#0a0f1e', borderTop: '1px solid rgba(212,175,55,0.12)', borderBottom: '1px solid rgba(212,175,55,0.12)' }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 sm:grid-cols-3 gap-6">
          {[
            { icon: '♠', title: "Texas Hold'em",     desc: 'En popüler poker varyantı. 2–9 oyunculu masalar, her seviyeye uygun blindlar.' },
            { icon: '🏆', title: 'Turnuvalar',        desc: 'Düzenli turnuvalara katıl, sıralama tablosuna gir, ödülleri kap.' },
            { icon: '🎁', title: 'Hoş Geldin Bonusu', desc: 'Kayıt ol, 10.000 ücretsiz çip al. Günlük bonuslarla bakiyeni artır.' },
          ].map(f => (
            <div key={f.title} className="flex gap-4 p-5 rounded-xl"
              style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
              <div className="text-3xl shrink-0 mt-0.5">{f.icon}</div>
              <div>
                <div className="font-bold text-white mb-1">{f.title}</div>
                <div className="text-sm leading-relaxed" style={{ color: '#64748b' }}>{f.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── Footer ─────────────────────────────────────────────────────────── */}
      <footer className="py-6 text-center text-xs" style={{ background: '#070b18', color: '#334155' }}>
        © 2026 91 Poker · Yeni oyuncular başlangıçta 10.000 çip alır · Sadece eğlence amaçlıdır
      </footer>

    </div>
  );
}
