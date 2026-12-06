import type { Metadata } from 'next';
import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import '@fontsource/ibm-plex-mono/500.css';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Runway Relay — Treasury on your terms', template: '%s · Runway Relay' },
  description: 'A governed treasury workspace for teams that pay onchain. Monitor reserves, review funding proposals, and settle with a human signature.',
  applicationName: 'Runway Relay',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><a href="#main" className="skip-link">Skip to content</a>{children}</body></html>;
}
