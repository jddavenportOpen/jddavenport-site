import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Showcase — JD Davenport',
  description: "A look inside JD Davenport's autonomous AI agent system: the agent tree, a day replayed, how work flows, and what has shipped since 2017.",
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
