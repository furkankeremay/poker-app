'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';

export default function GamesPage() {
  const router = useRouter();
  const { user, token, logout } = useAuthStore();
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    if (mounted && !token) router.replace('/login');
  }, [mounted, token, router]);

  if (!mounted || !user) return null;

  return (
    <div className="min-h-screen bg-[#060d08] flex flex-col overflow-hidden">

      {/* Navbar — matches lobby header */}
      <header className="bg-[#0d1a10] border-b border-[#1a3320] px-4 sm:px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href="/lobby" className="flex items-center gap-2 hover:opacity-80 transition-opacity">
            <Image src="/logo-transparent.png" alt="91 Poker" width={40} height={40} />
            <span className="text-white font-bold text-lg">91 Poker</span>
          </Link>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-1.5">
            <span className="text-yellow-500 text-sm">🪙</span>
            <span className="text-yellow-400 font-semibold text-sm">
              {user.chipBalance.toLocaleString()}
            </span>
          </div>
          <span className="text-xl leading-none">{user.avatar}</span>
          <span className="text-slate-400 text-sm hidden sm:block">{user.username}</span>
          <button
            onClick={() => { logout(); router.push('/login'); }}
            className="text-slate-500 hover:text-slate-300 text-sm transition-colors"
          >
            Çıkış
          </button>
        </div>
      </header>

      {/* Content */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-3xl">
          <div className="text-center mb-8">
            <h1 className="text-3xl font-black text-white tracking-tight mb-1">Oyunlar</h1>
            <p className="text-slate-500 text-sm">Oynamak istediğin oyunu seç</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Hi-Lo */}
            <button
              onClick={() => router.push('/games/hilo')}
              className="group relative bg-linear-to-br from-[#0a1628] to-[#0d2040] border border-[#1e3a5f] rounded-2xl p-6 text-left hover:border-yellow-500/60 hover:shadow-xl hover:shadow-yellow-500/10 transition-all duration-200 cursor-pointer"
            >
              <div className="text-5xl mb-3">🃏</div>
              <h3 className="text-white font-bold text-xl mb-1">Hi-Lo</h3>
              <p className="text-slate-400 text-sm">Bir sonraki kart daha yüksek mi düşük mü?</p>
              <div className="mt-4 flex items-center gap-1.5">
                <div className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                <span className="text-green-400 text-xs font-medium">Oynanabilir</span>
              </div>
              <div className="absolute top-4 right-4 text-yellow-500/40 group-hover:text-yellow-400/70 transition-colors text-2xl">→</div>
            </button>

            {/* Coming soon */}
            {['Blackjack', 'Rulet', 'Baccarat'].map(name => (
              <div key={name} className="relative bg-[#0a1020] border border-[#1a2535] rounded-2xl p-6 opacity-40 select-none">
                <div className="text-5xl mb-3">🎰</div>
                <h3 className="text-slate-500 font-bold text-xl mb-1">{name}</h3>
                <p className="text-slate-600 text-sm">Yakında eklenecek</p>
                <div className="mt-4">
                  <span className="text-xs font-semibold bg-slate-700/50 text-slate-500 px-2 py-0.5 rounded-full">Çok Yakında</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
