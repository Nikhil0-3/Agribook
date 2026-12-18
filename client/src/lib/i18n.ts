import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { apiClient } from '../api/client';
import en from '../locales/en.json';
import hi from '../locales/hi.json';
import mr from '../locales/mr.json';
import { useAuthStore } from '../stores/authStore';
import { APP_NAME } from './brand';

export type AppLanguage = 'en' | 'mr' | 'hi';

export function normalizeAppLanguage(lang?: string | null): AppLanguage {
  if (!lang) return 'en';
  if (lang.startsWith('mr')) return 'mr';
  if (lang.startsWith('hi')) return 'hi';
  return 'en';
}

const LANG_STORAGE_KEY = 'krishios_lang';

const savedLang =
  typeof window !== 'undefined' ? window.localStorage.getItem(LANG_STORAGE_KEY) : null;
const isPublicLanding =
  typeof window !== 'undefined' && window.location.pathname === '/';
const initialLang: AppLanguage = savedLang
  ? normalizeAppLanguage(savedLang)
  : isPublicLanding
    ? 'mr'
    : 'en';

function syncDocumentLang(lang: string): void {
  if (typeof document !== 'undefined') {
    const normalized = normalizeAppLanguage(lang);
    document.documentElement.lang =
      normalized === 'mr' ? 'mr-IN' : normalized === 'hi' ? 'hi-IN' : 'en';
  }
}

syncDocumentLang(initialLang);

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    mr: { translation: mr },
    hi: { translation: hi }
  },
  lng: initialLang,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
    defaultVariables: {
      appName: APP_NAME
    }
  }
});

i18n.on('languageChanged', syncDocumentLang);

export async function setAppLanguage(lang: AppLanguage): Promise<void> {
  const normalized = normalizeAppLanguage(lang);
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(LANG_STORAGE_KEY, normalized);
  }
  await i18n.changeLanguage(normalized);
  syncDocumentLang(normalized);

  const state = useAuthStore.getState();
  if (state.user && state.accessToken) {
    useAuthStore.setState({
      user: { ...state.user, language: normalized }
    });
    await apiClient.patch('/auth/me', { language: normalized }).catch(() => undefined);
  }
}

export default i18n;
