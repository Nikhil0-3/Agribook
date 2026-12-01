import { useState, useCallback } from 'react';
import { apiClient } from '../api/client';

function normalizeEndpoint(endpoint) {
  if (endpoint.startsWith('/api/v1/')) {
    return endpoint.slice('/api/v1'.length);
  }
  if (endpoint.startsWith('/api/')) {
    return endpoint.slice('/api'.length);
  }
  return endpoint;
}

export const useApi = () => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const request = useCallback(async (endpoint, options = {}) => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiClient.request({
        url: normalizeEndpoint(endpoint),
        method: options.method || 'GET',
        data: options.data,
        headers: options.headers
      });
      const payload = response.data;
      const unwrapped = payload && typeof payload === 'object' && 'data' in payload ? payload.data : payload;
      setLoading(false);
      return unwrapped;
    } catch (err) {
      const errorMessage = err?.message || 'Request failed';
      setError(errorMessage);
      setLoading(false);
      throw err;
    }
  }, []);

  return {
    get: (url, opts) => request(url, { ...opts, method: 'GET' }),
    post: (url, body, opts) => request(url, { ...opts, method: 'POST', data: body }),
    put: (url, body, opts) => request(url, { ...opts, method: 'PUT', data: body }),
    del: (url, opts) => request(url, { ...opts, method: 'DELETE' }),
    loading,
    error,
    setError
  };
};
