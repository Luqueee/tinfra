import { addProject } from 'tinfra/project';
import type { AddOptions, AddQuestion, AddResult } from 'tinfra/project';
import { confirm, select, terminal } from './prompt';
import type { Ask } from './prompt';
import { presenter } from './report';

async function approval(ask: Ask, question: AddQuestion): Promise<string> {
  const [yes, no] = question.choices;
  const labels =
    question.kind === 'env-template' || !yes || !no ? undefined : ([yes.label, no.label] as const);
  const accepted = await confirm(ask, question.message, question.default === 'yes', labels);
  return accepted ? 'yes' : 'no';
}

/** Puts a question of the SDK on the terminal; text that names no choice takes the default. */
async function answer(ask: Ask, question: AddQuestion): Promise<string> {
  if (['use-port', 'env-template', 'write'].includes(question.kind)) return approval(ask, question);
  const choices = question.choices.filter(({ value }) => value !== question.default);
  const skip = question.choices.find(({ value }) => value === question.default)?.label ?? '';
  const picked = await select(ask, question.message, choices, skip);
  return choices.some(({ value }) => value === picked) ? picked : question.default;
}

/** `tinfra add`: the SDK's `addProject` with its questions and progress on the terminal. */
export async function runAdd(
  options: Pick<AddOptions, 'cwd' | 'path' | 'yes' | 'run' | 'signal'>,
  ask: Ask = terminal,
): Promise<AddResult> {
  const { onEvent, stop } = presenter(options);
  try {
    return await addProject({ ...options, ask: (question) => answer(ask, question), onEvent });
  } finally {
    stop();
  }
}
