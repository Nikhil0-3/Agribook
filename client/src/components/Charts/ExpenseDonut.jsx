import React from 'react';
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js';
import { Doughnut } from 'react-chartjs-2';
import { Card } from '../common/Card';

ChartJS.register(ArcElement, Tooltip, Legend);

export const ExpenseDonut = ({ data, title = 'Expense Breakdown' }) => {
  const chartData = {
    labels: data.map(d => d.label),
    datasets: [
      {
        data: data.map(d => d.value),
        backgroundColor: data.map(d => d.color || '#10b981'),
        borderColor: 'rgba(10, 10, 15, 1)',
        borderWidth: 2,
      },
    ],
  };

  const options = {
    responsive: true,
    cutout: '75%',
    plugins: {
      legend: { position: 'right', labels: { color: '#a1a1aa', usePointStyle: true, boxWidth: 8 } },
      tooltip: {
        backgroundColor: 'rgba(10, 10, 15, 0.9)',
        titleColor: '#e4e4e7',
        bodyColor: '#a1a1aa',
        borderColor: 'rgba(255,255,255,0.08)',
        borderWidth: 1
      },
    },
  };

  return (
    <Card title={title}>
      <div style={{ height: '250px', display: 'flex', justifyContent: 'center' }}>
        <Doughnut data={chartData} options={options} />
      </div>
    </Card>
  );
};
