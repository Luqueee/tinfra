export class RunEndedError extends Error {
  override readonly name = 'RunEndedError';
  constructor() {
    super('The run has ended');
  }
}

export class InvalidStepError extends Error {
  override readonly name = 'InvalidStepError';
  constructor(actor: string, operation: string) {
    super(`Actor "${actor}" requested "${operation}" while another of its operations was pending`);
  }
}
