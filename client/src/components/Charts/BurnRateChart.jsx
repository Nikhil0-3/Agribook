import React from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { Card } from '../common/Card';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

export const BurnRateChart = ({ data, title = 'Burn Rate' }) => {
  const chartData = {
    labels: data.map(d => d.month),
    datasets: [
      {
        fill: true,
        label: 'Expenses (₹)',
        data: data.map(d => d.amount),
        borderColor: '#f43f5e',
        backgroundColor: 'rgba(244, 63, 94, 0.1)',
        tension: 0.4,
      }
    ]
  };

  const options = {
    responsive: true,
    plugins: {
      legend: { display: false },
      tooltip: {
        mode: 'index',
        intersect: false,
        backgroundColor: 'rgba(10, 10, 15, 0.9)',
        titleColor: '#e4e4e7',
        bodyColor: '#a1a1aa',
        borderColor: 'rgba(255,255,255,0.08)',
        borderWidth: 1
      },
    },
    scales: {
      y: {
        grid: { color: 'rgba(255,255,255,0.05)' },
        ticks: { color: '#a1a1aa' }
      },
      x: {
        grid: { display: false },
        ticks: { color: '#a1a1aa' }
      }
    }
  };

  return (
    <Card title={title}>
      <Line options={options} data={chartData} />
    </Card>
  );
};
