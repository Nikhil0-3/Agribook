import React from 'react';
import { Card } from '../common/Card';

export const PartnerGauge = ({ amount = 0, partnerName = 'Partner' }) => {
  const isPositive = amount > 0;
  const isNegative = amount < 0;
  
  let statusText = 'Settled';
  let color = 'var(--text-muted)';
  let glow = 'none';

  if (isPositive) {
    statusText = `Admin owes ${partnerName}`;
    color = 'var(--accent-green)';
    glow = 'var(--shadow-glow-green)';
  } else if (isNegative) {
    statusText = `${partnerName} owes Admin`;
    color = 'var(--accent-rose)';
    glow = 'var(--shadow-glow-rose)';
  }

  const absAmount = Math.abs(amount);

  return (
    <Card className="gauge-widget" style={{ textAlign: 'center' }}>
      <h4 style={{ color: 'var(--text-secondary)', marginBottom: '1rem', margin: 0 }}>Partner Equity</h4>
      <div 
        style={{ 
          width: '150px', height: '150px', borderRadius: '50%', margin: '0 auto', 
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          border: `4px solid ${color}`,
          boxShadow: glow,
          background: 'var(--bg-secondary)'
        }}
      >
        <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          ₹{absAmount.toLocaleString('en-IN')}
        </div>
      </div>
      <div style={{ marginTop: '1rem', color, fontWeight: 500 }}>
        {statusText}
      </div>
    </Card>
  );
};
