import {
  Link as RouterLink,
  NavLink as RouterNavLink,
  type LinkProps,
  type NavLinkProps,
  type To,
} from 'react-router';
import { canonicalPath } from '../../lib/seo';

// Rendered hrefs match the canonical URLs, so crawlers never follow a redirect.
const canonical = (to: To) => (typeof to === 'string' ? canonicalPath(to) : to);

export function Link({ to, ...props }: LinkProps) {
  return <RouterLink {...props} to={canonical(to)} />;
}

export function NavLink({ to, ...props }: NavLinkProps) {
  return <RouterNavLink {...props} to={canonical(to)} />;
}
