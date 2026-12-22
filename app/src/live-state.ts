/** What the bridge tells the app about the running game. The only link between the two. */
export interface LiveState {
  status: LiveStatus;
  /** The rest is there only when the status is "live". */
  player?: LivePlayer;
}

export type LiveStatus =
  /** Freelancer isn't running. */
  | "closed"
  /** It runs, but no single-player game is loaded. */
  | "idle"
  /** Not a version whose memory the bridge knows. */
  | "unsupported"
  /** Windows won't let the bridge read the game. */
  | "denied"
  | "live";

export interface LivePlayer {
  /** When this game was loaded, in milliseconds since 1970. Tells flying to a base from reloading there. */
  loadedAt: number;
  credits: number;
  /** The base last docked at, as the game's own number for it (see game-id.ts); 0 before the first docking. */
  lastBase: number;
}
