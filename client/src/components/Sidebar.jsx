import React from 'react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { hasCapability } from '../lib/permissions';
import { useAuthStore } from '../stores/authStore';

export const Sidebar = ({ isOpen, setMenuOpen }) => {
  const { t } = useTranslation();
  const capabilities = useAuthStore((s) => s.capabilities);

  const links = [
    { to: '/', label: t('nav.dashboard'), icon: '🏠', capability: 'report.read' },
    { to: '/plots', label: t('nav.plots'), icon: '🏞️', capability: 'cycle.read' },
    { to: '/crops', label: t('nav.crops'), icon: '🌱', capability: 'cycle.read' },
    { to: '/workers', label: t('nav.workers'), icon: '👷', capability: 'worker.read' },
    { to: '/attendance', label: t('nav.attendance'), icon: '📅', capability: 'attendance.read' },
    { to: '/expenses', label: t('nav.expenses'), icon: '💸', capability: 'expense.read' },
    { to: '/payments', label: t('nav.payments'), icon: '💳', capability: 'worker.read' },
    { to: '/market', label: t('nav.market'), icon: '📈', capability: 'sale.read' },
    { to: '/weather', label: t('nav.weather'), icon: '🌦️', capability: 'cycle.read' }
  ];

  const visibleLinks = links.filter((link) => hasCapability(capabilities, link.capability));

  return (
    <aside className={`sidebar ${isOpen ? 'open' : ''}`}>
      <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border-glass)', display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <img
          src="/brand/logo-mark.png"
          alt={t('app.title')}
          style={{ width: '24px', height: '24px', objectFit: 'contain', flexShrink: 0 }}
        />
        <div>
          <h2 style={{ margin: 0, background: 'linear-gradient(90deg, var(--accent-green), var(--accent-emerald))', WebkitBackgroundClip: 'text', color: 'transparent', fontSize: '1.5rem', fontWeight: 700 }}>
            {t('app.title')}
          </h2>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>v2.0</span>
        </div>
      </div>
      <nav style={{ padding: '0.75rem 0', display: 'flex', flexDirection: 'column', gap: '0.25rem', overflowY: 'auto', maxHeight: 'calc(100vh - 80px)' }}>
        {visibleLinks.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.to === '/'}
            onClick={() => setMenuOpen(false)}
            className="sidebar-link"
            style={({ isActive }) => ({
              padding: '0.75rem 1.25rem',
              color: isActive ? '#ffffff' : 'var(--text-secondary)',
              textDecoration: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              fontSize: '0.95rem',
              fontWeight: isActive ? 600 : 400,
              background: isActive ? 'var(--bg-glass)' : 'transparent',
              borderLeft: isActive ? '4px solid var(--accent-green)' : '4px solid transparent',
              transition: 'all var(--transition-fast)'
            })}
          >
            <span style={{ fontSize: '1.2rem' }}>{link.icon}</span> {link.label}
          </NavLink>
        ))}
      </nav>
    </aside>
  );
};
