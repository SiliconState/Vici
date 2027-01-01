// Shared by the Desktop picker and the process boundary. The installed CLI
// resolves each alias and can cap effort for the model or organization.
export const CLAUDE_MODELS = ['opus', 'sonnet', 'haiku', 'fable'];
// Explicit requests, not predictions about an alias or a user's plan. These
// IDs come from Claude Code 2.1.358's picker. Older CLIs can pass them too.
export const CLAUDE_EXACT = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2'];
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

// Both initialize.resolvedModel and result.modelUsage use model IDs. Never
// display a CLI description, a custom model name or an unrecognized suffix.
export function claudeVersion(id) {
  if (typeof id !== 'string') return;
  const match = /^claude-([a-z]+)-(\d{1,2})(?:[-.](\d{1,2}))?(?:-\d{8})?(?:\[1m\])?$/.exec(id);
  if (!match || !CLAUDE_MODELS.includes(match[1])) return;
  const [, family, major, minor] = match;
  return `${family[0].toUpperCase()}${family.slice(1)} ${major}${minor ? '.' + minor : ''}`;
}
