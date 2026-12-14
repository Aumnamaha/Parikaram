import { useEffect, useRef, useState } from "react";
import { Apple, ChevronDown, Download, Github, Monitor, Star, Terminal } from "lucide-react";
import { ParikaramMark } from "./ParikaramMark";

const GITHUB_URL = "https://github.com/Aumnamaha/Parikaram";
const RELEASES_URL = `${GITHUB_URL}/releases`;
const VERSION = "v0.3.2";

const NAV_LINKS: Array<{ label: string; href: string }> = [
  { label: "Browser", href: "#browser" },
  { label: "AI Orbit", href: "#privacy" },
  { label: "Work Canvas", href: "#work" },
  { label: "Everyday", href: "#everyday" },
  { label: "Engine", href: "#engine" },
  { label: "FAQ", href: "#faq" },
  { label: "Open Source", href: "#community" },
];

const DOWNLOAD_ITEMS = [
  { icon: Monitor, label: "Windows", detail: "Windows 10 or later · .exe / .msi", href: RELEASES_URL },
  { icon: Apple, label: "macOS", detail: "Apple silicon & Intel · .dmg", href: RELEASES_URL },
  { icon: Terminal, label: "Linux", detail: ".AppImage / .deb", href: RELEASES_URL },
];

export function Navbar() {
  const [downloadOpen, setDownloadOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!downloadOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setDownloadOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDownloadOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [downloadOpen]);

  return (
    <header className="fixed inset-x-0 top-0 z-50">
      <div className="glass-strong border-x-0 border-t-0">
        <div className="container-page flex h-16 items-center justify-between gap-4">
          {/* Brand */}
          <a href="#top" className="flex items-center gap-2.5" aria-label="Parikaram home">
            <ParikaramMark size={24} framed />
            <span className="text-[15.5px] font-semibold tracking-tight">Parikaram</span>
          </a>

          {/* Section links */}
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Sections">
            {NAV_LINKS.map((l) => (
              <a
                key={l.href}
                href={l.href}
                className="rounded-[10px] px-3 py-1.5 text-[13px] font-medium text-[var(--color-muted)] transition-colors hover:bg-white/5 hover:text-[var(--color-text)]"
              >
                {l.label}
              </a>
            ))}
          </nav>

          {/* Actions */}
          <div className="flex items-center gap-2">
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="glass-control hidden items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-[13px] font-medium sm:inline-flex"
              aria-label="Star Parikaram on GitHub"
            >
              <Star size={13} className="text-[var(--color-star-gold)]" />
              Star
              <Github size={13} className="ml-0.5 text-[var(--color-muted)]" />
            </a>

            <div className="relative" ref={menuRef}>
              <div className="flex items-center overflow-hidden rounded-[12px]">
                <a
                  href={RELEASES_URL}
                  className="btn-primary !rounded-r-none !px-4 !py-2 !text-[13px]"
                >
                  <Download size={14} />
                  Download
                  <span className="rounded-full bg-black/25 px-1.5 py-0.5 text-[10px] font-bold tracking-wide">
                    {VERSION}
                  </span>
                </a>
                <button
                  type="button"
                  aria-label="Choose platform"
                  aria-expanded={downloadOpen}
                  onClick={() => setDownloadOpen((v) => !v)}
                  className="btn-primary !rounded-l-none !border-l !border-l-black/20 !px-2 !py-2"
                >
                  <ChevronDown size={14} className={`transition-transform ${downloadOpen ? "rotate-180" : ""}`} />
                </button>
              </div>

              {downloadOpen && (
                <div className="glass-strong fade-up absolute right-0 top-[calc(100%+10px)] w-[290px] rounded-[18px] p-2 shadow-2xl">
                  {DOWNLOAD_ITEMS.map((item) => (
                    <a
                      key={item.label}
                      href={item.href}
                      className="flex items-center gap-3 rounded-[12px] px-3 py-2.5 transition-colors hover:bg-white/8"
                    >
                      <span className="glass-control flex h-8 w-8 items-center justify-center rounded-[10px]">
                        <item.icon size={15} className="text-[var(--color-starlight)]" />
                      </span>
                      <span className="flex flex-col">
                        <span className="text-[13px] font-semibold">{item.label}</span>
                        <span className="text-[11.5px] text-[var(--color-faint)]">{item.detail}</span>
                      </span>
                    </a>
                  ))}
                  <div className="my-1 h-px bg-white/8" />
                  <a
                    href={RELEASES_URL}
                    className="flex items-center gap-2.5 rounded-[12px] px-3 py-2.5 text-[13px] font-medium text-[var(--color-starlight)] transition-colors hover:bg-white/8"
                  >
                    <Github size={14} />
                    All releases on GitHub
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}