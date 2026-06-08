import Image from 'next/image';
import Link from 'next/link';

const NAV_LINKS = [
  'Poker', 'Masalar', 'Bonuslar', 'Destek',
  'Giriş', 'İletişim', 'Çekim', 'Yatırım', 'SSS', 'Üyelik',
];

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col" style={{ background: '#070b18' }}>

      {/* ── Top navbar ────────────────────────────────────────────────────────── */}
      <header style={{ background: '#0a0f1e', borderBottom: '1px solid rgba(212,175,55,0.15)' }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">

          {/* Logo + brand */}
          <Link href="/" className="flex items-center gap-2.5">
            <Image src="/logo.png" alt="91 Poker" width={38} height={38} className="rounded" />
            <span className="text-white font-extrabold text-xl tracking-tight" style={{ letterSpacing: '-0.01em' }}>
              91 Poker
            </span>
          </Link>

          {/* Giriş Yap button */}
          <Link href="/login" className="btn-gold" style={{ padding: '10px 28px', fontSize: '14px' }}>
            Giriş Yap
          </Link>
        </div>

        {/* ── Nav menu ──────────────────────────────────────────────────────── */}
        <nav style={{ background: '#0d1528', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <ul className="flex items-center gap-0 overflow-x-auto scrollbar-hide">
              {NAV_LINKS.map(label => (
                <li key={label}>
                  <Link
                    href={label === 'Giriş' ? '/login' : label === 'Masalar' ? '/lobby' : '/register'}
                    className="block px-4 py-3 text-sm font-medium whitespace-nowrap transition-colors"
                    style={{ color: '#94a3b8' }}
                    onMouseEnter={e => ((e.target as HTMLElement).style.color = '#D4AF37')}
                    onMouseLeave={e => ((e.target as HTMLElement).style.color = '#94a3b8')}
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </nav>
      </header>

      {/* ── Hero banner ───────────────────────────────────────────────────────── */}
      <section className="relative flex-1 overflow-hidden" style={{ minHeight: '520px' }}>

        {/* Background gradient */}
        <div
          className="absolute inset-0"
          style={{
            background: 'linear-gradient(135deg, #060c1a 0%, #0a1535 35%, #0f2060 65%, #07111e 100%)',
          }}
        />

        {/* Bokeh orbs */}
        <div className="bokeh-orb bokeh-1" />
        <div className="bokeh-orb bokeh-2" />
        <div className="bokeh-orb bokeh-3" />

        {/* Right-side decorative glow */}
        <div
          className="absolute right-0 top-0 bottom-0 w-1/2 pointer-events-none"
          style={{
            background: 'radial-gradient(ellipse 80% 100% at 80% 50%, rgba(30,58,138,0.45) 0%, transparent 70%)',
          }}
        />
        <div
          className="absolute right-8 top-1/2 -translate-y-1/2 pointer-events-none hidden lg:block"
          style={{
            width: 380,
            height: 380,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(59,130,246,0.18) 0%, rgba(212,175,55,0.08) 50%, transparent 70%)',
            filter: 'blur(40px)',
          }}
        />

        {/* Content */}
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 h-full flex items-center" style={{ minHeight: '520px' }}>
          <div className="max-w-2xl py-16">

            {/* Badge */}
            <div
              className="inline-flex items-center gap-2 mb-6 px-4 py-1.5 rounded-full text-xs font-semibold tracking-wider uppercase"
              style={{ background: 'rgba(212,175,55,0.12)', border: '1px solid rgba(212,175,55,0.3)', color: '#D4AF37' }}
            >
              <span>★</span>
              <span>Türkiye&apos;nin #1 Online Poker Platformu</span>
            </div>

            {/* Main heading */}
            <h1 className="font-black leading-none mb-2" style={{ fontSize: 'clamp(2.4rem, 6vw, 4rem)', color: '#ffffff' }}>
              TÜRKİYE&apos;NİN
            </h1>
            <h1
              className="font-black leading-none mb-6"
              style={{
                fontSize: 'clamp(2.6rem, 7vw, 4.5rem)',
                background: 'linear-gradient(90deg, #D4AF37 0%, #F5DC6A 50%, #D4AF37 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text',
              }}
            >
              EN İYİ POKER SİTESİ
            </h1>

            <p className="text-lg mb-8 leading-relaxed" style={{ color: '#94a3b8', maxWidth: '480px' }}>
              Texas Hold&apos;em masalarına katıl, turnuvalarda rekabet et, büyük pot&apos;ları kazan.
              Gerçek çipler, gerçek heyecan.
            </p>

            {/* CTA buttons */}
            <div className="flex flex-wrap gap-4 mb-10">
              <Link href="/register" className="btn-gold">
                Hemen Başla
              </Link>
              <Link href="/login" className="btn-royal">
                Giriş Yap
              </Link>
            </div>

            {/* Stats bar */}
            <div className="flex flex-wrap gap-6">
              {[
                { value: '10.000', label: 'Başlangıç Çipi' },
                { value: '9 Kişilik', label: 'Masalar' },
                { value: '7/24', label: 'Canlı Oyun' },
              ].map(s => (
                <div key={s.label}>
                  <div className="text-xl font-extrabold" style={{ color: '#D4AF37' }}>{s.value}</div>
                  <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>{s.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Features strip ────────────────────────────────────────────────────── */}
      <section style={{ background: '#0a0f1e', borderTop: '1px solid rgba(212,175,55,0.12)', borderBottom: '1px solid rgba(212,175,55,0.12)' }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 sm:grid-cols-3 gap-6">
          {[
            { icon: '♠', title: 'Texas Hold\'em', desc: 'En popüler poker varyantı. 2–9 oyunculu masalar, her seviyeye uygun blindlar.' },
            { icon: '🏆', title: 'Turnuvalar', desc: 'Düzenli turnuvalara katıl, sıralama tablosuna gir, ödülleri kap.' },
            { icon: '🎁', title: 'Hoş Geldin Bonusu', desc: 'Kayıt ol, 10.000 ücretsiz çip al. Günlük bonuslarla bakiyeni artır.' },
          ].map(f => (
            <div
              key={f.title}
              className="flex gap-4 p-5 rounded-xl"
              style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}
            >
              <div className="text-3xl shrink-0 mt-0.5">{f.icon}</div>
              <div>
                <div className="font-bold text-white mb-1">{f.title}</div>
                <div className="text-sm leading-relaxed" style={{ color: '#64748b' }}>{f.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── Footer ────────────────────────────────────────────────────────────── */}
      <footer className="py-6 text-center text-xs" style={{ background: '#070b18', color: '#334155' }}>
        © 2026 91 Poker · Yeni oyuncular başlangıçta 10.000 çip alır · Sadece eğlence amaçlıdır
      </footer>

    </div>
  );
}
