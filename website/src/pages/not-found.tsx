import { BackLink, Lead, PageContent, PageHeading } from '../components/shared/page';

export function NotFound() {
  return (
    <PageContent className="notebook mt-16 max-[641px]:mt-10">
      <PageHeading>Page not found</PageHeading>
      <Lead className="mt-7 mb-12">This page does not exist.</Lead>
      <BackLink to="/docs/tinfra" className="mb-[100px]">
        Back to the docs
      </BackLink>
    </PageContent>
  );
}
