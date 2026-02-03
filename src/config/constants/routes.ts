import { Metadata } from 'next';
import { JUKI_SERVICE_V2_URL } from './settings';

export const DEFAULT_METADATA: Metadata = {
  title: {
    template: 'Juki Judge | %s',
    default: 'Juki Judge',
  },
  description: 'Juki Judge is designed to make people improve their programming skills',
  applicationName: 'Juki Judge',
  keywords: [ 'Juki Judge' ],
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  openGraph: {
    type: 'website',
    title: 'Juki Judge',
    description: 'Juki Judge is designed to make people improve their programming skills',
    siteName: 'Juki Judge',
    url: 'https://judge.juki.app',
    images: [
      {
        url: 'https://images.juki.pub/assets/juki-judge-court.png',
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: 'Juki Judge',
    description: 'Juki Judge is designed to make people improve their programming skills',
    // siteId: '1467726470533754880',
    creator: '@oscar_gauss',
    // creatorId: '1467726470533754880',
    images: [ 'https://images.juki.pub/assets/juki-judge-court.png' ], // Must be an absolute URL
  },
  verification: {
    google: 'google',
    yandex: 'yandex',
    yahoo: 'yahoo',
    other: {
      me: [ 'oscargauss@juki.app', 'https://www.oscargauss.com' ],
    },
  },
  appleWebApp: {
    capable: true,
    title: 'Juki Judge',
    statusBarStyle: 'default',
    startupImage: [
      '/icons/apple-touch-icon.png',
      // {
      //   url: '/assets/startup/apple-touch-startup-image-1536x2008.png',
      //   media: '(device-width: 768px) and (device-height: 1024px)',
      // },
    ],
  },
};

export const API = {
  EXCALIDRAW: {
    CREATE: () => {
      return `${JUKI_SERVICE_V2_URL}/excalidraw`;
    },
    DATA: (excalidrawKey: string) => {
      return `${JUKI_SERVICE_V2_URL}/excalidraw/${excalidrawKey}/data`;
    },
  },
};
