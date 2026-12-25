export type AccessInfo = { mode: 'private' | 'public'; privateBeta: boolean };

export type SteamUser = {
  steamid: string;
  personaName: string;
  avatarUrl: string | null;
  profileUrl: string;
  countryCode: string | null;
  accountCreated: number | null;
  personaState: number;
  gameExtraInfo: string | null;
  gameId: string | null;
  lastLogOff: number | null;
  communityVisibility: number;
};

export type Game = {
  appid: number;
  name: string;
  playtimeMinutes: number;
  playtime2Weeks: number;
  lastPlayed: number;
  iconUrl: string | null;
  coverUrl: string;
  cardUrl: string;
  heroUrl: string;
  headerUrl: string;
  reviewLabel?: string | null;
  reviewPct?: number | null;
  reviewCount?: number | null;
  rank?: number;
};

export type MePayload = {
  ok: true;
  authenticated: boolean;
  access: AccessInfo;
  user?: SteamUser;
};

export type HomePayload = {
  ok: true;
  user: SteamUser | null;
  access: AccessInfo;
  stats: {
    totalGames: number;
    playedGames: number;
    totalMinutes: number;
    totalHours: number;
    topGame: { appid: number; name: string; hours: number } | null;
    recentCount: number;
  };
  recent: Game[];
  top: Game[];
  generatedAt: number;
};

export type LibraryPayload = {
  ok: true;
  totalGames: number;
  totalMinutes: number;
  games: Game[];
  generatedAt: number;
};

export type Achievement = {
  apiname: string;
  name: string;
  description: string;
  hidden: boolean;
  icon: string | null;
  iconGray: string | null;
  globalPercent: number | null;
  groupId: number;
  groupName: string;
  achieved: boolean;
  unlocktime: number | null;
};

export type GameAchievements = {
  available: boolean;
  private?: boolean;
  reason?: string | null;
  earned: number;
  total: number;
  percent: number;
  items: Achievement[];
  groups: { groupId: number; name: string; dlcAppid: number; order: number }[];
};

export type GameDetail = Game & {
  summary: string;
  about: string;
  genres: string[];
  releaseDate: string | null;
  comingSoon: boolean;
  developers: string[];
  publishers: string[];
  website: string | null;
  screenshots: string[];
  steamUrl: string;
};

export type GamePayload = {
  ok: true;
  game: GameDetail;
  achievements: GameAchievements;
  generatedAt: number;
};

export type Friend = {
  steamid: string;
  personaName: string;
  avatarUrl: string | null;
  profileUrl: string;
  personaState: number;
  gameExtraInfo: string | null;
  gameId: string | null;
  lastLogOff: number | null;
};

export type FriendsPayload = {
  ok: true;
  private: boolean;
  friends: Friend[];
  generatedAt: number;
};

export class ApiError extends Error {
  status: number;
  code: string | null;
  constructor(message: string, status: number, code: string | null = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'include',
      ...init,
      headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers || {}) },
    });
  } catch {
    throw new ApiError('network_error', 0, 'network_error');
  }
  let data: any = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok || data?.ok === false) {
    const error = new ApiError(String(data?.error || `HTTP ${res.status}`), res.status, data?.code || null);
    if (res.status === 401) window.dispatchEvent(new CustomEvent('guire:unauthorized'));
    throw error;
  }
  return data as T;
}

export const api = {
  me: () => apiFetch<MePayload>('/api/me'),
  home: () => apiFetch<HomePayload>('/api/home'),
  library: () => apiFetch<LibraryPayload>('/api/library'),
  game: (appid: number) => apiFetch<GamePayload>(`/api/games/${appid}`),
  friends: () => apiFetch<FriendsPayload>('/api/friends'),
  logout: () => apiFetch<{ ok: true }>('/api/auth/logout', { method: 'POST' }),
};
