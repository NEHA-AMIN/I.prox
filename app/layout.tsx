import './globals.css';
import type { Metadata } from 'next';
import { Inter } from 'next/font/google';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'i.prox — Live Proximity Map',
  description: 'See everyone around you in real time. Go public, share your spot, connect.',
  viewport: {
    width: 'device-width',
    initialScale: 1,
    maximumScale: 1,
    userScalable: false,
    viewportFit: 'cover',
  },
  themeColor: '#0a0e14',
  openGraph: {
    title: 'i.prox',
    description: 'Real-time proximity map for live events.',
  },
  twitter: {
    card: 'summary',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'i.prox',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className={`${inter.className} bg-background text-foreground overflow-hidden`}>
        {children}
      </body>
    </html>
  );
}
