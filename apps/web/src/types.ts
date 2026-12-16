import type { LibraryItem } from '@hollyplay/contracts';
export type Artwork = 'cover' | 'hero' | 'logo';
type Translation = {
  title?: string;
  summary?: string;
  originalCover?: boolean;
  textLogo?: boolean;
  caption?: string;
};
export type Game = LibraryItem &
  Partial<Record<Artwork, string | null>> & {
    launchTitle: string;
    instance?: string;
    hostId?: number;
    appId?: number;
    originalCover?: string;
    year?: number;
    rating?: number;
    genres?: string[];
    saveMode?: 'shared' | 'profile' | 'owner';
    artists?: Record<string, string>;
    igdbId?: number;
    steamGridId?: number;
    summaryLanguage?: string;
    summary?: string;
    developer?: string;
    coverCaption?: string;
    translations?: Record<string, Translation>;
    artwork?: Record<string, Partial<Record<Artwork, string>>>;
  };
export type Person = {
  id: number;
  email: string;
  name?: string | null;
  picture?: string | null;
  created?: number;
  status: 'active' | 'blocked' | 'pending';
};
export type Account = Person & { name: string; admin: boolean };
export type Seat = {
  protectedDesktop?: boolean;
  observer?: boolean;
  watching?: boolean;
  mine?: boolean;
  busy?: boolean;
  canEnd?: boolean;
  launching?: boolean;
  revision?: string;
  live?: boolean;
  state: string;
  player?: string | null;
  playerId?: number;
  email?: string;
  connectedAt?: number;
  picture?: string | null;
  title?: string | null;
  clients?: number | null;
  hostId?: number;
  appId?: number;
};
export type Translate = (key: string, values?: Record<string, string | number>) => string;
declare global {
  interface Window {
    HollyLocale: { t: Translate; language: string; locale: string; localize: (node: Document) => void };

    hpLaunch: {
      open: boolean;
      closing: boolean;
      game?: Launch;
      hide: (fade?: boolean) => void;
      control: (key: string) => void;
      status: (msg: string, failed?: boolean, action?: () => void, label?: string) => void;
      show: (game: Partial<Launch>, onClose?: () => void) => void;
      paint: (game: Partial<Launch>) => void;
    };
  }
}
export type Launch = Pick<Game, 'id' | 'title' | 'hero' | 'cover' | 'hostId' | 'appId' | 'instance'> & {
  started?: number;
  language?: string;
};
export interface AudioLayer {
  base?: AudioLayer;
  node?: GainNode;
  audioElement?: HTMLAudioElement;
}
export interface Moonlight {
  getStream?: () => {
    transport?: { connectData?: { videoSetup?: { codec?: string } } };
    getAudioPlayer?: () => AudioLayer;
    getInput?: () => {
      raiseAllKeys?: () => void;
      onGamepadDisconnect?: (event: { gamepad: Gamepad }) => void;
      onGamepadConnect?: (gamepad: Gamepad) => void;
    };
  };
  getScreenKeyboard?: () => { setVisible: (show: boolean) => void };
  exitFullscreen?: () => Promise<void>;
  requestFullscreen?: () => Promise<void>;
}
