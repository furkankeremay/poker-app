'use client';

import { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';

interface PublicStats {
  activePlayers: number;
  handsToday: number;
  totalUsers: number;
  totalHands: number;
}

function useCountUp(target: number, duration = 1200) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (target === 0) return;
    let start: number | null = null;
    const step = (ts: number) => {
      if (!start) start = ts;
      const progress = Math.min((ts - start) / duration, 1);
      setValue(Math.floor(progress * target));
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, [target, duration]);
  return value;
}

function StatTicker({ stats }: { stats: PublicStats }) {
  const players = useCountUp(stats.activePlayers);
  const hands = useCountUp(stats.handsToday);
  const total = useCountUp(stats.totalHands);

  return (
    <div
      className="py-3 text-sm font-semibold overflow-hidden"
      style={{ background: 'rgba(212,175,55,0.08)', borderBottom: '1px solid rgba(212,175,55,0.15)', color: '#D4AF37' }}
    >
      <div className="flex items-center justify-center gap-2 flex-wrap px-4">
        <span>🟢 {players} oyuncu aktif</span>
        <span className="text-yellow-900 font-normal">·</span>
        <span>🃏 {hands.toLocaleString()} el oynandı bugün</span>
        <span className="text-yellow-900 font-normal">·</span>
        <span>📊 {total.toLocaleString()} toplam el</span>
        <span className="text-yellow-900 font-normal">·</span>
        <span>7/24 Canlı</span>
      </div>
    </div>
  );
}

const FEATURES = [
  {
    icon: '⚡',
    title: 'Gerçek Zamanlı Multiplayer',
    desc: 'WebSocket tabanlı anlık oyun deneyimi. Lagless, smooth, hızlı.',
    color: 'from-blue-900/30 to-blue-950/10 border-blue-800/30',
  },
  {
    icon: '🏆',
    title: 'Turnuvalar',
    desc: 'Artan blindlar, ödül yapıları, rebuy seçeneği. Büyük turnuvalara katıl.',
    color: 'from-amber-900/30 to-amber-950/10 border-amber-800/30',
  },
  {
    icon: '🎰',
    title: 'Spin & Go',
    desc: '3 kişilik hyper-turbo. 2x–100x çarpan sürpriziyle kazanan her şeyi alır.',
    color: 'from-rose-900/30 to-rose-950/10 border-rose-800/30',
  },
  {
    icon: '🎮',
    title: 'Casino Oyunları',
    desc: 'Hi-Lo, Blackjack, Rulet. Poker aralarında eğlence.',
    color: 'from-green-900/30 to-green-950/10 border-green-800/30',
  },
];

const HOW_TO = [
  { step: '01', icon: '📝', title: 'Kayıt Ol', desc: '10.000 ücretsiz başlangıç çipiyle hesap aç.' },
  { step: '02', icon: '🪑', title: 'Masaya Otur', desc: 'Seviyene uygun masayı seç, yerine otur.' },
  { step: '03', icon: '💰', title: 'Kazan', desc: 'Rakiplerini oku, blöf yap, potu kazan.' },
];

const GLOBAL_STATS = [
  { value: '10.000+', label: 'El Oynandı' },
  { value: '500+',    label: 'Kayıtlı Oyuncu' },
  { value: '7/24',    label: 'Aktif Masalar' },
  { value: '2×–100×', label: 'Spin & Go Çarpanı' },
];

const FOOTER_LINKS = [
  { label: 'Poker', href: '/poker' },
  { label: 'Masalar', href: '/lobby' },
  { label: 'Oyunlar', href: '/games' },
  { label: 'Turnuvalar', href: '/lobby' },
  { label: 'Spin & Go', href: '/lobby' },
  { label: 'Profil', href: '/profile' },
];

export default function HomePage() {
  const { user, logout } = useAuthStore();
  const [mounted, setMounted] = useState(false);
  const [stats, setStats] = useState<PublicStats | null>(null);
  const statsRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    api.get<PublicStats>('/stats/public').then(({ data }) => setStats(data)).catch(() => {});
  }, []);

  const loggedIn = mounted && !!user;

  return (
    <div className="min-h-screen flex flex-col" style={{ background: '#070b18' }}>

      {/* ── Navbar ──────────────────────────────────────────────────────────── */}
      <header style={{ background: '#0a0f1e', borderBottom: '1px solid rgba(212,175,55,0.15)' }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <Image src="/logo-transparent.png" alt="91 Poker" width={100} height={100} priority />
            <span className="text-white font-extrabold text-xl tracking-tight">91 Poker</span>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {[['Poker', '/poker'], ['Masalar', loggedIn ? '/lobby' : '/login'], ['Oyunlar', loggedIn ? '/games' : '/login'], ['Turnuvalar', loggedIn ? '/lobby' : '/login']].map(([label, href]) => (
              <Link key={label} href={href}
                className="px-3 py-2 text-sm text-slate-400 hover:text-yellow-400 transition-colors rounded-lg">
                {label}
              </Link>
            ))}
          </nav>

          {loggedIn ? (
            <div className="flex items-center gap-3">
              <span className="text-lg leading-none">{user!.avatar}</span>
              <span className="text-slate-300 text-sm hidden sm:block">{user!.username}</span>
              <Link href="/lobby" className="btn-gold" style={{ padding: '8px 20px', fontSize: '13px' }}>
                Masalara Git
              </Link>
              <button onClick={() => logout()} className="text-slate-500 hover:text-slate-300 text-sm transition-colors">Çıkış</button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Link href="/login" className="btn-royal" style={{ padding: '8px 18px', fontSize: '13px' }}>Giriş</Link>
              <Link href="/register" className="btn-gold" style={{ padding: '8px 18px', fontSize: '13px' }}>Kayıt Ol</Link>
            </div>
          )}
        </div>
      </header>

      {/* ── Live Stats Ticker ────────────────────────────────────────────────── */}
      {stats && <StatTicker stats={stats} />}

      {/* ── Hero ────────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden" style={{ minHeight: '540px' }}>
        <div className="absolute inset-0" style={{
          background: 'linear-gradient(135deg, #060c1a 0%, #0a1535 35%, #0f2060 65%, #07111e 100%)',
        }} />
        <div className="bokeh-orb bokeh-1" />
        <div className="bokeh-orb bokeh-2" />
        <div className="bokeh-orb bokeh-3" />

        <div className="hidden lg:block absolute top-0 bottom-0 right-0" style={{ width: '50%', pointerEvents: 'none' }}>
          <div className="relative w-full h-full">
            <Image src="/logo-transparent.png" alt="91 Poker" fill className="logo-glow" priority
              style={{ objectFit: 'contain', objectPosition: 'center' }} />
          </div>
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 flex items-center" style={{ minHeight: '540px' }}>
          <div className="max-w-xl py-16">
            <div className="inline-flex items-center gap-2 mb-6 px-4 py-1.5 rounded-full text-xs font-semibold tracking-wider uppercase"
              style={{ background: 'rgba(212,175,55,0.12)', border: '1px solid rgba(212,175,55,0.3)', color: '#D4AF37' }}>
              <span>★</span><span>BİLKENT POKERİN GURURU</span>
            </div>

            <h1 className="font-black leading-none mb-2 text-white" style={{ fontSize: 'clamp(2.2rem, 5vw, 3.6rem)' }}>
              TÜRKİYE&apos;NİN
            </h1>
            <h1 className="font-black leading-none mb-6" style={{
              fontSize: 'clamp(2.4rem, 6vw, 4rem)',
              background: 'linear-gradient(90deg, #D4AF37 0%, #F5DC6A 50%, #D4AF37 100%)',
              WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text',
            }}>
              EN İYİ POKER SİTESİ
            </h1>

            <p className="text-lg mb-8 leading-relaxed" style={{ color: '#94a3b8', maxWidth: '440px' }}>
              Texas Hold&apos;em masalarına katıl, turnuvalarda rekabet et, Spin &amp; Go heyecanını yaşa.
            </p>

            {loggedIn ? (
              <div className="flex flex-wrap items-center gap-4 mb-10">
                <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl"
                  style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}>
                  <span className="text-2xl">{user!.avatar}</span>
                  <div>
                    <div className="text-white font-bold text-sm">{user!.username}</div>
                    <div className="text-xs" style={{ color: '#D4AF37' }}>🪙 {user!.chipBalance.toLocaleString()}</div>
                  </div>
                </div>
                <Link href="/lobby" className="btn-gold">Masalara Git</Link>
              </div>
            ) : (
              <div className="flex flex-wrap gap-4 mb-10">
                <Link href="/register" className="btn-gold">Hemen Başla — Ücretsiz</Link>
                <Link href="/login" className="btn-royal">Giriş Yap</Link>
              </div>
            )}

            <div className="flex flex-wrap gap-6">
              {stats ? (
                <>
                  <div>
                    <div className="text-xl font-extrabold" style={{ color: '#D4AF37' }}>{stats.activePlayers}</div>
                    <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>Aktif Oyuncu</div>
                  </div>
                  <div>
                    <div className="text-xl font-extrabold" style={{ color: '#D4AF37' }}>{stats.handsToday.toLocaleString()}</div>
                    <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>El Bugün</div>
                  </div>
                </>
              ) : null}
              <div>
                <div className="text-xl font-extrabold" style={{ color: '#D4AF37' }}>7/24</div>
                <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>Canlı Oyun</div>
              </div>
              {loggedIn && (
                <div>
                  <div className="text-xl font-extrabold" style={{ color: '#D4AF37' }}>🪙 {user!.chipBalance.toLocaleString()}</div>
                  <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>Çipiniz</div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── Global Stats Bar ─────────────────────────────────────────────────── */}
      <div ref={statsRef} style={{ background: '#0a0f1e', borderTop: '1px solid rgba(212,175,55,0.12)', borderBottom: '1px solid rgba(212,175,55,0.12)' }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
          {GLOBAL_STATS.map(s => (
            <div key={s.label}>
              <div className="text-2xl font-black" style={{ color: '#D4AF37' }}>{s.value}</div>
              <div className="text-xs mt-1" style={{ color: '#64748b' }}>{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Features Grid ───────────────────────────────────────────────────── */}
      <section className="py-16 px-4 sm:px-6" style={{ background: '#070b18' }}>
        <div className="max-w-7xl mx-auto">
          <h2 className="text-center font-black text-white text-2xl sm:text-3xl mb-2">Neden 91 Poker?</h2>
          <p className="text-center text-sm mb-10" style={{ color: '#64748b' }}>Tek platformda tüm poker deneyimi</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {FEATURES.map(f => (
              <div key={f.title}
                className={`bg-linear-to-br ${f.color} border rounded-2xl p-6 hover:scale-[1.02] transition-transform duration-200`}>
                <div className="text-4xl mb-4">{f.icon}</div>
                <h3 className="font-bold text-white text-base mb-2">{f.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: '#94a3b8' }}>{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── How to Play ─────────────────────────────────────────────────────── */}
      <section style={{ background: '#0a0f1e', borderTop: '1px solid rgba(255,255,255,0.05)' }} className="py-16 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-center font-black text-white text-2xl sm:text-3xl mb-2">Nasıl Oynanır?</h2>
          <p className="text-center text-sm mb-12" style={{ color: '#64748b' }}>3 adımda poker masasında yerini al</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 relative">
            {/* Connector line (desktop) */}
            <div className="hidden sm:block absolute top-10 left-[17%] right-[17%] h-0.5"
              style={{ background: 'linear-gradient(90deg, rgba(212,175,55,0.2), rgba(212,175,55,0.5), rgba(212,175,55,0.2))' }} />
            {HOW_TO.map((s, i) => (
              <div key={s.step} className="flex flex-col items-center text-center gap-3 relative">
                <div className="relative">
                  <div className="w-20 h-20 rounded-full flex items-center justify-center text-4xl z-10 relative"
                    style={{ background: 'linear-gradient(135deg, rgba(212,175,55,0.15), rgba(212,175,55,0.05))', border: '2px solid rgba(212,175,55,0.3)' }}>
                    {s.icon}
                  </div>
                  <div className="absolute -top-2 -right-2 w-7 h-7 rounded-full flex items-center justify-center text-xs font-black"
                    style={{ background: '#D4AF37', color: '#000' }}>
                    {i + 1}
                  </div>
                </div>
                <h3 className="font-bold text-white text-base">{s.title}</h3>
                <p className="text-sm" style={{ color: '#64748b' }}>{s.desc}</p>
              </div>
            ))}
          </div>

          <div className="text-center mt-12">
            {loggedIn ? (
              <Link href="/lobby" className="btn-gold" style={{ padding: '14px 36px', fontSize: '16px' }}>
                Masalara Git
              </Link>
            ) : (
              <Link href="/register" className="btn-gold" style={{ padding: '14px 36px', fontSize: '16px' }}>
                Hemen Başla — Ücretsiz
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* ── Testimonial / Social Proof Banner ───────────────────────────────── */}
      <section style={{ background: 'linear-gradient(135deg, #0d1528, #0a1535)', borderTop: '1px solid rgba(212,175,55,0.12)' }}
        className="py-12 px-4 sm:px-6">
        <div className="max-w-4xl mx-auto text-center">
          <div className="flex flex-wrap justify-center gap-3 mb-8">
            {['🏆 Gerçek Zamanlı', '🔒 Güvenli', '🎰 Adil Oyun', '📱 Mobil Uyumlu', '⚡ Anlık Sonuç'].map(tag => (
              <span key={tag} className="text-xs font-semibold px-3 py-1.5 rounded-full"
                style={{ background: 'rgba(212,175,55,0.1)', border: '1px solid rgba(212,175,55,0.25)', color: '#D4AF37' }}>
                {tag}
              </span>
            ))}
          </div>
          <p className="text-lg font-medium mb-2" style={{ color: '#94a3b8' }}>
            Bilkent Üniversitesi&apos;nin poker topluluğu burada.
          </p>
          <p className="text-sm" style={{ color: '#475569' }}>
            {stats ? `${stats.totalUsers} kayıtlı oyuncu · ${stats.totalHands.toLocaleString()} el oynandı` : '500+ oyuncu · 10.000+ el oynandı'}
          </p>
        </div>
      </section>

      {/* ── Footer ───────────────────────────────────────────────────────────── */}
      <footer style={{ background: '#070b18', borderTop: '1px solid rgba(255,255,255,0.05)' }} className="pt-10 pb-6 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 mb-8">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Image src="/logo-transparent.png" alt="91 Poker" width={32} height={32} />
                <span className="text-white font-bold">91 Poker</span>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: '#475569' }}>
                Türkiye&apos;nin en iyi online poker platformu. Sadece eğlence amaçlıdır.
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: '#64748b' }}>Oyunlar</p>
              <ul className="space-y-2">
                {FOOTER_LINKS.slice(0, 3).map(l => (
                  <li key={l.label}>
                    <Link href={l.href} className="text-sm transition-colors hover:text-yellow-400" style={{ color: '#475569' }}>{l.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: '#64748b' }}>Platform</p>
              <ul className="space-y-2">
                {FOOTER_LINKS.slice(3).map(l => (
                  <li key={l.label}>
                    <Link href={l.href} className="text-sm transition-colors hover:text-yellow-400" style={{ color: '#475569' }}>{l.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="border-t pt-6 flex flex-col sm:flex-row items-center justify-between gap-2"
            style={{ borderColor: 'rgba(255,255,255,0.05)', color: '#334155' }}>
            <p className="text-xs">© 2026 91 Poker · Yeni oyuncular 10.000 çip ile başlar</p>
            <p className="text-xs">Sadece eğlence amaçlıdır · Gerçek para içermez</p>
          </div>
        </div>
      </footer>

    </div>
  );
}
