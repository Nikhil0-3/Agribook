import React from 'react';

export const CrossFilter = ({ filters, onChange, plots = [], categories = [] }) => {
  const handleChange = (key, value) => {
    onChange({ ...filters, [key]: value });
  };

  return (
    <div className="glass-card filter-bar" style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '2rem', padding: '1rem' }}>
      <select 
        className="form-select" 
        style={{ width: 'auto', minWidth: '150px' }}
        value={filters.timeframe || ''} 
        onChange={e => handleChange('timeframe', e.target.value)}
      >
        <option value="7d">Last 7 Days</option>
        <option value="30d">Last 30 Days</option>
        <option value="90d">Last 90 Days</option>
        <option value="1y">Last Year</option>
        <option value="all">All Time</option>
      </select>
      
      <select 
        className="form-select" 
        style={{ width: 'auto', minWidth: '150px' }}
        value={filters.plot_id || ''} 
        onChange={e => handleChange('plot_id', e.target.value)}
      >
        <option value="">All Plots</option>
        {plots.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>

      <select 
        className="form-select" 
        style={{ width: 'auto', minWidth: '150px' }}
        value={filters.category_id || ''} 
        onChange={e => handleChange('category_id', e.target.value)}
      >
        <option value="">All Categories</option>
        {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </div>
  );
};
