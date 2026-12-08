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

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    mr: { translation: mr }
  },
  lng: savedLang === 'mr' || savedLang === 'en' ? savedLang : 'en',
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
    defaultVariables: {
      appName: APP_NAME
    }
  }
});

export async function setAppLanguage(lang: 'en' | 'mr'): Promise<void> {
  await i18n.changeLanguage(lang);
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
