import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'title' | 'compact';
}

export function PWAInstallButton({ variant = 'compact' }: PWAInstallButtonProps) {
  const { canInstall, showIOSGuide, install, dismissIOSGuide } = usePWAInstall();

  if (!canInstall) return null;

  return (
    <>
      {variant === 'title' ? (
        <button
          type="button"
          onClick={() => {
            void install();
          }}
          className="flex cursor-pointer items-center gap-2 border border-white/25 bg-[#121016]/85 px-5 py-3.5 text-sm font-medium tracking-wide text-stone-100 transition-colors hover:border-amber-400/70 hover:text-amber-300 whitespace-nowrap"
        >
          <Download className="h-4 w-4 text-amber-400" />
          <span>Install App</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            void install();
          }}
          title="Install Solstice City"
          aria-label="Install Solstice City"
          className="flex h-10 w-10 cursor-pointer items-center justify-center border border-amber-400/35 bg-[#121016]/82 text-amber-300 transition-colors hover:border-amber-400 hover:text-amber-200"
        >
          <Download className="h-4 w-4" />
        </button>
      )}

      {showIOSGuide && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="relative w-full max-w-sm border border-white/15 bg-[#16121b] p-6 text-stone-100">
            <button
              type="button"
              onClick={dismissIOSGuide}
              aria-label="Close install instructions"
              className="absolute top-3 right-3 flex h-8 w-8 cursor-pointer items-center justify-center text-stone-400 transition-colors hover:text-stone-100"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="font-display text-base font-semibold tracking-wide text-amber-400">
              Install on iPhone / iPad
            </div>
            <ol className="mt-3 space-y-2.5 text-sm text-stone-200">
              <li className="flex items-start gap-2.5">
                <span className="font-display text-xs font-semibold text-amber-400">1.</span>
                <span className="flex items-center gap-1.5 flex-wrap">
                  Tap the <Share className="inline h-4 w-4 text-amber-300" /> <strong>Share</strong> button in Safari.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-display text-xs font-semibold text-amber-400">2.</span>
                <span>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-display text-xs font-semibold text-amber-400">3.</span>
                <span>
                  Launch <strong>Solstice</strong> in full-screen landscape mode.
                </span>
              </li>
            </ol>
            <button
              type="button"
              onClick={dismissIOSGuide}
              className="mt-5 w-full cursor-pointer bg-amber-500 py-2.5 text-sm font-semibold text-stone-950 transition-colors hover:bg-amber-400"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}
