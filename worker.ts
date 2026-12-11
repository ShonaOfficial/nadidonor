import { onRequest } from './functions/[[path]]';

type PagesContextArg = Parameters<typeof onRequest>[0];

export default {
  async fetch(request: Request, env: PagesContextArg['env']): Promise<Response> {
    return onRequest({ request, env });
  },
};
