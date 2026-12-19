import type { Project } from './types';

const API = import.meta.env.VITE_API_BASE || '';

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data?.error === 'string' ? data.error : `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data as T;
}

export type ApiHealth = {
  ok: boolean;
  captureProvider: string;
  cloudBrowser: boolean;
  localBrowser: boolean;
  geminiConfigured?: boolean;
  groqConfigured?: boolean;
  workersAiConfigured?: boolean;
  speechifyConfigured?: boolean;
  usage?: { dailyLimit:number; dailyUsed:number; dailyRemaining:number; monthlyCharacterBudget:number; monthlyCharactersUsed:number; monthlyCharactersRemaining:number; periodTimezone:string };
  aiConfigured?: boolean;
  aiProvider?: string;
  ttsProvider?: string;
  ttsConfigured: boolean;
  mp4Conversion: boolean;
  dailyLimitNote?: string;
};

export async function getApiHealth(): Promise<ApiHealth> {
  return request<ApiHealth>('/health');
}

export async function analyzeProject(input: {
  repoUrl: string;
  siteUrl: string;
  description: string;
}): Promise<Partial<Project>> {
  return request('/analyze', input);
}

export async function captureSite(input: {
  siteUrl: string;
  paths?: string[];
}): Promise<{ screenshots: Project['screenshots']; siteImages?: NonNullable<Project['siteImages']>; warning?: string; siteNotes?: string[] }> {
  return request('/capture', input);
}

export async function generateScript(input: {
  name: string;
  summary: string;
  problem?: string;
  solution?: string;
  audience?: string;
  features: string[];
  description: string;
  screenshots?: Array<Pick<Project['screenshots'][number], 'url' | 'title' | 'description'>>;
}): Promise<{ script: string; aiGenerated?: boolean; aiProvider?: string; characters?: number; fallbackUsed?: boolean }> {
  return request('/script', input);
}

export type SpeechMark = { type?: string; value?: string; start_time?: number; end_time?: number };
export type SpeechMarks = { chunks?: SpeechMark[]; start_time?: number; end_time?: number };
export type SpeechifyVoice = { id: string; name: string; locale: string; gender: string; previewAudio?: string };

export async function getVoices(): Promise<SpeechifyVoice[]> {
  const result = await request<{ voices: SpeechifyVoice[] }>('/voices');
  return result.voices || [];
}

export async function generateVoice(input: { script: string; voice?: string; language?: string; style?: string }): Promise<{ audio: string; mimeType: string; model: string; provider?: string; voice?: string; billableCharacters?: number; speechMarks?: SpeechMarks; durationMs?: number; requestId?: string; usage?: ApiHealth['usage'] }> {
  return request('/tts', input);
}


export async function convertVideo(blob: Blob): Promise<Blob> {
  const base64 = await blobToBase64(blob);
  const result = await request<{ video: string; mimeType: string }>('/convert', {
    video: base64,
    mimeType: blob.type || 'video/webm',
  });
  const binary = atob(result.video);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: result.mimeType || 'video/mp4' });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the rendered video.'));
    reader.onload = () => {
      const value = String(reader.result || '');
      const comma = value.indexOf(',');
      if (comma < 0) reject(new Error('The rendered video could not be encoded.'));
      else resolve(value.slice(comma + 1));
    };
    reader.readAsDataURL(blob);
  });
}

export function apiConfigured(): boolean {
  return Boolean(API || location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname.endsWith('.workers.dev') || location.hostname.endsWith('.pages.dev'));
}
