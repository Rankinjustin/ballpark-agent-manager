export type Position = 'P' | 'C' | '1B' | '2B' | '3B' | 'SS' | 'LF' | 'CF' | 'RF' | 'DH';
export interface RosterEntry { id: string; name: string; number: number; position: Position;
  bats: 'L' | 'R' | 'S'; throws: 'L' | 'R'; speed: boolean }
export type PlayerStatus = 'idle' | 'working' | 'waiting' | 'testing' | 'done' | 'error';
export type Drill = 'longToss' | 'partnerCatch' | 'pitcherStretch' | 'pitcherFielding' | 'shagFlies' | 'bullpen'
  | 'grounders' | 'doublePlay' | 'flyBalls' | 'baserunning' | 'blocking' | 'framing' | 'battingPractice';
export interface Assignment { playerId: string; source: 'watch' | 'manager'; sessionId: string; label: string;
  status: PlayerStatus; lastActivity: string; cwd: string; startedAt: number; updatedAt: number;
  /** Set on subagent players: the session (or 'job:<id>') that spawned them. */
  parentSessionId?: string; agentType?: string;
  /** One redacted sentence (<= 90 chars) about the long-running purpose, e.g. "Fixing priceLabel.ts for WEB-42". */
  goal?: string }
/** One recent tool call, as the goal sentence sees it. */
export interface GoalTool { name: string; /** basename of the file/folder touched */ target?: string; test?: boolean }
/** Per-assignment bookkeeping the server keeps to build `goal` and the testing status (keyed by session key). */
export interface GoalMemo {
  /** Latest meaningful prompt (sessions) or the parent's Agent description (subagent children), redacted. */
  purpose?: string; plan?: boolean; tools: GoalTool[];
  /** Agent/Task descriptions this player has handed out that no SubagentStart has claimed yet. */
  pending?: { description: string; subagentType?: string }[];
  /** A test run in flight: the Bash tool_use_id, and whether it runs in the background. */
  testing?: { id?: string; bg: boolean } }
export type Play = 'research' | 'review' | 'free';
export type JobPhase = 'starting' | 'running' | 'dugout' | 'umpire' | 'trainer' | 'safe' | 'pulled';
export interface DugoutItem { id: string; kind: 'question' | 'plan' | 'permission'; text: string;
  createdAt: number; answer?: string }
export interface Job { id: string; playerId: string; play: Play; task: string; cwd: string; sessionId?: string;
  phase: JobPhase; step?: string; dugout: DugoutItem[]; feed: string[]; result?: string; error?: string;
  startedAt: number; updatedAt: number }
export type JobEvent =
  | { type: 'created'; job: Job } | { type: 'session'; id: string; sessionId: string }
  | { type: 'feed'; id: string; line: string } | { type: 'step'; id: string; step: string }
  | { type: 'dugout'; id: string; item: DugoutItem } | { type: 'answered'; id: string; itemId: string; answer: string }
  | { type: 'finished'; id: string; result: string } | { type: 'died'; id: string; error: string }
  | { type: 'safe'; id: string } | { type: 'out'; id: string; feedback: string } | { type: 'pulled'; id: string }
  | { type: 'resumed'; id: string }
  /** A finished player started another turn (a message reached him). */
  | { type: 'working'; id: string };
export interface BallparkState { roster: RosterEntry[]; assignments: Assignment[]; unassigned: { id: string; updatedAt: number }[];
  jobs: Job[];
  /** Recently stopped subagent child keys; late async tool events for them are ignored. */
  stoppedChildren?: { key: string; until: number }[];
  goalMemo?: Record<string, GoalMemo>;
  /** Added to the client copy only: the working folder the job form starts with (`ballpark.local.json`). */
  defaultCwd?: string }
export interface HookEvent { hook_event_name: string; session_id: string; cwd?: string; tool_name?: string;
  prompt?: string; message?: string; notification_type?: string;
  ballpark_job?: string; agent_id?: string; agent_type?: string; tool_use_id?: string; permission_mode?: string;
  tool_input?: Record<string, unknown> }
