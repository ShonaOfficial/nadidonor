import { onRequest, runScheduledChatCleanup } from './functions/[[path]]';

type PagesContextArg = Parameters<typeof onRequest>[0];

export default {
  async fetch(request: Request, env: PagesContextArg['env']): Promise<Response> {
    return onRequest({ request, env });
  },
  async scheduled(_event: unknown, env: PagesContextArg['env']): Promise<void> {
    await runScheduledChatCleanup(env);
  },
};
