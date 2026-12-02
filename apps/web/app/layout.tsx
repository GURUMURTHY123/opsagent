// Root layout (server component). Renders the static shell shared by every
// page: the top navigation and a full-height main area. No data fetching here;
// all API calls happen in client components so they can stream and poll.
import type { Metadata } from "next";
import "./globals.css";
import { TopNav } from "@/components/TopNav";

export const metadata: Metadata = {
  title: "OpsAgent",
  description: "AI operations assistant for field-service businesses",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex h-full flex-col font-sans antialiased">
        <TopNav />
        <main className="flex min-h-0 flex-1 flex-col">{children}</main>
      </body>
    </html>
  );
}
