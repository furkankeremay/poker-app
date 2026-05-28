import Image from 'next/image';
import Link from 'next/link';

export default function HomePage() {
  return (
    <div className="relative min-h-screen landing-bg flex flex-col items-center justify-center overflow-hidden">

      {/* Bokeh orbs */}
      <div className="bokeh-orb bokeh-1" />
      <div className="bokeh-orb bokeh-2" />
      <div className="bokeh-orb bokeh-3" />

      {/* Hero content */}
      <div className="relative z-10 flex flex-col items-center text-center px-6 max-w-xl mx-auto">

        <Image
          src="/logo.png"
          alt="91 Poker"
          width={160}
          height={160}
          priority
          className="logo-glow mb-6"
        />

        <div className="gold-divider mx-auto mb-6 fade-up-1" />

        <h1
          className="text-5xl sm:text-6xl font-extrabold tracking-tight text-white fade-up-1"
          style={{ textShadow: '0 2px 32px rgba(59,130,246,0.4)' }}
        >
          91 Poker
        </h1>

        <p className="mt-3 text-slate-400 text-base sm:text-lg fade-up-2">
          Çok oyunculu Texas Hold&apos;em — gerçek çipler, gerçek heyecan
        </p>

        <div className="mt-8 flex flex-col sm:flex-row items-center gap-4 fade-up-3">
          <Link href="/register" className="btn-gold">
            Hemen Başla
          </Link>
          <Link href="/login" className="btn-royal">
            Giriş Yap
          </Link>
        </div>

        <div className="gold-divider mx-auto mt-10 fade-up-3" />
        <p className="mt-4 text-slate-600 text-xs fade-up-3">
          Yeni oyuncular başlangıçta 10.000 çip alır
        </p>

      </div>
    </div>
  );
}
