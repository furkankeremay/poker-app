'use client';

import { Suspense, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import api from '@/lib/api';

function RegisterForm() {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => { document.title = 'Kayıt Ol | 91 Poker'; }, []);

  const router = useRouter();
  const searchParams = useSearchParams();
  const refCode = searchParams.get('ref') ?? undefined;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post('/auth/register', { username, email, password, ...(refCode ? { refCode } : {}) });
      router.push('/login');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string | string[] } } })
        ?.response?.data?.message;
      const raw = Array.isArray(msg) ? msg[0] : (msg ?? '');
      const errorMap: Record<string, string> = {
        'Registration failed': 'Kayıt başarısız',
        'Email already in use': 'Bu e-posta zaten kullanımda',
        'Username already taken': 'Bu kullanıcı adı zaten alınmış',
      };
      setError(errorMap[raw] ?? raw ?? 'Kayıt başarısız');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#060d08] flex items-center justify-center p-4">
      <div className="w-full max-w-md">

        {/* Brand header */}
        <div className="text-center mb-8">
          <div className="flex justify-center mb-4">
            <Image src="/logo.png" alt="91 Poker" width={110} height={110} className="logo-glow" priority />
          </div>
          <h1 className="text-3xl font-bold text-white tracking-tight">91 Poker</h1>
          <p className="text-slate-500 mt-1 text-sm">Hesabınızı oluşturun</p>
          {refCode && (
            <div className="mt-3 inline-flex items-center gap-2 bg-green-900/30 border border-green-700/40 text-green-400 text-xs font-semibold px-3 py-1.5 rounded-full">
              🎁 Davet kodu: <span className="font-mono tracking-wider">{refCode}</span> · +500 🪙 bonus
            </div>
          )}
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
              <label htmlFor="username" className="block text-sm font-medium text-slate-300">
                Kullanıcı Adı
              </label>
              <input
                id="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                minLength={3}
                maxLength={20}
                placeholder="pokerpro99"
                className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-4 py-3 text-slate-100 placeholder-slate-600 focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors"
              />
              <p className="text-xs text-slate-600">3–20 karakter</p>
            </div>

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
                minLength={8}
                placeholder="••••••••"
                className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-4 py-3 text-slate-100 placeholder-slate-600 focus:outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600 transition-colors"
              />
              <p className="text-xs text-slate-600">En az 8 karakter</p>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-green-700 hover:bg-green-600 active:bg-green-800 disabled:bg-green-900/50 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-lg transition-colors mt-1"
            >
              {loading ? 'Kayıt olunuyor…' : 'Kayıt Ol'}
            </button>
          </form>

          <div className="mt-6 pt-6 border-t border-[#1a3320] text-center">
            <p className="text-slate-500 text-sm">
              Zaten hesabın var mı?{' '}
              <Link href="/login" className="text-green-500 hover:text-green-400 font-medium transition-colors">
                Giriş yap
              </Link>
            </p>
          </div>
        </div>

        <p className="text-center text-slate-600 text-xs mt-6">
          {refCode ? 'Davet bonusuyla 10.500 çip alırsın!' : 'Yeni oyuncular başlangıçta 10.000 çip alır'}
        </p>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}
