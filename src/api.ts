const TOKEN_KEY = "omzig.token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage blocked (private mode): the profile lasts for this page load only.
  }
}

const ADMIN_KEY = "omzig.admin";

/** This device's admin session, if it logged in with the admin password. */
export function getAdminToken(): string | null {
  try {
    return localStorage.getItem(ADMIN_KEY);
  } catch {
    return null;
  }
}

export function setAdminToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(ADMIN_KEY, token);
    else localStorage.removeItem(ADMIN_KEY);
  } catch {
    // Storage blocked: the session lasts for this page load only.
  }
  window.dispatchEvent(new Event("omzig-admin"));
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers["x-omzig-token"] = token;
  const adminToken = getAdminToken();
  if (adminToken) headers["x-omzig-admin"] = adminToken;
  const form = body instanceof FormData;
  if (body !== undefined && !form) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : form ? body : JSON.stringify(body), signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, "offline", "Can't reach Omzig. Check that you're on the same Wi-Fi as the host.");
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const error = data?.error ?? {};
    throw new ApiError(res.status, error.code ?? "unknown", error.message ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export type Profile = {
  id: number;
  nickname: string;
  xp: number;
  streak: number;
  lastStudyDay: string | null;
  recoveryCode: string | null;
};

export type Health = { ok: boolean; ai: { configured: boolean } };

export type Level = { level: number; into: number; needed: number };

export type DeckSummary = {
  id: number;
  title: string;
  sourceLabel: string;
  visibility: "private" | "friends" | "everyone";
  owner: string;
  mine: boolean;
  questionCount: number;
  createdAt: string;
};

export type Home = { profile: Profile; level: Level; dueCount: number; decks: DeckSummary[]; leaderboard: LeaderboardRow[] };

export type Person = { id: number; nickname: string };
export type Friend = Person & { xp: number; streak: number };
export type FriendsData = { friends: Friend[]; incoming: Person[]; outgoing: Person[] };
export type LeaderboardRow = { id: number; nickname: string; weekXp: number; streak: number; me: boolean };

export type QuestionType = "mcq" | "true_false" | "fill" | "short";
export type Question = {
  id: number;
  type: QuestionType;
  prompt: string;
  choices: string[];
  answer: string;
  acceptedAnswers: string[];
  explanation: string;
  sourceQuote: string;
  flagged: boolean;
};
export type DeckDetail = {
  deck: {
    id: number;
    title: string;
    sourceLabel: string;
    visibility: DeckSummary["visibility"];
    owner: string;
    mine: boolean;
    canEdit: boolean;
    createdAt: string;
    sharedWith?: number[];
  };
  questions: Question[];
};

export type AiAllowance = { ok: true } | { ok: false; code: string; message: string };
export type AiStatus = {
  configured: boolean;
  maxInputChars: number;
  generate: AiAllowance;
  grade: AiAllowance;
  explain: AiAllowance;
};

export type AdminData = {
  decks: Array<{ id: number; title: string; owner: string; visibility: "private" | "friends" | "everyone"; questions: number }>;
  devices: Array<{
    id: number;
    nickname: string;
    xp: number;
    streak: number;
    lastSeenAt: string;
    recoveryCode: string | null;
    aiBlocked: boolean;
    aiToday: { calls: number; inputTokens: number; outputTokens: number; limitReached: boolean };
  }>;
  aiToday: { calls: number; inputTokens: number; outputTokens: number; usd: number };
};
