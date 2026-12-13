import { createIdentityResolver, type IdentityResolver } from '@atproto-labs/identity-resolver';
import { AtprotoHandleResolverNode } from '@atproto-labs/handle-resolver-node';

/**
 * Resolves handles and DID documents through `fetch` and nothing else, so a
 * guarded fetch reaches identity lookups without touching session traffic.
 */
export function identityResolverFor(
  fetch: typeof globalThis.fetch,
  options: { plcDirectoryUrl: string; allowHttp: boolean; handleResolver?: string | undefined }
): IdentityResolver {
  return createIdentityResolver({
    fetch,
    plcDirectoryUrl: options.plcDirectoryUrl,
    allowHttp: options.allowHttp,
    handleResolver: options.handleResolver ?? new AtprotoHandleResolverNode({ fetch })
  });
}
