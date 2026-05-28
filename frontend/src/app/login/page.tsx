'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { useAuthStore } from '@/store/authStore';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/auth/login', { email, password });
      setAuth(data.user, data.accessToken);
      router.push('/lobby');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string | string[] } } })
        ?.response?.data?.message;
      const raw = Array.isArray(msg) ? msg[0] : (msg ?? '');
      setError(raw === 'Invalid credentials' || !raw ? 'Hatalı e-posta veya şifre' : raw);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#060d08] flex items-center justify-center p-4">
      <div className="w-full max-w-md">

        {/* Brand header */}
        <div className="text-center mb-8">
          <div className="text-5xl mb-4 select-none tracking-widest">
            <span className="text-slate-200">♠</span>
            <span className="text-red-500 mx-2">♥</span>
            <span className="text-red-500">♦</span>
            <span className="text-slate-200 ml-2">♣</span>
          </div>
          <h1 className="text-3xl font-bold text-white tracking-tight">91 Poker</h1>
          <p className="text-slate-500 mt-1 text-sm">Hesabınıza giriş yapın</p>
        </div>

        {/* Form card */}
        <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-5 sm:p-8 shadow-2xl shadow-black/60">
          <form onSubmit={handleSubmit} className="space-y-5">

            {error && (
              <div className="bg-red-950/60 border border-red-800/50 text-red-300 text-sm rounded-lg px-4 py-3">
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-sm font-medium text-slate-300">
                E-posta
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="siz@ornek.com"
                className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-4 py-3 text-slate-100 placeholder-slate-600 focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="block text-sm font-medium text-slate-300">
                Şifre
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder="••••••••"
                className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-4 py-3 text-slate-100 placeholder-slate-600 focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-green-700 hover:bg-green-600 active:bg-green-800 disabled:bg-green-900/50 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-lg transition-colors mt-1"
            >
              {loading ? 'Giriş yapılıyor…' : 'Giriş Yap'}
            </button>
          </form>

          <div className="mt-6 pt-6 border-t border-[#1a3320] text-center">
            <p className="text-slate-500 text-sm">
              Hesabın yok mu?{' '}
              <Link href="/register" className="text-green-500 hover:text-green-400 font-medium transition-colors">
                Oluştur
              </Link>
            </p>
          </div>
        </div>

        <p className="text-center text-slate-600 text-xs mt-6">
          Yeni oyuncular başlangıçta 10.000 chip alır
        </p>
      </div>
    </div>
  );
}
