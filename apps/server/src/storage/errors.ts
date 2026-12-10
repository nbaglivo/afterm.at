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

/** The person's session lacks the permission to write their history; they have to consent again. */
export class ConsentRequired extends StorageError {
  constructor(message?: string) {
    super(403, 'ConsentRequired', message);
    this.name = 'ConsentRequired';
  }
}
