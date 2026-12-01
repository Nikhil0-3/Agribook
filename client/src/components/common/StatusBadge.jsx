import React from 'react';

export const StatusBadge = ({ status }) => {
  let badgeClass = 'badge-amber';
  let text = status;
  
  const s = (status || '').toLowerCase();
  
  if (s === 'active' || s === 'safe' || s === 'settled' || s === 'healthy') {
    badgeClass = 'badge-green';
  } else if (s === 'closed' || s === 'locked' || s === 'rose' || s === 'danger') {
    badgeClass = 'badge-rose';
  }
  
  return (
    <span className={`badge ${badgeClass}`}>
      {text}
    </span>
  );
};
