'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';

export default function RoomPage() {
  const params = useParams();
  const code = typeof params.code === 'string' ? params.code.toUpperCase() : '';
  const router = useRouter();

  useEffect(() => {
    if (code) router.replace(`/room/${code}/game`);
  }, [code, router]);

  return null;
}
