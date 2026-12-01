import React from 'react';

export const Alert = ({ type = 'info', children, className = '' }) => {
  const typeClass = `alert-${type}`;
  let icon = 'ℹ️';
  if (type === 'warning') icon = '⚠️';
  if (type === 'danger') icon = '🚨';
  if (type === 'success') icon = '✅';

  return (
    <div className={`alert ${typeClass} ${className}`}>
      <span>{icon}</span>
      <div>{children}</div>
    </div>
  );
};
