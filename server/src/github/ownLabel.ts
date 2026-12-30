// May an issue be worked on without showing the plan? Only on the owner's own label, with nothing changed after it.
import type { Issue } from '@bb/shared';
import type { GitHub } from './api';
import { LABEL } from './watch';

/** A label this soon after someone else's issue came with it, from a template: nobody has read it yet. GitHub doesn't say whose label that is. */
const WITH_ISSUE_MS = 10_000;

// The REST API doesn't tell when a text was edited.
const QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) { issue(number: $number) {
    createdAt lastEditedAt author { login }
    timelineItems(last: 100, itemTypes: [LABELED_EVENT, RENAMED_TITLE_EVENT, COMMENT_DELETED_EVENT]) { nodes {
      ... on LabeledEvent { createdAt actor { login } label { name } }
      ... on RenamedTitleEvent { createdAt }
      ... on CommentDeletedEvent { createdAt }
    } }
    comments(first: 1, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { updatedAt } }
  } } }`;

interface Answer { errors?: { message?: string }[]; data?: { viewer: { login: string }; repository: { issue: {
  createdAt: string; lastEditedAt: string | null; author: { login: string } | null;
  timelineItems: { nodes: { createdAt: string; actor?: { login: string } | null; label?: { name: string } }[] };
  comments: { nodes: { updatedAt: string }[] } } | null } | null } }

/** Why the plan has to come first; undefined when it doesn't. Ask after reading the issue's text, so a change in between is seen. */
export async function planFirst(github: GitHub, { repo, number }: Issue): Promise<string | undefined> {
  try {
    const [owner, name] = repo.split('/');
    const { data, errors } = await github.call<Answer>('POST', '/graphql', { query: QUERY, variables: { owner, name, number } });
    const issue = data?.repository?.issue;
    if (errors?.length || !issue) return `GitHub didn't say who put the label on${errors?.[0]?.message ? ': ' + errors[0].message : ''}`;
    const me = data!.viewer.login, events = issue.timelineItems.nodes;
    const label = events.filter((e) => e.label?.name.toLowerCase() === LABEL).at(-1);
    if (!label || label.actor?.login !== me) return `the label was put on by ${label?.actor?.login ?? 'someone unknown'}`;
    const at = Date.parse(label.createdAt);
    if (issue.author?.login !== me && !(at - Date.parse(issue.createdAt) > WITH_ISSUE_MS)) return 'the label came with the issue';
    // Times are whole seconds: in the same one, the order is unknown.
    const changes = [issue.lastEditedAt, ...events.filter((e) => !e.label).map((e) => e.createdAt), ...issue.comments.nodes.map((c) => c.updatedAt)];
    return changes.some((t) => t && !(Date.parse(t) < at)) ? 'the issue or its comments changed after the label' : undefined;
  } catch (e) { return (e as Error).message; }
}
