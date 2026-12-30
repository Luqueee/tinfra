import { checkProjects, generateProjects as generate } from 'tinfra/project';
import type { GenerationOptions } from 'tinfra/project';
import { askWebConsent } from './options';

export { checkProjects };
export const generateProjects = (options: GenerationOptions = {}) =>
  generate({ ...options, onWebConsent: askWebConsent });
