import React from 'react';

export const LoadingSkeleton = ({ count = 1, height = '100px', className = '' }) => {
  return (
    <>
      {Array.from({ length: count }).map((_, i) => (
        <div 
          key={i} 
          className={`loading-skeleton ${className}`} 
          style={{ height, marginBottom: '1rem', width: '100%' }}
        />
      ))}
    </>
  );
};
