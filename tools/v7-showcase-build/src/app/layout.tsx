import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Showcase · JD Davenport',
  description: "I built Nerve Center to run my own work. See its agent tree, a replayed day, how work flows, and the tools I open-sourced.",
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
