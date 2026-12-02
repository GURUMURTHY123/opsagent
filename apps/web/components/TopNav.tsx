// Top navigation bar with the OpsAgent wordmark and links to the three pages.
// It is a client component only because it uses usePathname() to highlight
// the active link.
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot, FileText, LayoutDashboard, MessageSquare } from "lucide-react";

const links = [
  { href: "/", label: "Chat", icon: MessageSquare },
  { href: "/documents", label: "Documents", icon: FileText },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
];

export function TopNav() {
  const pathname = usePathname();
  return (
    <header className="flex h-14 shrink-0 items-center gap-6 border-b border-line bg-surface px-4">
      <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
        <span className="grid h-7 w-7 place-items-center rounded-md bg-brand text-white">
          <Bot size={16} />
        </span>
        OpsAgent
      </Link>
      <nav className="flex items-center gap-1 text-sm">
        {links.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors ${
                active ? "bg-brand/10 text-brand" : "text-muted hover:bg-canvas hover:text-ink"
              }`}
            >
              <Icon size={15} />
              {label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
