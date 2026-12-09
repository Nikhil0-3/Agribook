import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { apiClient } from '../api/client';
import en from '../locales/en.json';
import mr from '../locales/mr.json';
import { useAuthStore } from '../stores/authStore';
import { APP_NAME } from './brand';

const LANG_STORAGE_KEY = 'krishios_lang';

const savedLang =
  typeof window !== 'undefined' ? window.localStorage.getItem(LANG_STORAGE_KEY) : null;
const initialLang = savedLang === 'mr' || savedLang === 'en' ? savedLang : 'mr';

function syncDocumentLang(lang: string): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang === 'mr' ? 'mr-IN' : 'en';
  }
}

syncDocumentLang(initialLang);

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    mr: { translation: mr }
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

export async function setAppLanguage(lang: 'en' | 'mr'): Promise<void> {
  await i18n.changeLanguage(lang);
  syncDocumentLang(lang);
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  }

  const state = useAuthStore.getState();
  if (state.user && state.accessToken) {
    useAuthStore.setState({
      user: { ...state.user, language: lang }
    });
    await apiClient.patch('/auth/me', { language: lang }).catch(() => undefined);
  }
}

export default i18n;
