import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function OfflineIndicator() {
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="status"
      className="pointer-events-none fixed top-2 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 border border-amber-400/45 bg-[#16121b]/92 px-3 py-1 text-[11px] font-medium tracking-wide text-amber-300"
    >
      <WifiOff className="h-3.5 w-3.5" />
      <span>Offline Mode</span>
    </div>
  );
}
