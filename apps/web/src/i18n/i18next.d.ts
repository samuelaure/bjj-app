import 'i18next';
import type { resources } from './index';

// Typed keys: t('misspelled.key') is a compile error, not a blank label in production.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    resources: (typeof resources)['es'];
  }
}
