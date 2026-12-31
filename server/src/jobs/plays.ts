import { WORDS, type Play, type Sport } from '@bb/shared';

const RULES: Record<Play, string> = {
  research: 'This is a Research play: read-only. Never edit files; investigate and report.',
  review: 'This is a Review play: read-only. Review the changes on the given branch (or the working tree) for bugs and risky changes, and report findings with file:line. Never edit files.',
  free: 'This is a Free play: do the task. Before any file change, call `submit_plan` and wait for approval.',
};

const tail = (sport: Sport) => `You are a player ${WORDS[sport].player}. ` + 'Use ask_manager for any question: the person you work for answers it. Never guess. '
  + 'Call report_step at each step. When finished, give a final report that states plainly what is unverified. '
  + 'Only end your turn when the job is done. Ask questions only through ask_manager, never in plain text.';

/** The text of a job's play.md, appended to Claude Code's system prompt. `locked`: his edit tools are refused until the approval. */
export function playPrompt(play: Play, task: string, noPlan = false, locked = false, issue = false, sport: Sport = 'baseball'): string {
  const rule = play === 'free' && noPlan ? 'This is a Free play: do the task.' : RULES[play];
  const lock = locked ? ' Until then your edit tools and commands that change files are refused, also for your subagents: read, and plan.' : '';
  const report = issue ? '\n\nEvery time you finish, first call `report_issue`: whether the issue is solved, and a short summary of what you changed. Others read that '
    + 'summary in the pull request, so no secrets and no paths of this computer. Never commit, push or open a pull request yourself: the app does that.' : '';
  return `${rule}${lock}\n\nThe job: ${task}\n\n${tail(sport)}${report}\n`;
}
