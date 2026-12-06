import type { Metadata } from 'next';
import { Dashboard } from '@/components/dashboard';

export const metadata: Metadata = { title: 'Workspace' };

export default function WorkspacePage() {
  return <Dashboard />;
}
