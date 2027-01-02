import type { IncomingMessage, ServerResponse } from 'node:http'

export declare function handleNetworkApi(
  req: IncomingMessage,
  res: ServerResponse,
  urlPath: string,
): Promise<boolean>
