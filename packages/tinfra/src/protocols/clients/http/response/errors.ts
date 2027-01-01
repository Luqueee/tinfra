import { tagError, TinfraError } from '../../../../runtime/errors';

export class HttpResponseParseError extends TinfraError {
  static {
    tagError(this, 'HttpResponseParseError');
  }

  declare readonly code: 'http_parse';
  readonly response: Response;

  // No cause: the parser quotes the body in its message, and causes reach logs and reports.
  constructor(response: Response) {
    super('http_parse', 'HTTP response was not valid JSON');
    this.name = 'HttpResponseParseError';
    this.response = response;
  }
}
