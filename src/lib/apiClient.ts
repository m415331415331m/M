let inMemoryBearerToken: string | null = null;

export function setInMemoryToken(token: string | null): void {
  inMemoryBearerToken = token;
}

export function getInMemoryToken(): string | null {
  return inMemoryBearerToken;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemoryBearerToken) {
    headers['Authorization'] = `Bearer ${inMemoryBearerToken}`;
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await response.json().catch(() => ({}))) as T & { error?: string; errorAr?: string };
  if (!response.ok) {
    throw new Error(data.errorAr || data.error || `HTTP ${response.status}`);
  }
  return data;
}

export async function uploadFileToApi(file: File, entityType = 'GENERAL'): Promise<{ fileUrl: string }> {
  const dataBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });

  return apiRequest<{ fileUrl: string }>('/api/uploads', {
    method: 'POST',
    body: {
      filename: file.name,
      dataBase64,
      entityType,
    },
  });
}

export function subscribeRealtimeEvents(onEvent: (eventName: string, payload: Record<string, unknown>) => void): () => void {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const tokenQuery = inMemoryBearerToken ? `?token=${encodeURIComponent(inMemoryBearerToken)}` : '';
  const wsUrl = `${protocol}//${window.location.host}/ws${tokenQuery}`;
  let socket: WebSocket | null = null;
  let closed = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (closed) return;
    socket = new WebSocket(wsUrl);
    socket.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data as string) as { event?: string; payload?: Record<string, unknown> };
        if (parsed.event && parsed.event !== 'connected') {
          onEvent(parsed.event, parsed.payload ?? {});
        }
      } catch {
        // Ignore malformed frame
      }
    };
    socket.onclose = () => {
      if (!closed) {
        retryTimer = setTimeout(connect, 3500);
      }
    };
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (socket) socket.close();
  };
}
