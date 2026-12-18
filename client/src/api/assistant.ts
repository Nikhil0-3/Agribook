import { ApiClientError, useAuthStore } from '../stores/authStore';
import { apiClient } from './client';

export interface AssistantExpenseDraft {
  cycle_id: string;
  cycle_label: string;
  category_id: string;
  category_name: string;
  amount_rupees: number;
  amount_paise: number;
  expense_date: string;
  description: string;
}

export interface AssistantSaleDraft {
  cycle_id: string;
  cycle_label: string;
  buyer_name: string;
  quantity: number;
  unit: 'kg' | 'quintal' | 'tonne' | 'dozen';
  rate_rupees: number;
  rate_paise: number;
  sale_date: string;
}

export type AssistantWriteProposal =
  | { action: 'addExpense'; draft: AssistantExpenseDraft }
  | { action: 'recordSale'; draft: AssistantSaleDraft };

export interface AssistantQueryResponse {
  mode: 'rule' | 'advice' | 'fallback' | 'forward_llm';
  matched: boolean;
  intent: string | null;
  tool_name: string | null;
  answer: string;
  has_data: boolean;
  data: Record<string, unknown> | null;
  suggestions: string[];
  llm_available: boolean;
}

export async function askAssistantQuery(params: {
  question: string;
  lang?: 'en' | 'mr' | 'hi';
}): Promise<AssistantQueryResponse> {
  const res = await apiClient.post<{ data: AssistantQueryResponse }>('/assistant/query', {
    question: params.question,
    lang: params.lang
  });
  return res.data.data;
}

export type AssistantStreamCallbackEvent =
  | { type: 'tool'; name: string; args: Record<string, unknown> }
  | { type: 'proposal'; proposal: AssistantWriteProposal }
  | { type: 'delta'; text: string }
  | { type: 'done'; tools_called: string[]; outcome: string }
  | { type: 'error'; code: string; message: string };

export async function askAssistantStream(params: {
  question: string;
  signal: AbortSignal;
  onEvent: (event: AssistantStreamCallbackEvent) => void;
}): Promise<void> {
  const token = useAuthStore.getState().accessToken;
  const baseUrl = String(apiClient.defaults.baseURL || '/api/v1').replace(/\/+$/, '');
  const url = `${baseUrl}/assistant/ask`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify({ question: params.question }),
    signal: params.signal
  });

  if (!response.ok) {
    let code = 'ASSISTANT_ERROR';
    let message = 'Unable to reach assistant.';
    let fields: Record<string, string> = {};
    try {
      const payload = (await response.json()) as {
        error?: { code?: string; message?: string; fields?: Record<string, string> };
      };
      if (payload?.error?.code) code = payload.error.code;
      if (payload?.error?.message) message = payload.error.message;
      if (payload?.error?.fields) fields = payload.error.fields;
    } catch {
      // ignore invalid JSON error payload
    }
    throw new ApiClientError(code, message, fields, response.status);
  }

  if (!response.body) {
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;
    try {
      const parsed = JSON.parse(dataLines.join('\n')) as AssistantStreamCallbackEvent;
      params.onEvent(parsed);
    } catch {
      // Ignore malformed SSE frames
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let separatorIndex = buffer.indexOf('\n\n');
    while (separatorIndex !== -1) {
      const frame = buffer.slice(0, separatorIndex);
      buffer = buffer.slice(separatorIndex + 2);
      if (frame.trim()) {
        dispatchBlock(frame);
      }
      separatorIndex = buffer.indexOf('\n\n');
    }
  }

  if (buffer.trim()) {
    dispatchBlock(buffer);
  }
}
