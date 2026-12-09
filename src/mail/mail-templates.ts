import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

export type TemplateValues = Record<string, string | number>;

/** src/mail/templates, copied next to the compiled code by nest-cli.json "assets". */
const TEMPLATES_DIR = join(__dirname, 'templates');
const PLACEHOLDER = /{{\s*(\w+)\s*}}/g;

/**
 * Fills a template from src/mail/templates: every {{key}} is replaced by values[key].
 * In .html templates the values are HTML-escaped, so a name such as "<b>x</b>" shows as
 * text instead of becoming markup. A {{key}} without a value throws, so a typo never
 * reaches a user as a raw "{{key}}".
 */
export async function renderMailTemplate(
  file: string,
  values: TemplateValues,
): Promise<string> {
  const template = await readFile(join(TEMPLATES_DIR, file), 'utf8');
  const escape =
    extname(file) === '.html' ? escapeHtml : (value: string) => value;

  return template.replace(PLACEHOLDER, (_match, key: string) => {
    if (!Object.hasOwn(values, key)) {
      throw new Error(`Mail template ${file} needs a value for {{${key}}}`);
    }
    return escape(String(values[key]));
  });
}

/**
 * Stops startup when the templates were not copied into the build, instead of every
 * email failing later in the background. Nest copies them on start (nest-cli.json
 * "assets"), so a server started before they existed has none.
 */
export async function checkMailTemplates(): Promise<void> {
  const files = await readdir(TEMPLATES_DIR).catch(() => []);
  if (files.length > 0) return;
  throw new Error(
    `Mail templates not found in ${TEMPLATES_DIR}. Restart "npm run start:dev" ` +
      '(or run "npm run build") so Nest copies src/mail/templates into the build.',
  );
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
