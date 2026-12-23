import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Showcase · JD Davenport',
  description: "A look inside JD Davenport's autonomous AI agent system: the agent tree, a day replayed, how work flows, and what has shipped since 2017.",
  robots: { index: true, follow: true },
  openGraph: {
    type: 'website',
    url: 'https://jddavenport.com/showcase',
    title: 'JD Davenport · Showcase',
    description: 'A live replay of my own agent system, the architecture behind it, and links to things you can open.',
    images: ['https://jddavenport.com/images/og-image.png'],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'JD Davenport · Showcase',
    description: 'A live replay of my own agent system, the architecture behind it, and links to things you can open.',
    images: ['https://jddavenport.com/images/og-image.png'],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
