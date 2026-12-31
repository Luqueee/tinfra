import { tagError, TinfraError } from '../../../../runtime/errors';

export class HttpResponseParseError extends TinfraError {
  static {
    tagError(this, 'HttpResponseParseError');
  }

  declare readonly code: 'http_parse';
  readonly response: Response;

  constructor(response: Response, cause: unknown) {
    super('http_parse', 'HTTP response was not valid JSON', { cause });
    this.name = 'HttpResponseParseError';
    this.response = response;
  }
}
