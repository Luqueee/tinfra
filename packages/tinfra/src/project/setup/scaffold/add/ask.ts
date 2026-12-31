import { ProjectError } from '../../errors';
import type { AddOptions, AddQuestion } from './types';

export function answerRequired(message: string): ProjectError {
  return new ProjectError('answer_required', message, 'Pass ask to answer, or yes to not be asked');
}

/** Asks the caller and accepts only one of the offered values. */
export async function pose(
  { ask, signal }: Pick<AddOptions, 'ask' | 'signal'>,
  question: AddQuestion,
): Promise<string> {
  signal?.throwIfAborted();
  if (ask === undefined) throw answerRequired(`An answer is needed: ${question.message}`);
  const answer = await ask(question);
  signal?.throwIfAborted();
  if (!question.choices.some(({ value }) => value === answer))
    throw new ProjectError(
      'answer_invalid',
      `${JSON.stringify(answer)} is not an answer to: ${question.message}`,
      `Answer one of: ${question.choices.map(({ value }) => value).join(', ')}`,
    );
  return answer;
}

/** Asks a yes/no question; `labels` name what each answer does. */
export async function approve(
  options: Pick<AddOptions, 'ask' | 'signal'>,
  question: Pick<AddQuestion, 'kind' | 'message'>,
  fallback: boolean,
  labels: readonly [yes: string, no: string] = ['Yes', 'No'],
): Promise<boolean> {
  const [yes, no] = labels;
  const choices = [
    { value: 'yes', label: yes },
    { value: 'no', label: no },
  ];
  const answer = await pose(options, { ...question, choices, default: fallback ? 'yes' : 'no' });
  return answer === 'yes';
}
