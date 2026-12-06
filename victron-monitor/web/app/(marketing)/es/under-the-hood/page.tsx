import type { Metadata } from 'next';
import { ChecksPage } from '../../under-the-hood/ChecksPage';

export const metadata: Metadata = {
  title: 'Por dentro',
  description:
    'Qué lee VRM Monitor de Victron VRM y de datos de clima y sol, qué calcula, pronostica y escribe con IA, y cada alerta y chequeo de equipos que hace sobre un sistema Victron.',
  alternates: {
    canonical: '/es/under-the-hood',
    languages: { 'en-US': '/under-the-hood', 'es-CR': '/es/under-the-hood', 'x-default': '/under-the-hood' },
  },
};

export default function AlertsAndChecksPageEs() {
  return <ChecksPage lang="es" />;
}
