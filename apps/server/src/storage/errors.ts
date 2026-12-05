/** An XRPC refusal from a host or PDS, or a storage rule broken. */
export class StorageError extends Error {
  constructor(
    readonly status: number,
    readonly error: string,
    message?: string
  ) {
    super(message ?? error);
    this.name = 'StorageError';
  }
}
