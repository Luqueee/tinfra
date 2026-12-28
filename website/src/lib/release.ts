import tinfra from '../data/tinfra-release.json';

/** Content writes these placeholders for the current release; historical pins stay literal. */
const placeholders = {
  tinfraVersion: tinfra.version,
};

/** Content still names the portfolio, where these pages were first published. */
const portfolioAddress = /luqueee\.dev(?=\/docs\/|\/projects\/(?:tinfra|nestlet))/g;
// Link targets become root-relative so the page stays on whatever host serves it.
const portfolioTarget =
  /\]\(https:\/\/luqueee\.dev(\/(?:docs|projects\/(?:tinfra|nestlet))(?:\/[^/)#\s]+)*)\/?(?=[)#])/g;

export const withRelease = (text: string) =>
  Object.entries(placeholders)
    .reduce((result, [name, version]) => result.replaceAll(`{{${name}}}`, version), text)
    .replace(portfolioTarget, ']($1')
    .replace(portfolioAddress, 'tinfra.dev');
