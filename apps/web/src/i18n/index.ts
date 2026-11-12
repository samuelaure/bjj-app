import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import es from './es/common.json';

// Spanish only for now. Adding a language = a new folder with the same keys + one line here.
export const resources = { es: { common: es } } as const;

void i18n.use(initReactI18next).init({
  resources,
  lng: 'es',
  fallbackLng: 'es',
  defaultNS: 'common',
  interpolation: { escapeValue: false },
});

export default i18n;
