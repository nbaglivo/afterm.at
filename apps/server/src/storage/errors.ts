/** An XRPC refusal from a host or PDS, or a storage rule broken. */
export class StorageError extends Error {
  readonly status: number;
  readonly error: string;
  constructor(status: number, error: string, message?: string) {
    super(message ?? error);
    this.status = status;
    this.error = error;
    this.name = 'StorageError';
  }
}
