'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuthStore } from '@/store/authStore';

// ─── Suit colours ────────────────────────────────────────────────────────────
const SC: Record<string, string> = {
  '♠': '#1f2937',
  '♥': '#dc2626',
  '♦': '#1d4ed8',
  '♣': '#15803d',
};

// ─── Mini playing-card ────────────────────────────────────────────────────────
function C({ r, s }: { r: string; s: '♠' | '♥' | '♦' | '♣' }) {
  return (
    <span
      className="inline-flex flex-col items-center justify-between rounded select-none"
      style={{
        background: '#f8fafc',
        color: SC[s],
        width: 30,
        height: 42,
        padding: '3px 4px',
        border: '1px solid #cbd5e1',
        boxShadow: '0 1px 4px rgba(0,0,0,0.35)',
        fontSize: 11,
        fontWeight: 700,
        lineHeight: 1,
        flexShrink: 0,
      }}
    >
      <span>{r}</span>
      <span style={{ fontSize: 15 }}>{s}</span>
    </span>
  );
}

function Hand({ cards }: { cards: [string, '♠' | '♥' | '♦' | '♣'][] }) {
  return (
    <div className="flex gap-1 flex-wrap">
      {cards.map(([r, s], i) => <C key={i} r={r} s={s} />)}
    </div>
  );
}

// ─── Section heading ──────────────────────────────────────────────────────────
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-xl sm:text-2xl font-extrabold mb-5 pb-2 border-b"
      style={{ color: '#D4AF37', borderColor: 'rgba(212,175,55,0.25)' }}>
      {children}
    </h2>
  );
}

// ─── Info card ────────────────────────────────────────────────────────────────
function InfoCard({ icon, title, children }: { icon: string; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl p-4" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
      <p className="text-lg mb-1">{icon} <span className="font-bold text-white">{title}</span></p>
      <div className="text-sm leading-relaxed" style={{ color: '#94a3b8' }}>{children}</div>
    </div>
  );
}

// ─── Hand ranking row ─────────────────────────────────────────────────────────
function RankRow({ rank, cards, desc }: { rank: string; cards: [string, '♠' | '♥' | '♦' | '♣'][]; desc: string }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2 py-3 border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
      <div className="w-36 shrink-0 font-bold text-sm" style={{ color: '#D4AF37' }}>{rank}</div>
      <Hand cards={cards} />
      <div className="text-xs sm:ml-3 mt-1 sm:mt-0" style={{ color: '#64748b' }}>{desc}</div>
    </div>
  );
}

// ─── Position diagram ─────────────────────────────────────────────────────────
function PositionDiagram() {
  const positions = [
    { label: 'BTN', angle: 270, color: '#16a34a', desc: 'En İyi' },
    { label: 'CO',  angle: 225, color: '#2563eb', desc: 'İkinci En İyi' },
    { label: 'MP',  angle: 180, color: '#9333ea', desc: 'Orta' },
    { label: 'UTG', angle: 135, color: '#dc2626', desc: 'İlk Oynayan' },
    { label: 'BB',  angle:  90, color: '#d97706', desc: 'Büyük Blind' },
    { label: 'SB',  angle:  45, color: '#d97706', desc: 'Küçük Blind' },
  ];
  const W = 260, H = 160, rx = 100, ry = 60;
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative" style={{ width: W, height: H }}>
        {/* Table felt */}
        <div className="absolute" style={{
          left: (W - rx * 2) / 2, top: (H - ry * 2) / 2,
          width: rx * 2, height: ry * 2,
          borderRadius: '50%',
          background: 'radial-gradient(ellipse, #1a5c2e 0%, #0f4d1e 100%)',
          border: '4px solid #c9a227',
          boxShadow: '0 0 20px rgba(0,0,0,0.5)',
        }} />
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-[10px] font-semibold tracking-widest uppercase" style={{ color: 'rgba(255,255,255,0.3)' }}>POT</span>
        </div>
        {/* Position labels */}
        {positions.map(({ label, angle, color }) => {
          const rad = (angle - 90) * Math.PI / 180;
          const x = W / 2 + (rx + 28) * Math.cos(rad);
          const y = H / 2 + (ry + 22) * Math.sin(rad);
          return (
            <div key={label} className="absolute flex flex-col items-center" style={{ left: x - 18, top: y - 14, width: 36 }}>
              <span className="text-xs font-extrabold px-1.5 py-0.5 rounded" style={{ background: color, color: '#fff', fontSize: 10 }}>{label}</span>
            </div>
          );
        })}
      </div>
      {/* Legend */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs w-full max-w-xs">
        {positions.map(({ label, color, desc }) => (
          <div key={label} className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} />
            <span><span style={{ color }}>{label}</span> — <span style={{ color: '#94a3b8' }}>{desc}</span></span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Shared hand rankings (same for both variants) ───────────────────────────
function HandRankings() {
  const RANKS: { rank: string; cards: [string, '♠' | '♥' | '♦' | '♣'][]; desc: string }[] = [
    { rank: '1. Royal Flush',    cards: [['A','♠'],['K','♠'],['Q','♠'],['J','♠'],['10','♠']], desc: 'Aynı renk A K Q J 10 — yenilmez' },
    { rank: '2. Straight Flush', cards: [['9','♥'],['8','♥'],['7','♥'],['6','♥'],['5','♥']], desc: 'Aynı renk 5 ardışık kart' },
    { rank: '3. Four of a Kind', cards: [['A','♠'],['A','♥'],['A','♦'],['A','♣'],['K','♠']], desc: '4 eşli kart' },
    { rank: '4. Full House',     cards: [['K','♠'],['K','♥'],['K','♦'],['A','♠'],['A','♥']], desc: '3+2 eşli' },
    { rank: '5. Flush',          cards: [['A','♦'],['J','♦'],['9','♦'],['6','♦'],['2','♦']], desc: 'Aynı renk herhangi 5 kart' },
    { rank: '6. Straight',       cards: [['J','♠'],['10','♥'],['9','♦'],['8','♣'],['7','♠']], desc: '5 ardışık kart, farklı renkler' },
    { rank: '7. Three of a Kind',cards: [['Q','♠'],['Q','♥'],['Q','♦'],['A','♠'],['K','♥']], desc: '3 eşli kart' },
    { rank: '8. Two Pair',       cards: [['A','♠'],['A','♥'],['K','♦'],['K','♣'],['Q','♠']], desc: '2 farklı çift' },
    { rank: '9. Pair',           cards: [['8','♠'],['8','♥'],['A','♦'],['K','♣'],['Q','♠']], desc: '1 çift' },
    { rank: '10. High Card',     cards: [['A','♠'],['K','♦'],['Q','♥'],['J','♣'],['9','♦']], desc: 'En yüksek tek kart' },
  ];
  return (
    <div>
      {RANKS.map(r => <RankRow key={r.rank} {...r} />)}
    </div>
  );
}

// ─── Texas Hold'em content ───────────────────────────────────────────────────
function HoldemContent({ onCTA }: { onCTA: () => void }) {
  return (
    <div className="space-y-14">

      {/* Hero */}
      <section className="text-center py-8">
        <div className="text-5xl mb-4 select-none">
          <span style={{ color: SC['♠'] }}>♠</span>
          <span className="mx-2" style={{ color: SC['♥'] }}>♥</span>
          <span style={{ color: SC['♦'] }}>♦</span>
          <span className="mx-2" style={{ color: SC['♣'] }}>♣</span>
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-white mb-3">Texas Hold&apos;em</h1>
        <p className="text-base sm:text-lg max-w-xl mx-auto leading-relaxed" style={{ color: '#94a3b8' }}>
          Dünyanın en popüler poker varyantı. 2 kart alırsın, 5 ortak kart açılır, en iyi 5 kartı yapan kazanır.
          Strateji, pozisyon ve sabır — üçünü ustalıkla birleştiren oyunu kazanır.
        </p>
        {/* Demo hand */}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <div>
            <p className="text-xs text-slate-600 mb-1">Elindeki kartlar</p>
            <div className="flex gap-1">
              <C r="A" s="♠" /><C r="K" s="♥" />
            </div>
          </div>
          <div>
            <p className="text-xs text-slate-600 mb-1">Ortak kartlar (board)</p>
            <div className="flex gap-1">
              <C r="A" s="♦" /><C r="A" s="♣" /><C r="K" s="♠" /><C r="7" s="♥" /><C r="2" s="♦" />
            </div>
          </div>
          <div className="flex items-end pb-1">
            <span className="text-sm font-bold" style={{ color: '#D4AF37' }}>→ Full House!</span>
          </div>
        </div>
      </section>

      {/* Nasıl Oynanır */}
      <section>
        <SectionTitle>🃏 Nasıl Oynanır?</SectionTitle>
        <div className="space-y-4">
          {[
            { n: '1', t: 'Blindlar Koyulur', d: 'Dealer solundaki oyuncu Small Blind (SB), onun solundaki Big Blind (BB) koyar. Örneğin 5/10 masada SB=5, BB=10 çip.', cards: [] as [string,'♠'|'♥'|'♦'|'♣'][] },
            { n: '2', t: 'Hole Cards Dağıtılır', d: 'Her oyuncuya 2 kapalı kart (hole cards) dağıtılır. Sadece sen görürsün.', cards: [['A','♠'],['K','♥']] as [string,'♠'|'♥'|'♦'|'♣'][] },
            { n: '3', t: 'Pre-Flop Bahis', d: 'UTG\'den başlayarak sırayla bet/call/raise/fold yapılır. BB son konuşur.', cards: [] as [string,'♠'|'♥'|'♦'|'♣'][] },
            { n: '4', t: 'Flop', d: '3 ortak kart açılır, yeni bahis turu. SB\'den başlar.', cards: [['K','♦'],['7','♣'],['2','♥']] as [string,'♠'|'♥'|'♦'|'♣'][] },
            { n: '5', t: 'Turn', d: '4. ortak kart açılır, bahis turu tekrarlanır.', cards: [['K','♦'],['7','♣'],['2','♥'],['A','♦']] as [string,'♠'|'♥'|'♦'|'♣'][] },
            { n: '6', t: 'River & Showdown', d: '5. ve son ortak kart açılır. Kalan oyuncular en iyi 5 kartı gösterir, kazanan potu alır.', cards: [['K','♦'],['7','♣'],['2','♥'],['A','♦'],['J','♠']] as [string,'♠'|'♥'|'♦'|'♣'][] },
          ].map(step => (
            <div key={step.n} className="flex gap-4 p-4 rounded-xl" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
              <div className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center font-extrabold text-sm" style={{ background: '#D4AF37', color: '#1a0f00' }}>{step.n}</div>
              <div className="min-w-0">
                <p className="font-bold text-white text-sm mb-1">{step.t}</p>
                <p className="text-sm mb-2" style={{ color: '#94a3b8' }}>{step.d}</p>
                {step.cards.length > 0 && <Hand cards={step.cards} />}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* El Sıralaması */}
      <section>
        <SectionTitle>🏆 El Sıralaması</SectionTitle>
        <HandRankings />
      </section>

      {/* Preflop Strateji */}
      <section>
        <SectionTitle>🎯 Strateji — Pre-Flop</SectionTitle>
        <p className="text-sm mb-6" style={{ color: '#94a3b8' }}>
          Kazandığınız ellerin büyük çoğunluğu pre-flop'ta verilen doğru kararlardan gelir.
          Pozisyon, en önemli avantajınızdır.
        </p>

        <div className="mb-8">
          <h3 className="text-base font-bold text-white mb-4">Masa Pozisyonları</h3>
          <div className="flex justify-center mb-6">
            <PositionDiagram />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {[
              { pos: 'BTN (Dealer)', color: '#16a34a', tip: 'En avantajlı pozisyon. Flop sonrası son konuşursun. Geniş aralıkla oyna: her çiftler, suited connectors, broadway kartlar.' },
              { pos: 'CO (Cutoff)', color: '#2563eb', tip: 'BTN\'den önce, iyi pozisyon. BTN fold yapınca en iyi konuma geçersin. Çok çeşitli el aralığı.' },
              { pos: 'MP (Middle)', color: '#9333ea', tip: 'Orta pozisyon. Arkanda kaç rakip olduğunu bilmiyorsun. Orta-güçlü eller: TT+, AJ+, KQ.' },
              { pos: 'UTG (Under the Gun)', color: '#dc2626', tip: 'İlk konuşan, en kötü pozisyon. Sadece premium eller: AA, KK, QQ, JJ, AK, AQs.' },
            ].map(p => (
              <div key={p.pos} className="p-4 rounded-xl" style={{ background: 'rgba(255,255,255,0.03)', border: `1px solid ${p.color}40` }}>
                <p className="font-bold text-sm mb-1.5" style={{ color: p.color }}>{p.pos}</p>
                <p className="text-xs leading-relaxed" style={{ color: '#94a3b8' }}>{p.tip}</p>
              </div>
            ))}
          </div>
        </div>

        <h3 className="text-base font-bold text-white mb-3">Başlangıç El Grupları</h3>
        <div className="grid sm:grid-cols-3 gap-3">
          {[
            { group: 'Premium Eller', hands: [['A','♠'],['A','♥']], extra: 'AA KK QQ AKs', bg: '#16a34a22', border: '#16a34a50', color: '#4ade80' },
            { group: 'Güçlü Eller', hands: [['K','♠'],['Q','♥']], extra: 'JJ TT AQs AJs KQs', bg: '#1d4ed822', border: '#1d4ed850', color: '#60a5fa' },
            { group: 'Spekülasyon', hands: [['7','♦'],['6','♦']], extra: 'Suited connectors, küçük çiftler', bg: '#7c3aed22', border: '#7c3aed50', color: '#c084fc' },
          ].map(g => (
            <div key={g.group} className="p-4 rounded-xl" style={{ background: g.bg, border: `1px solid ${g.border}` }}>
              <p className="text-xs font-bold mb-2" style={{ color: g.color }}>{g.group}</p>
              <Hand cards={g.hands as [string,'♠'|'♥'|'♦'|'♣'][]} />
              <p className="text-xs mt-2" style={{ color: '#64748b' }}>{g.extra}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Postflop Strateji */}
      <section>
        <SectionTitle>📊 Strateji — Post-Flop</SectionTitle>
        <div className="space-y-4">
          <InfoCard icon="💰" title="C-Bet (Continuation Bet)">
            Pre-flop raise yaptıktan sonra flop'ta da bahis açmak. Board sana uymasa bile rakibi fold ettirebilirsin.
            <br /><strong className="text-slate-200">Örnek:</strong> A♠ K♥ elinde K♦ 7♣ 2♥ boardda → Bet! Kral'ın daha yüksek olduğunu göster.
          </InfoCard>
          <InfoCard icon="🧮" title="Pot Odds (Pot Oranı)">
            Call yapıp yapmamanı belirler. Formül: <code className="text-amber-300">Call / (Pot + Call)</code>
            <br /><strong className="text-slate-200">Örnek:</strong> Pot=100, call=25 → 25/(100+25) = %20 pot odds. Equity {'>'} %20 ise call yap.
          </InfoCard>
          <InfoCard icon="🃏" title="Outs (Çıkış Kartları)">
            Elini geliştirecek kart sayısı. <strong className="text-slate-200">Rule of 4&2:</strong>
            <br />Turn'de: out sayısı × 4 = yaklaşık %equity. River'da: × 2.
            <br /><strong className="text-slate-200">Örnek:</strong> Flush draw = 9 out → turn'de ~%36, river'da ~%18.
          </InfoCard>
          <InfoCard icon="📍" title="Pozisyon Avantajı">
            Son konuşmak = bilgi avantajı. BTN'deysen rakibin tüm aksiyonlarını görürsün, sonra karar verirsin.
            Aynı el; pozisyona göre kazandırır ya da kaybettirir.
          </InfoCard>
        </div>
      </section>

      {/* vs Omaha */}
      <section>
        <SectionTitle>⚔️ Texas Hold&apos;em vs Omaha</SectionTitle>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '2px solid rgba(212,175,55,0.3)' }}>
                <th className="text-left py-2 pr-4" style={{ color: '#D4AF37' }}>Özellik</th>
                <th className="text-left py-2 pr-4" style={{ color: '#D4AF37' }}>Texas Hold&apos;em</th>
                <th className="text-left py-2" style={{ color: '#D4AF37' }}>Omaha</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {[
                ['Hole Kart Sayısı', '2', '4'],
                ['Kullanım Zorunluluğu', 'İstediğin kadar (0-2)', 'Tam 2 hole + tam 3 board'],
                ['Action Miktarı', 'Orta', 'Çok yüksek'],
                ['Varyans', 'Orta', 'Yüksek'],
                ['Blöf Etkinliği', 'Yüksek', 'Düşük'],
                ['Zorluk', 'Başlangıç dostu', 'Deneyim gerektirir'],
              ].map(([f, h, o]) => (
                <tr key={f}>
                  <td className="py-2 pr-4 font-medium text-slate-300">{f}</td>
                  <td className="py-2 pr-4" style={{ color: '#94a3b8' }}>{h}</td>
                  <td className="py-2" style={{ color: '#94a3b8' }}>{o}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pro Tips */}
      <section>
        <SectionTitle>💡 Pro İpuçları</SectionTitle>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { icon: '📍', tip: 'Pozisyon Kraldır', desc: 'BTN\'den oynanan el, UTG\'den iki kat daha değerlidir. Pozisyonsuz güzel elleri bile fold edebilirsin.' },
            { icon: '🧘', tip: 'Tilt Yönetimi', desc: 'Kötü beat sonrası duygusal kararlar verilir. Kısa mola ver, temiz zihinle döndür.' },
            { icon: '📉', tip: 'Banka Yönetimi', desc: 'Banka limitinin %5\'inden fazlasını tek masaya koyma. Varyans seni götürmesin.' },
            { icon: '👀', tip: 'Rakip Okuma', desc: 'Bet sizing\'ini takip et. Küçük bet = zayıf ya da tuzak. Büyük bet = güç ya da blöf baskısı.' },
            { icon: '🎯', tip: 'Seçici Blöf', desc: 'Blöf inanılır olmalı — anlatılan hikaye tutarlı olsun. Zayıf rakiplere blöf yapma, fold etmezler.' },
            { icon: '📓', tip: 'El Analizi', desc: 'Her oturumdan sonra en az 3 elden birini analiz et. GTO solver ya da yorumlama günlüğü kullan.' },
          ].map(t => (
            <div key={t.tip} className="p-4 rounded-xl" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
              <p className="text-2xl mb-2">{t.icon}</p>
              <p className="font-bold text-white text-sm mb-1">{t.tip}</p>
              <p className="text-xs leading-relaxed" style={{ color: '#64748b' }}>{t.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="text-center py-8">
        <p className="text-slate-400 mb-4">Öğrendiklerini pratiğe dök!</p>
        <button onClick={onCTA} className="btn-gold text-base px-8 py-4">🃏 Masalara Git</button>
      </section>
    </div>
  );
}

// ─── Omaha content ────────────────────────────────────────────────────────────
function OmahaContent({ onCTA }: { onCTA: () => void }) {
  return (
    <div className="space-y-14">

      {/* Hero */}
      <section className="text-center py-8">
        <div className="text-5xl mb-4 select-none">
          <span style={{ color: SC['♦'] }}>♦</span>
          <span className="mx-2" style={{ color: SC['♣'] }}>♣</span>
          <span style={{ color: SC['♥'] }}>♥</span>
          <span className="mx-2" style={{ color: SC['♠'] }}>♠</span>
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-white mb-3">Omaha Poker</h1>
        <p className="text-base sm:text-lg max-w-xl mx-auto leading-relaxed" style={{ color: '#94a3b8' }}>
          Hold&apos;em&apos;in daha güçlü kardeşi. 4 hole kart alırsın — ama <strong className="text-white">tam 2 tanesini</strong> kullanmak
          zorundasın. Daha fazla kombinasyon, daha büyük potlar, daha yüksek heyecan.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <div>
            <p className="text-xs text-slate-600 mb-1">4 hole card (sadece 2 kullanırsın)</p>
            <div className="flex gap-1">
              <C r="A" s="♥" /><C r="A" s="♦" /><C r="K" s="♠" /><C r="K" s="♣" />
            </div>
          </div>
          <div>
            <p className="text-xs text-slate-600 mb-1">Board</p>
            <div className="flex gap-1">
              <C r="A" s="♣" /><C r="K" s="♥" /><C r="Q" s="♦" /><C r="J" s="♠" /><C r="2" s="♥" />
            </div>
          </div>
          <div className="flex items-end pb-1">
            <span className="text-sm font-bold" style={{ color: '#D4AF37' }}>→ Full House (AA+KKK)</span>
          </div>
        </div>
      </section>

      {/* Nasıl Oynanır */}
      <section>
        <SectionTitle>🃏 Nasıl Oynanır?</SectionTitle>
        <div className="rounded-xl p-4 mb-6" style={{ background: 'rgba(220,38,38,0.08)', border: '1px solid rgba(220,38,38,0.2)' }}>
          <p className="font-bold text-red-400 text-sm mb-1">⚠️ Omaha&apos;nın Altın Kuralı</p>
          <p className="text-sm" style={{ color: '#94a3b8' }}>
            Elindeki kartlardan <strong className="text-white">tam olarak 2 tanesini</strong> ve boarddan
            <strong className="text-white"> tam olarak 3 tanesini</strong> kullanmak zorundasın.
            Daha fazla ya da daha az olamazsın.
          </p>
        </div>
        <div className="space-y-4">
          {[
            { n: '1', t: 'Blindlar & Dağıtım', d: 'Hold\'em ile aynı kör yapısı. Ancak her oyuncuya 4 hole card dağıtılır.' },
            { n: '2', t: 'Kombinasyon Hesabı', d: '4 hole kartından 2 seçmek = 6 farklı yol. Boarddan 3 seçmek = 10 farklı yol → 60 farklı el kombinasyonu mümkün!' },
            { n: '3', t: 'Pre-Flop', d: 'Hold\'em gibi bahis turu. Double-suited (2 farklı renkte 2 çift) eller en değerlisidir.' },
            { n: '4', t: 'Flop / Turn / River', d: 'Hold\'em ile aynı. Her turda bahis yapılır. Ancak board okuma kritik — kullanım zorunluluğunu unutma.' },
            { n: '5', t: 'Showdown Örneği', d: 'Elinde: A♥ A♦ K♠ K♣ | Board: A♣ K♥ Q♦ J♠ 2♥ → 2 hole (A♥+K♣) + 3 board (A♣+K♥+Q♦) = Full House. Straight\'i kullanamazsın!' },
          ].map(step => (
            <div key={step.n} className="flex gap-4 p-4 rounded-xl" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
              <div className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center font-extrabold text-sm" style={{ background: '#D4AF37', color: '#1a0f00' }}>{step.n}</div>
              <div>
                <p className="font-bold text-white text-sm mb-1">{step.t}</p>
                <p className="text-sm" style={{ color: '#94a3b8' }}>{step.d}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* El Sıralaması */}
      <section>
        <SectionTitle>🏆 El Sıralaması</SectionTitle>
        <p className="text-sm mb-4" style={{ color: '#94a3b8' }}>Omaha&apos;da el sıralaması Hold&apos;em ile aynıdır — fark sadece nasıl yapıldığında.</p>
        <HandRankings />
      </section>

      {/* Preflop */}
      <section>
        <SectionTitle>🎯 Strateji — Pre-Flop</SectionTitle>
        <p className="text-sm mb-4" style={{ color: '#94a3b8' }}>
          Omaha&apos;da 4 kartın birbirleriyle ne kadar iyi çalıştığı çok önemlidir. &quot;Coordination&quot; (koordinasyon) anahtar kavramdır.
        </p>
        <div className="grid sm:grid-cols-2 gap-4 mb-6">
          {[
            { title: '🌟 İdeal Başlangıç', cards: [['A','♥'],['A','♠'],['K','♥'],['K','♠']] as [string,'♠'|'♥'|'♦'|'♣'][], desc: 'Double-suited AA + KK. Flush draw ve full house çekme ihtimali birlikte.' },
            { title: '💪 Güçlü Wrap', cards: [['J','♦'],['10','♣'],['9','♥'],['8','♦']] as [string,'♠'|'♥'|'♦'|'♣'][], desc: 'Rundown eller (peşpeşe 4 kart). Flop\'ta wrap straight draw oluşabilir: 20 out!' },
            { title: '⚠️ Tehlikeli', cards: [['A','♠'],['A','♦'],['7','♣'],['2','♥']] as [string,'♠'|'♥'|'♦'|'♣'][], desc: 'AA güçlü ama dangler (7-2) koordinasyon bozuyor. Sadece set mine oynar.' },
            { title: '❌ Kaçın', cards: [['K','♠'],['8','♦'],['4','♥'],['J','♣']] as [string,'♠'|'♥'|'♦'|'♣'][], desc: 'Koordinasyonsuz, double-suited olmayan dağınık eller. Fold et.' },
          ].map(g => (
            <div key={g.title} className="p-4 rounded-xl" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <p className="font-bold text-sm text-white mb-2">{g.title}</p>
              <Hand cards={g.cards} />
              <p className="text-xs mt-2 leading-relaxed" style={{ color: '#64748b' }}>{g.desc}</p>
            </div>
          ))}
        </div>

        <div className="mb-4">
          <h3 className="text-base font-bold text-white mb-3">Pozisyonlar Hold&apos;em ile Aynı</h3>
          <div className="flex justify-center">
            <PositionDiagram />
          </div>
        </div>
      </section>

      {/* Postflop */}
      <section>
        <SectionTitle>📊 Strateji — Post-Flop</SectionTitle>
        <div className="space-y-4">
          <InfoCard icon="🌀" title="Wrap Draw (Omaha'ya Özgü)">
            Boardda 3 ardışık kart varsa, elindeki 4 kartla çok sayıda straight out oluşabilir.
            <br /><strong className="text-slate-200">Örnek:</strong> Board: 9♠ 8♥ 2♦ | El: J♦ 10♣ 7♥ 6♠ → <span style={{ color: '#4ade80' }}>20 out wrap!</span> (J-T, J-7, T-7, T-6 kombinasyonları)
          </InfoCard>
          <InfoCard icon="🎰" title="Nutlar Önemli">
            Omaha&apos;da orta değerli eller genellikle kaybeder. <strong className="text-slate-200">NUT flush, NUT straight</strong> olmak kritik.
            Bottom set genellikle fold edilmeli — rakibin daha büyük set ya da straight ihtimali yüksek.
          </InfoCard>
          <InfoCard icon="🧮" title="Pot Odds & Equity">
            4 hole kart eşitliği Hold&apos;em&apos;den çok farklı dağıtır. Güçlü bir el %55-60&apos;la favori olabilirken, Hold&apos;em&apos;de AA %80+ favoriydi. Büyük all-in kovalamaları daha sık olur.
          </InfoCard>
          <InfoCard icon="🚫" title="Küçük Flush / Straight Tuzağı">
            Omaha&apos;da düşük flush veya &quot;idiot end of straight&quot; ile büyük pot oynamak tehlikelidir. Rakibin nut oynama ihtimali çok yüksek.
          </InfoCard>
        </div>
      </section>

      {/* vs HoldEm */}
      <section>
        <SectionTitle>⚔️ Omaha vs Texas Hold&apos;em</SectionTitle>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '2px solid rgba(212,175,55,0.3)' }}>
                <th className="text-left py-2 pr-4" style={{ color: '#D4AF37' }}>Özellik</th>
                <th className="text-left py-2 pr-4" style={{ color: '#D4AF37' }}>Omaha</th>
                <th className="text-left py-2" style={{ color: '#D4AF37' }}>Texas Hold&apos;em</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {[
                ['Hole Kart', '4 (tam 2 kullan)', '2 (istediğin kadar)'],
                ['Kombinasyon', '60 farklı yol', '21 farklı yol'],
                ['Ortalama Kazanan El', 'Flush/Straight/Full', 'Pair/Two Pair'],
                ['Blöf', 'Zor, board çok zengin', 'Daha etkili'],
                ['Pot Büyüklüğü', 'Çok büyür', 'Kontrol edilebilir'],
                ['Tavsiye', 'Hold\'em sonrası öğren', 'Başlangıç için mükemmel'],
              ].map(([f, o, h]) => (
                <tr key={f}>
                  <td className="py-2 pr-4 font-medium text-slate-300">{f}</td>
                  <td className="py-2 pr-4" style={{ color: '#94a3b8' }}>{o}</td>
                  <td className="py-2" style={{ color: '#94a3b8' }}>{h}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pro Tips */}
      <section>
        <SectionTitle>💡 Pro İpuçları</SectionTitle>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { icon: '🎯', tip: 'Nut Avı', desc: 'Her zaman nut\'u hedefle. Omaha\'da "iyi ama nut değil" çoğunlukla para kaybettirir.' },
            { icon: '🔢', tip: '4 Kartı Değerlendir', desc: '4 kartın birbirleriyle nasıl çalıştığını incele. Çiftler+suited = koordinasyon = değer.' },
            { icon: '💎', tip: 'Double Suited', desc: 'İki farklı renk suit olan eller iki ayrı flush draw şansı verir. Tek suited zayıf.' },
            { icon: '⚡', tip: 'Wrap Drawları Öğren', desc: '20-out wrap draw, %52 flop equity verir. Bu eşitliği pot kontrol etmek için kullan.' },
            { icon: '🚦', tip: 'Board Texture', desc: 'Monoton veya koordineli board → çok dikkatli. Kuru board (A♠ 7♦ 2♣) → daha güvenli.' },
            { icon: '📈', tip: 'PLO Bankroll', desc: 'Omaha varyansı çok yüksek. Aynı stake için Hold\'em\'in 3 katı bankroll tut.' },
          ].map(t => (
            <div key={t.tip} className="p-4 rounded-xl" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
              <p className="text-2xl mb-2">{t.icon}</p>
              <p className="font-bold text-white text-sm mb-1">{t.tip}</p>
              <p className="text-xs leading-relaxed" style={{ color: '#64748b' }}>{t.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="text-center py-8">
        <p className="text-slate-400 mb-4">Öğrendiklerini pratiğe dök!</p>
        <button onClick={onCTA} className="btn-gold text-base px-8 py-4">🃏 Masalara Git</button>
      </section>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────
export default function PokerPage() {
  const { user } = useAuthStore();
  const [mounted, setMounted] = useState(false);
  const [tab, setTab] = useState<'holdem' | 'omaha'>('holdem');
  useEffect(() => setMounted(true), []);

  function handleCTA() {
    if (mounted && user) window.location.href = '/lobby';
    else window.location.href = '/login';
  }

  return (
    <div className="min-h-screen" style={{ background: '#070b18', color: '#e2e8f0' }}>

      {/* Top bar */}
      <header className="sticky top-0 z-40" style={{ background: '#0a0f1e', borderBottom: '1px solid rgba(212,175,55,0.15)' }}>
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <a href="/" className="flex items-center gap-2 text-white font-bold text-lg hover:opacity-80 transition-opacity">
            ← <span style={{ color: '#D4AF37' }}>91 Poker</span>
          </a>
          <div className="flex gap-1 p-1 rounded-xl" style={{ background: 'rgba(255,255,255,0.05)' }}>
            {(['holdem', 'omaha'] as const).map(t => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className="px-4 py-1.5 rounded-lg text-sm font-semibold transition-all"
                style={tab === t
                  ? { background: '#D4AF37', color: '#1a0f00' }
                  : { color: '#94a3b8' }}
              >
                {t === 'holdem' ? 'Texas Hold\'em' : 'Omaha'}
              </button>
            ))}
          </div>
          <button onClick={handleCTA} className="btn-gold hidden sm:block" style={{ padding: '8px 20px', fontSize: '13px' }}>
            Masalara Git
          </button>
        </div>
      </header>

      {/* Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        {tab === 'holdem'
          ? <HoldemContent onCTA={handleCTA} />
          : <OmahaContent onCTA={handleCTA} />
        }
      </main>
    </div>
  );
}
