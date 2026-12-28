import tinfra from '../data/tinfra-release.json';

/** Content writes these placeholders for the current release; historical pins stay literal. */
const placeholders = {
  tinfraVersion: tinfra.version,
};

/** Content still names the portfolio and the /docs/ addresses, where these pages were first published. */
const portfolioAddress =
  /luqueee\.dev(\/(?:docs|projects\/(?:tinfra|nestlet))(?![\w-])[^\s)\]"'<>#?`]*)/g;
// Link targets become root-relative so the page stays on whatever host serves it.
const portfolioTarget =
  /\]\(https:\/\/luqueee\.dev(\/(?:docs|projects\/(?:tinfra|nestlet))(?:\/[^/)#\s]+)*)\/?(?=[)#])/g;

/** Tinfra docs moved from /docs/tinfra/ to the root, Nestlet docs from /docs/nestlet/ to /nestlet/. */
const route = (path: string) =>
  path.replace(/^\/docs\/(?:tinfra(?![\w-])\/?|(?=nestlet(?![\w-])))/, '/');

export const withRelease = (text: string) =>
  Object.entries(placeholders)
    .reduce((result, [name, version]) => result.replaceAll(`{{${name}}}`, version), text)
    .replace(portfolioTarget, (_, path: string) => `](${route(path)}`)
    .replace(portfolioAddress, (_, path: string) => `tinfra.dev${route(path)}`);
