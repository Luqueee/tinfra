/**
 * What every module that Tinfra generates declares, so that its loader refuses any other format
 * before it uses anything, and names `tinfra generate`. Code without it comes from an earlier
 * version.
 */
export interface GeneratedModule {
  readonly format: 1;
}
