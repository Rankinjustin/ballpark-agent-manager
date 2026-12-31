export type Sport = 'baseball' | 'football';
/** 'P' is a pitcher in baseball and a punter in football. */
export type Position = 'P' | 'C' | '1B' | '2B' | '3B' | 'SS' | 'LF' | 'CF' | 'RF' | 'DH'
  | 'QB' | 'RB' | 'WR' | 'TE' | 'OL' | 'DL' | 'LB' | 'DB' | 'K' | 'LS';
export interface RosterEntry { id: string; name: string; number: number; position: Position;
  throws: 'L' | 'R';
  /** Baseball only. */
  bats?: 'L' | 'R' | 'S'; speed?: boolean;
  /** Comes in when every regular is taken, and is in the park only while he works. */
  callUp?: boolean }
export type PlayerStatus = 'idle' | 'working' | 'waiting' | 'testing' | 'done' | 'error';
export type Drill = 'longToss' | 'partnerCatch' | 'pitcherStretch' | 'pitcherFielding' | 'shagFlies' | 'bullpen'
  | 'grounders' | 'doublePlay' | 'flyBalls' | 'baserunning' | 'blocking' | 'framing' | 'battingPractice';
export interface Assignment { playerId: string; source: 'watch' | 'manager'; sessionId: string; label: string;
  status: PlayerStatus; lastActivity: string; cwd: string; startedAt: number; updatedAt: number;
  /** Set on subagent players: the session (or 'job:<id>') that spawned them. */
  parentSessionId?: string; agentType?: string;
  /** What still ran in the background when his last turn ended, such as a shell command. */
  background?: string;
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
/** `waiting`: its player asked the owner something. `resting`: dismissed; it has no player and no process, but can be called back. */
export type JobPhase = 'working' | 'waiting' | 'finished' | 'broken' | 'resting';
export interface DugoutItem { id: string; kind: 'question' | 'plan' | 'permission'; text: string;
  createdAt: number; answer?: string;
  /** Session key of the helper that asks; unset when it is the job's own player. */
  helper?: string;
  /** The text was too long to show in full, so it can't be allowed. */
  cut?: boolean }
/** A folder the owner works on. `check` runs after an editing job, `setup` in every new copy; `copies`: jobs may get their own. */
export interface Project { id: string; name: string; folder: string; check?: string; setup?: string; copies?: boolean; github?: GitHubLink }
/** The GitHub repo (`owner/name`) whose labelled issues become jobs. `noPlan`: without showing the plan first; `pr`: open a pull request.
 * `pushTo`: a fingerprint of the address its remote pushed to when the owner saved the project. */
export interface GitHubLink { repo: string; pushTo?: string; noPlan?: boolean; pr?: boolean; paused?: boolean }
/** An issue of a linked repo that has, or had, the label. */
export interface Issue { repo: string; number: number; title: string;
  /** When it was opened. */
  at: number;
  /** The job that took it, without one it waits, and that job's pull request. */
  jobId?: string; pr?: number;
  /** The owner wants another try, also when it is closed by now. */
  again?: boolean;
  /** Closed on GitHub, or without its label. */
  off?: boolean }
/** Why a project's issues can't be worked on, and since when. */
export interface GitHubProblem { text: string; since: number }
/** A job's own copy: a git worktree at `root`, on `branch`, of the repository at `repo`. */
export interface JobCopy { root: string; branch: string; repo: string;
  /** Made from the newest state of this git remote, not from the last commit here. */
  remote?: string }
export interface JobCheck { state: 'running' | 'passed' | 'failed' | 'stopped'; output?: string }
export interface Job { id: string; playerId: string; play: Play; task: string; cwd: string; sessionId?: string;
  projectId?: string; copy?: JobCopy;
  /** The GitHub issue it is for. */
  issue?: { repo: string; number: number };
  /** The project's check of his last turn, and the commit that holds it. */
  check?: JobCheck; saved?: string;
  /** What he said about the issue in his last turn. `summary` is for the pull request. */
  report?: { solved: boolean; summary: string };
  /** What becomes of his last turn's work: on its way to GitHub from the check on, there, staying here for the reason in `text`, or stopped by an error. */
  out?: { state: 'sending' | 'sent' | 'kept' | 'failed'; text?: string };
  /** The number of his pull request. */
  pr?: number;
  phase: JobPhase; step?: string; dugout: DugoutItem[]; feed: string[]; result?: string; error?: string;
  startedAt: number; updatedAt: number }
export type JobEvent =
  | { type: 'created'; job: Job } | { type: 'session'; id: string; sessionId: string }
  | { type: 'feed'; id: string; line: string } | { type: 'step'; id: string; step: string }
  | { type: 'dugout'; id: string; item: DugoutItem } | { type: 'answered'; id: string; itemId: string; answer: string }
  | { type: 'finished'; id: string; result: string } | { type: 'died'; id: string; error: string }
  | { type: 'dismissed'; id: string }
  | { type: 'check'; id: string; check: JobCheck } | { type: 'saved'; id: string; commit: string }
  | { type: 'report'; id: string; report: NonNullable<Job['report']> } | { type: 'out'; id: string; out: Job['out']; pr?: number }
  /** His copy is removed, so he can't go on. */
  | { type: 'gone'; id: string }
  /** `playerId`: who takes a job that had no player any more. */
  | { type: 'resumed'; id: string; playerId?: string }
  /** A finished player started another turn (a message reached him). */
  | { type: 'working'; id: string };
/** A permission prompt or question that is open in a terminal, for as long as the hook beside it waits. */
export interface TerminalAsk { id: string; kind: 'question' | 'plan' | 'permission'; text: string; at: number;
  /** Session key of the helper that asks; unset when it is the session itself. */
  helper?: string; cut?: boolean;
  /** Claude Code's own question dialog. */
  questions?: { question: string; options: { label: string; description?: string }[]; multi?: boolean }[] }
/** A Claude session in a terminal, as far as it can be answered from the page. */
export interface Terminal {
  /** Its hook waits, so a message gets there now. */
  waiting?: boolean;
  /** The start of its last reply, until the owner answers, dismisses it or types in the terminal. `shown`: it has its card. */
  reply?: { text: string; at: number; cut?: boolean; shown?: boolean };
  /** The hook that brought the last reply. */
  turn?: string;
  asks: TerminalAsk[];
  /** Messages on their way. `sent`: handed to the session, which hasn't shown yet that it got it. */
  queue: { text: string; at: number; sent?: string }[];
  /** Messages in a row since the owner last typed there; Claude Code takes `MAX_WAKES`. */
  wakes: number; ended?: boolean; updatedAt: number;
  /** Where it was started, and its first prompt. */
  cwd?: string; title?: string }
export const MAX_WAKES = 8;
/** One line of a session's conversation. `file`: a file its edit tools changed. */
export interface ConversationLine { at: number; who: 'owner' | 'player' | 'file'; text: string }
export interface BallparkState { roster: RosterEntry[]; assignments: Assignment[]; unassigned: { id: string; updatedAt: number }[];
  jobs: Job[];
  projects?: Project[];
  issues?: Issue[];
  /** By session id. */
  terminals?: Record<string, Terminal>;
  /** Recently stopped subagent child keys; late async tool events for them are ignored. */
  stoppedChildren?: { key: string; until: number }[];
  goalMemo?: Record<string, GoalMemo>;
  /** Added to the client copy only: the working folder the job form starts with (`ballpark.local.json`). */
  defaultCwd?: string;
  /** Which sport the page has to show. Only sent, not saved. */
  sport?: Sport;
  /** Something wrong with the saved data that the owner has to know. Only sent, not saved. */
  notice?: string;
  /** The account of the GitHub key, if there is one, and problems by project id. Only sent, not saved. */
  github?: { login?: string; problems: Record<string, GitHubProblem> } }
export interface HookEvent { hook_event_name: string; session_id: string; cwd?: string; tool_name?: string;
  prompt?: string; message?: string; notification_type?: string;
  ballpark_job?: string; agent_id?: string; agent_type?: string; tool_use_id?: string; permission_mode?: string; prompt_id?: string;
  /** Terminal sessions: the ballpark message in this prompt, and the tool call that is done. */
  wake?: string; call?: string;
  /** `Stop`: what still runs in the background, helpers aside. */
  background?: string;
  tool_input?: Record<string, unknown> }
