import React from 'react';

export const Button = ({ children, variant = 'primary', loading = false, className = '', ...props }) => {
  return (
    <button 
      className={`btn btn-${variant} ${className}`} 
      disabled={loading || props.disabled}
      {...props}
    >
      {loading ? 'Loading...' : children}
    </button>
  );
};
