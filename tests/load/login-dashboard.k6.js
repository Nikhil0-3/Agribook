import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4179';
const loginDuration = new Trend('login_duration', true);
const dashboardDuration = new Trend('dashboard_duration', true);

export const options = {
  stages: [
    { duration: '5s', target: 5 },
    { duration: '15s', target: 15 },
    { duration: '5s', target: 0 }
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    login_duration: ['p(95)<2500'],
    dashboard_duration: ['p(95)<500']
  }
};

export default function () {
  const loginRes = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ phone: '9800000001', pin: '1234' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  loginDuration.add(loginRes.timings.duration);

  const loginOk = check(loginRes, {
    'login returns 200': (r) => r.status === 200,
    'login returns access token': (r) => Boolean(r.json('data.token'))
  });

  if (loginOk) {
    const token = loginRes.json('data.token');
    const dashRes = http.get(`${BASE_URL}/api/v1/dashboard`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    dashboardDuration.add(dashRes.timings.duration);

    check(dashRes, {
      'dashboard returns 200': (r) => r.status === 200,
      'dashboard has summary': (r) => Boolean(r.json('data.summary'))
    });
  }

  sleep(0.2);
}
