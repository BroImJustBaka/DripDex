import './globals.css';
import type { Metadata, Viewport } from 'next';
import { Instrument_Serif, Plus_Jakarta_Sans } from 'next/font/google';

const serif = Instrument_Serif({
  weight: '400',
  style: ['normal', 'italic'],
  subsets: ['latin'],
  variable: '--font-serif',
});

const sans = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-sans' });

export const metadata: Metadata = {
  title: 'DripDex',
  description: 'El archivo de tu guardarropa: prendas, outfits y costo por uso.',
  applicationName: 'DripDex',
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-touch-icon.png',
  },
  appleWebApp: { capable: true, title: 'DripDex' },
};

export const viewport: Viewport = { themeColor: '#F7F6F2', viewportFit: 'cover' };

const registerWorker =
  "if('serviceWorker' in navigator&&location.hostname!=='localhost')window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}))";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-MX" className={`${serif.variable} ${sans.variable}`}>
      <body>
        {children}
        <script dangerouslySetInnerHTML={{ __html: registerWorker }} />
      </body>
    </html>
  );
}
