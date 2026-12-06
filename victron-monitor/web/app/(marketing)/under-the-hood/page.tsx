import type { Metadata } from 'next';
import { ChecksPage } from './ChecksPage';

export const metadata: Metadata = {
  title: 'Under the hood',
  description:
    'What VRM Monitor reads from Victron VRM, weather and solar data, what it calculates, forecasts and writes with AI, and every alert and equipment check it runs on a Victron system.',
  alternates: {
    canonical: '/under-the-hood',
    languages: { 'en-US': '/under-the-hood', 'es-CR': '/es/under-the-hood', 'x-default': '/under-the-hood' },
  },
};

export default function AlertsAndChecksPage() {
  return <ChecksPage lang="en" />;
}
